import 'server-only';

import { randomBytes } from "node:crypto";
import { ObjectId, type Document, type WithId } from "mongodb";
import db from "@/lib/mongodb";
import { getUserByTagOrId, getUsersByIds } from "@/lib/db/users";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";
import { isGroupMember } from "@/lib/db/social-circle";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { notifyUser } from "@/lib/services/notifications";
import type { Campaign, CampaignInvitation, CampaignMember, CampaignNextSession, CampaignRole, CampaignSessionItem, MyCampaignInvitation } from "@/lib/types/Character";
import type { PlayGroup } from "@/lib/types/PlayGroup";

const CAMPAIGNS = "campaigns";
const INVITATIONS = "campaign-invitations";
const JOURNAL_NOTES = "journal-notes";

/** Joueurs d'une campagne entre amis, MJ non compté, invitations en attente comprises. */
export const CAMPAIGN_MAX_PLAYERS = 7;
/** La même limite quand le MJ a Joutes Expert (`sub:campaign-large`). */
export const CAMPAIGN_MAX_PLAYERS_EXPERT = 20;
/** Un lien d'invitation vaut sept jours. */
export const CAMPAIGN_LINK_DAYS = 7;
/** Une relance par invitation et par jour au plus. */
const REMIND_EVERY_MS = 24 * 60 * 60 * 1000;

export class CampaignError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "CampaignError";
    this.status = status;
  }
}

function displayName(user: { displayName?: string; username?: string } | undefined): string {
  return user?.displayName || user?.username || "";
}

function userTag(user: { displayName?: string; discriminator?: string } | undefined): string | undefined {
  return user?.displayName && user.discriminator ? `${user.displayName}#${user.discriminator}` : undefined;
}

async function toCampaigns(docs: WithId<Document>[]): Promise<Campaign[]> {
  const gameIds = [...new Set(docs.map((doc) => doc.gameId?.toString()).filter(Boolean))].map((id) => new ObjectId(id));
  const games = gameIds.length ? await db.collection("games").find({ _id: { $in: gameIds } }, { projection: { slug: 1, name: 1 } }).toArray() : [];
  const gameMap = new Map(games.map((game) => [game._id.toString(), game]));
  const userIds = new Set<string>();
  for (const doc of docs) {
    userIds.add(doc.gmUserId as string);
    for (const member of (doc.members ?? []) as { userId: string }[]) userIds.add(member.userId);
  }
  const users = await getUsersByIds([...userIds]);
  const byId = new Map(users.map((user) => [user.id, user]));
  return docs.map((doc) => {
    const game = doc.gameId ? gameMap.get(doc.gameId.toString()) : undefined;
    const gmName = displayName(byId.get(doc.gmUserId));
    const friends = !doc.playGroupId;
    const members: CampaignMember[] | undefined = friends
      ? ((doc.members ?? []) as { userId: string; joinedAt: Date }[]).map((member) => {
          const user = byId.get(member.userId);
          const tag = userTag(user);
          return {
            userId: member.userId,
            name: displayName(user) || "?",
            ...(tag ? { tag } : {}),
            ...(user?.avatar ? { avatar: user.avatar } : {}),
            isGm: member.userId === doc.gmUserId,
            joinedAt: (member.joinedAt instanceof Date ? member.joinedAt : new Date(member.joinedAt)).toISOString(),
          };
        })
      : undefined;
    return {
      id: doc._id.toString(),
      ...(doc.playGroupId ? { playGroupId: doc.playGroupId } : {}),
      friends,
      name: doc.name,
      ...(game ? { gameId: game._id.toString(), gameSlug: game.slug, gameName: game.name } : {}),
      gmUserId: doc.gmUserId,
      ...(gmName ? { gmName } : {}),
      ...(doc.product ? { product: doc.product } : {}),
      status: doc.status ?? "active",
      sessionCount: doc.sessionCount ?? 0,
      ...(members ? { members, invitesByPlayers: doc.invitesByPlayers === true } : {}),
      ...(doc.nextSession ? { nextSession: toNextSession(doc.nextSession) } : {}),
      createdAt: (doc.createdAt as Date).toISOString(),
      updatedAt: (doc.updatedAt as Date).toISOString(),
    };
  });
}

function toNextSession(raw: { startsAt: Date; endsAt: Date; place?: string }): CampaignNextSession {
  return { startsAt: new Date(raw.startsAt).toISOString(), endsAt: new Date(raw.endsAt).toISOString(), ...(raw.place ? { place: raw.place } : {}) };
}

export async function listCampaigns(playGroupId: string): Promise<Campaign[]> {
  const docs = await db.collection(CAMPAIGNS).find({ playGroupId }).sort({ status: 1, updatedAt: -1 }).limit(100).toArray();
  return toCampaigns(docs);
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  if (!ObjectId.isValid(id)) return null;
  const doc = await db.collection(CAMPAIGNS).findOne({ _id: new ObjectId(id) });
  return doc ? (await toCampaigns([doc]))[0] : null;
}

function isGroupAdmin(group: PlayGroup, userId: string): boolean {
  return group.members.some((member) => member.userId === userId && (member.role === "owner" || member.role === "admin"));
}

/**
 * Ce qu'un joueur peut faire dans une campagne. Celle d'un groupe suit le
 * groupe (ses membres la voient, son MJ ou un administrateur la gère) ; celle
 * entre amis suit sa propre liste de joueurs.
 */
export async function campaignRole(campaign: Campaign, userId: string | null | undefined): Promise<CampaignRole> {
  const none: CampaignRole = { member: false, isGm: false, canManage: false, canInvite: false };
  if (!userId) return none;
  const isGm = campaign.gmUserId === userId;
  if (campaign.playGroupId) {
    const group = await getPlayGroupByIdAndUser(campaign.playGroupId, userId);
    if (!group) return none;
    return { member: true, isGm, canManage: isGm || isGroupAdmin(group, userId), canInvite: false, playGroupName: group.name };
  }
  const member = Boolean(campaign.members?.some((item) => item.userId === userId));
  if (!member) return none;
  const open = campaign.status === "active";
  return { member: true, isGm, canManage: isGm, canInvite: open && (isGm || campaign.invitesByPlayers === true) };
}

/** La campagne, si j'en suis (membre de son groupe, ou joueur d'une campagne entre amis). */
export async function memberCampaign(id: string, userId: string): Promise<{ campaign: Campaign; role: CampaignRole } | null> {
  const campaign = await getCampaign(id);
  if (!campaign) return null;
  const role = await campaignRole(campaign, userId);
  return role.member ? { campaign, role } : null;
}

/** Vrai si ce joueur lit la campagne (tablée, journal). */
export async function isCampaignMember(campaign: Campaign, userId: string): Promise<boolean> {
  if (campaign.playGroupId) return isGroupMember(campaign.playGroupId, userId);
  return Boolean(campaign.members?.some((member) => member.userId === userId));
}

export type CampaignForUser = Campaign & { playGroupName: string };

/**
 * Les campagnes où je joue : celles des groupes dont je suis membre, et celles
 * entre amis dont je suis joueur. Par défaut les campagnes en cours seulement
 * (rattacher une fiche) ; `includeEnded` pour la page Mes campagnes.
 */
export async function listCampaignsForUser(userId: string, options: { includeEnded?: boolean } = {}): Promise<CampaignForUser[]> {
  const groups = await db.collection("playGroups").find({ "members.userId": userId }, { projection: { id: 1, name: 1 } }).toArray();
  const names = new Map(groups.map((group) => [group.id as string, group.name as string]));
  const where: Document[] = [{ "members.userId": userId }];
  if (names.size) where.push({ playGroupId: { $in: [...names.keys()] } });
  const docs = await db
    .collection(CAMPAIGNS)
    .find({ $or: where, ...(options.includeEnded ? {} : { status: "active" }) })
    .sort({ updatedAt: -1 })
    .limit(200)
    .toArray();
  const campaigns = await withSessionFor(await toCampaigns(docs), userId);
  return campaigns.map((campaign) => ({ ...campaign, playGroupName: campaign.playGroupId ? (names.get(campaign.playGroupId) ?? "") : "" }));
}

/**
 * Dans un groupe de jeu, la prochaine séance ne regarde que le MJ, les
 * administrateurs du groupe et les joueurs qui ont posé une fiche dans la
 * campagne : on la retire pour les autres membres. Entre amis, tous la voient.
 */
export async function withSessionFor<T extends Campaign>(campaigns: T[], userId: string): Promise<T[]> {
  const hidden = campaigns.filter((campaign) => campaign.playGroupId && campaign.nextSession && campaign.gmUserId !== userId);
  if (!hidden.length) return campaigns;
  const groupIds = [...new Set(hidden.map((campaign) => campaign.playGroupId!))];
  const [groups, placed] = await Promise.all([
    db.collection("playGroups").find({ id: { $in: groupIds } }, { projection: { id: 1, members: 1 } }).toArray(),
    ObjectId.isValid(userId)
      ? db.collection("characters").distinct("campaignId", {
          ownerId: new ObjectId(userId),
          campaignId: { $in: hidden.map((campaign) => new ObjectId(campaign.id)) },
          deleted: { $ne: true },
          archived: { $ne: true },
        })
      : Promise.resolve([]),
  ]);
  const admin = new Set(groups.filter((group) => isGroupAdmin(group as unknown as PlayGroup, userId)).map((group) => group.id as string));
  const seated = new Set((placed as unknown[]).map((campaignId) => String(campaignId)));
  return campaigns.map((campaign) => {
    if (!hidden.includes(campaign) || admin.has(campaign.playGroupId!) || seated.has(campaign.id)) return campaign;
    const rest = { ...campaign };
    delete rest.nextSession;
    return rest;
  });
}

export type CampaignInput = {
  name: string;
  gameId?: string | null;
  product?: { gameSlug: string; productId: string; name: string } | null;
  gmUserId?: string;
  status?: "active" | "ended";
  invitesByPlayers?: boolean;
};

/** Crée une campagne dans un groupe ; son créateur en est le MJ. */
export async function createCampaign(playGroupId: string, userId: string, input: CampaignInput): Promise<Campaign> {
  const group = await getPlayGroupByIdAndUser(playGroupId, userId);
  if (!group) throw new CampaignError("Groupe introuvable.", 404);
  const now = new Date();
  const gmUserId = input.gmUserId && group.members.some((member) => member.userId === input.gmUserId) ? input.gmUserId : userId;
  const result = await db.collection(CAMPAIGNS).insertOne({
    playGroupId,
    name: input.name.trim().slice(0, 100),
    ...(input.gameId && ObjectId.isValid(input.gameId) ? { gameId: new ObjectId(input.gameId) } : {}),
    ...(input.product ? { product: input.product } : {}),
    gmUserId,
    status: "active",
    sessionCount: 0,
    createdById: userId,
    createdAt: now,
    updatedAt: now,
  });
  return (await getCampaign(result.insertedId.toString()))!;
}

/**
 * Crée une campagne entre amis, hors de tout groupe : son créateur en est le
 * MJ et son premier joueur. Les invitations partent ensuite
 * (`inviteToCampaign`).
 */
export async function createFriendsCampaign(userId: string, input: CampaignInput): Promise<Campaign> {
  const now = new Date();
  const result = await db.collection(CAMPAIGNS).insertOne({
    name: input.name.trim().slice(0, 100),
    ...(input.gameId && ObjectId.isValid(input.gameId) ? { gameId: new ObjectId(input.gameId) } : {}),
    ...(input.product ? { product: input.product } : {}),
    gmUserId: userId,
    members: [{ userId, joinedAt: now }],
    invitesByPlayers: input.invitesByPlayers === true,
    status: "active",
    sessionCount: 0,
    createdById: userId,
    createdAt: now,
    updatedAt: now,
  });
  return (await getCampaign(result.insertedId.toString()))!;
}

/** Le MJ (ou un administrateur du groupe, pour une campagne de groupe) modifie la campagne. */
export async function updateCampaign(id: string, userId: string, input: Partial<CampaignInput>): Promise<Campaign> {
  const campaign = await getCampaign(id);
  if (!campaign) throw new CampaignError("Campagne introuvable.", 404);
  const role = await campaignRole(campaign, userId);
  if (!role.member) throw new CampaignError("Campagne introuvable.", 404);
  if (!role.canManage) throw new CampaignError("Seul le MJ modifie la campagne.", 403);
  const set: Document = { updatedAt: new Date() };
  const unset: Document = {};
  if (input.name !== undefined) set.name = input.name.trim().slice(0, 100) || campaign.name;
  if (input.status) set.status = input.status;
  if (input.gameId !== undefined) {
    if (input.gameId && ObjectId.isValid(input.gameId)) set.gameId = new ObjectId(input.gameId);
    else unset.gameId = "";
  }
  if (input.product !== undefined) {
    if (input.product) set.product = input.product;
    else unset.product = "";
  }
  if (input.invitesByPlayers !== undefined && !campaign.playGroupId) set.invitesByPlayers = input.invitesByPlayers;
  if (input.gmUserId && input.gmUserId !== campaign.gmUserId) {
    if (!(await isCampaignMember(campaign, input.gmUserId))) {
      throw new CampaignError(campaign.playGroupId ? "Le MJ doit être membre du groupe." : "Le MJ doit être un joueur de la campagne.");
    }
    // Entre amis, seul le MJ passe son rôle : un administrateur n'y existe pas.
    if (!campaign.playGroupId && !role.isGm) throw new CampaignError("Seul le MJ passe son rôle.", 403);
    set.gmUserId = input.gmUserId;
  }
  const write = () => db.collection(CAMPAIGNS).updateOne({ _id: new ObjectId(id) }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  if (set.gmUserId && !campaign.playGroupId) {
    const gmUserId = set.gmUserId as string;
    // Le nouveau MJ garde la table : elle doit tenir dans sa limite (7, ou 20 avec Joutes Expert).
    // Compté sous le verrou des places, comme une invitation ou une entrée.
    await withSeatLock(campaign.id, async () => {
      const fresh = (await getCampaign(id)) ?? campaign;
      if (!fresh.members?.some((member) => member.userId === gmUserId)) throw new CampaignError("Le MJ doit être un joueur de la campagne.");
      const limit = await campaignPlayerLimit(gmUserId);
      const taken = await seatsTaken({ ...fresh, gmUserId });
      if (taken > limit) throw new CampaignError(`La table compte ${taken} joueurs : ce MJ peut en accueillir ${limit} (20 avec Joutes Expert).`);
      await write();
    });
  } else {
    await write();
  }
  return (await getCampaign(id))!;
}

/**
 * Détache des fiches de la campagne. Entre amis, une fiche « tablée » n'a plus
 * de table : elle redevient privée. Dans un groupe, elle reste visible du groupe.
 */
async function detachCharacters(campaignId: ObjectId, ownerId?: string): Promise<void> {
  const filter: Document = { campaignId, ...(ownerId ? { ownerId: ObjectId.isValid(ownerId) ? new ObjectId(ownerId) : ownerId } : {}) };
  await db.collection("characters").updateMany({ ...filter, playGroupId: { $exists: false }, visibility: "group" }, { $set: { visibility: "private" } });
  await db.collection("characters").updateMany(filter, { $unset: { campaignId: "" } });
}

export async function deleteCampaign(id: string, userId: string): Promise<void> {
  const campaign = await getCampaign(id);
  if (!campaign) throw new CampaignError("Campagne introuvable.", 404);
  const role = await campaignRole(campaign, userId);
  if (!role.canManage) throw new CampaignError(role.member ? "Seul le MJ supprime la campagne." : "Campagne introuvable.", role.member ? 403 : 404);
  const _id = new ObjectId(campaign.id);
  // Avant de détacher les fiches : une note privée écrite sans fiche suit celle de son auteur à la table.
  await adoptLooseNotes(_id);
  await detachCharacters(_id);
  // Les notes privées rattachées à une fiche retournent à son carnet ; le reste du journal part avec la campagne.
  await releasePrivateNotes(_id);
  await db.collection(JOURNAL_NOTES).deleteMany({ campaignId: _id });
  await db.collection(INVITATIONS).deleteMany({ campaignId: _id });
  await db.collection(CAMPAIGNS).deleteOne({ _id });
}

/**
 * Les notes privées écrites dans le journal sans fiche n'ont pas de carnet où
 * retourner : on les rattache à une fiche que leur auteur a posée à la table
 * (la première par nom), pour qu'elles le suivent quand il part. Une note dont
 * l'auteur n'a aucune fiche à la table reste sans carnet et part avec lui.
 */
async function adoptLooseNotes(campaignId: ObjectId, authorId?: string): Promise<void> {
  const loose = await db
    .collection(JOURNAL_NOTES)
    .distinct("authorId", { campaignId, visibility: { $ne: "table" }, characterId: { $exists: false }, ...(authorId ? { authorId } : {}) });
  for (const author of loose as string[]) {
    const owner = ObjectId.isValid(author) ? { $in: [new ObjectId(author), author] } : author;
    const sheet = await db
      .collection("characters")
      .findOne({ campaignId, ownerId: owner, deleted: { $ne: true } }, { sort: { name: 1 }, projection: { name: 1 } });
    if (!sheet) continue;
    await db
      .collection(JOURNAL_NOTES)
      .updateMany(
        { campaignId, authorId: author, visibility: { $ne: "table" }, characterId: { $exists: false } },
        { $set: { characterId: sheet._id, characterName: (sheet.name as string) ?? "" } },
      );
  }
}

/** Rend au carnet de leur personnage les notes privées d'une campagne (d'un joueur, ou de tous). */
async function releasePrivateNotes(campaignId: ObjectId, authorId?: string): Promise<void> {
  await db
    .collection(JOURNAL_NOTES)
    .updateMany({ campaignId, visibility: { $ne: "table" }, characterId: { $exists: true }, ...(authorId ? { authorId } : {}) }, { $unset: { campaignId: "", session: "" } });
}

/** Compte une séance de plus ; rend son numéro. */
export async function countCampaignSession(id: string): Promise<number> {
  const doc = await db
    .collection(CAMPAIGNS)
    .findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $inc: { sessionCount: 1 }, $set: { updatedAt: new Date() } },
      { returnDocument: "after" },
    );
  // Clore la séance efface sa date si elle a commencé ; une date déjà fixée
  // pour la séance suivante reste.
  await db.collection(CAMPAIGNS).updateOne({ _id: new ObjectId(id), "nextSession.startsAt": { $lte: new Date() } }, { $unset: { nextSession: "" } });
  return doc?.sessionCount ?? 0;
}

// ---------------------------------------------------------------------------
// Campagnes entre amis : joueurs, invitations, lien
// ---------------------------------------------------------------------------

/** Le nombre de joueurs permis, selon l'abonnement du MJ. */
export async function campaignPlayerLimit(gmUserId: string): Promise<number> {
  return (await userHasEntitlement(gmUserId, "sub:campaign-large")) ? CAMPAIGN_MAX_PLAYERS_EXPERT : CAMPAIGN_MAX_PLAYERS;
}

/** Les places prises : les joueurs (MJ non compté) et les invitations en attente, sauf celle de `except`. */
export async function seatsTaken(campaign: Campaign, exceptUserId?: string): Promise<number> {
  const players = (campaign.members ?? []).filter((member) => member.userId !== campaign.gmUserId).length;
  const pending = await db
    .collection(INVITATIONS)
    .countDocuments({ campaignId: new ObjectId(campaign.id), status: "pending", ...(exceptUserId ? { invitedUserId: { $ne: exceptUserId } } : {}) });
  return players + pending;
}

const SEAT_LOCK_MS = 10_000;

/**
 * Les places se prennent l'une après l'autre : compter puis écrire n'est sûr que
 * si personne d'autre ne compte en même temps (deux acceptations, deux
 * invitations croisées). Un verrou court sur la campagne les range en file ;
 * passé 10 s, un verrou oublié (fonction interrompue) est repris.
 */
async function withSeatLock<T>(campaignId: string, run: () => Promise<T>): Promise<T> {
  const _id = new ObjectId(campaignId);
  const token = randomBytes(8).toString("hex");
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const now = new Date();
    const taken = await db
      .collection(CAMPAIGNS)
      .updateOne({ _id, $or: [{ seatLock: { $exists: false } }, { "seatLock.at": { $lt: new Date(now.getTime() - SEAT_LOCK_MS) } }] }, { $set: { seatLock: { token, at: now } } });
    if (taken.matchedCount) {
      try {
        return await run();
      } finally {
        await db.collection(CAMPAIGNS).updateOne({ _id, "seatLock.token": token }, { $unset: { seatLock: "" } });
      }
    }
    if (!(await db.collection(CAMPAIGNS).countDocuments({ _id }, { limit: 1 }))) throw new CampaignError("Campagne introuvable.", 404);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new CampaignError("La campagne est occupée, réessayez dans un instant.", 409);
}

async function requireFriendsCampaign(id: string, userId: string): Promise<{ campaign: Campaign; role: CampaignRole }> {
  const found = await memberCampaign(id, userId);
  if (!found) throw new CampaignError("Campagne introuvable.", 404);
  if (found.campaign.playGroupId) throw new CampaignError("Les joueurs d'une campagne de groupe sont ceux du groupe.");
  return found;
}

async function toInvitations(docs: WithId<Document>[]): Promise<CampaignInvitation[]> {
  const users = await getUsersByIds([...new Set(docs.flatMap((doc) => [doc.invitedUserId as string, doc.invitedById as string]))]);
  const byId = new Map(users.map((user) => [user.id, user]));
  return docs.map((doc) => {
    const user = byId.get(doc.invitedUserId);
    const tag = userTag(user);
    return {
      id: doc._id.toString(),
      campaignId: doc.campaignId.toString(),
      userId: doc.invitedUserId,
      name: displayName(user) || "?",
      ...(tag ? { tag } : {}),
      ...(user?.avatar ? { avatar: user.avatar } : {}),
      invitedById: doc.invitedById,
      invitedByName: displayName(byId.get(doc.invitedById)),
      ...(doc.message ? { message: doc.message } : {}),
      createdAt: (doc.createdAt as Date).toISOString(),
    };
  });
}

/** Les invitations en attente d'une campagne entre amis (ses joueurs les voient). */
export async function listCampaignInvitations(id: string, userId: string): Promise<CampaignInvitation[]> {
  const { campaign } = await requireFriendsCampaign(id, userId);
  const docs = await db.collection(INVITATIONS).find({ campaignId: new ObjectId(campaign.id), status: "pending" }).sort({ createdAt: -1 }).limit(50).toArray();
  return toInvitations(docs);
}

export type InviteOutcome = { invited: CampaignInvitation[]; refused: { identifier: string; reason: string }[] };

/**
 * Invite des joueurs Joutes, par identifiant ou par pseudo#1234. Chaque
 * invitation prend une place jusqu'à sa réponse : la limite (7, ou 20 si le MJ
 * a Joutes Expert) compte les joueurs et les invitations en attente.
 */
export async function inviteToCampaign(id: string, userId: string, identifiers: string[], message?: string): Promise<InviteOutcome> {
  const { campaign, role } = await requireFriendsCampaign(id, userId);
  if (campaign.status !== "active") throw new CampaignError("La campagne est terminée.");
  if (!role.canInvite) throw new CampaignError("Seul le MJ invite dans cette campagne.", 403);
  const { outcome, notices } = await withSeatLock(campaign.id, () => inviteLocked(campaign, userId, identifiers, message));
  // Les notifications partent une fois le verrou rendu : lentes, elles ne doivent pas le faire expirer.
  await sendNotices(notices);
  return outcome;
}

type Notice = { userId: string; title: string; text: string; link?: string; failure: string };

async function sendNotices(notices: Notice[]): Promise<void> {
  for (const notice of notices) {
    await notifyUser(notice.userId, notice.title, notice.text, notice.link ? { link: notice.link } : undefined).catch((error) => console.error(notice.failure, error));
  }
}

async function inviteLocked(campaign: Campaign, userId: string, identifiers: string[], message?: string): Promise<{ outcome: InviteOutcome; notices: Notice[] }> {
  // Relue sous le verrou : les joueurs et les invitations ont pu changer.
  const fresh = (await getCampaign(campaign.id)) ?? campaign;
  const limit = await campaignPlayerLimit(fresh.gmUserId);
  let taken = await seatsTaken(fresh);
  const outcome: InviteOutcome = { invited: [], refused: [] };
  const notices: Notice[] = [];
  // Un joueur retiré par le MJ ne revient que sur une invitation du MJ lui-même.
  const removed = new Set(
    fresh.gmUserId === userId
      ? []
      : (((await db.collection(CAMPAIGNS).findOne({ _id: new ObjectId(campaign.id) }, { projection: { removedUserIds: 1 } }))?.removedUserIds as string[] | undefined) ?? []),
  );
  const inviter = (await getUsersByIds([userId]))[0];
  const note = message?.trim().slice(0, 300) || undefined;
  for (const raw of [...new Set(identifiers.map((value) => value.trim()).filter(Boolean))].slice(0, 20)) {
    const user = await getUserByTagOrId(raw);
    if (!user) {
      outcome.refused.push({ identifier: raw, reason: "Joueur introuvable." });
      continue;
    }
    if (fresh.members?.some((member) => member.userId === user.id)) {
      outcome.refused.push({ identifier: raw, reason: "Déjà dans la campagne." });
      continue;
    }
    if (removed.has(user.id)) {
      outcome.refused.push({ identifier: raw, reason: "Retiré par le MJ : seul le MJ peut l'inviter de nouveau." });
      continue;
    }
    if (taken >= limit) {
      outcome.refused.push({
        identifier: raw,
        reason: limit < CAMPAIGN_MAX_PLAYERS_EXPERT ? `La campagne est complète (${limit} joueurs, 20 avec Joutes Expert pour le MJ).` : `La campagne est complète (${limit} joueurs).`,
      });
      continue;
    }
    const now = new Date();
    const result = await db.collection(INVITATIONS).findOneAndUpdate(
      { campaignId: new ObjectId(campaign.id), invitedUserId: user.id, status: "pending" },
      { $setOnInsert: { campaignId: new ObjectId(campaign.id), invitedUserId: user.id, invitedById: userId, status: "pending", createdAt: now, ...(note ? { message: note } : {}) }, $set: { updatedAt: now } },
      { upsert: true, returnDocument: "after", includeResultMetadata: true },
    ).catch((error: { code?: number }) => {
      // Deux envois croisés : l'index unique des invitations en attente a gardé le premier.
      if (error?.code === 11000) return null;
      throw error;
    });
    if (!result) {
      outcome.refused.push({ identifier: raw, reason: "Déjà invité." });
      continue;
    }
    const doc = result.value;
    if (!doc) continue;
    if (result.lastErrorObject?.updatedExisting) {
      outcome.refused.push({ identifier: raw, reason: "Déjà invité." });
      continue;
    }
    taken += 1;
    outcome.invited.push(...(await toInvitations([doc])));
    notices.push({
      userId: user.id,
      title: "Invitation à une campagne",
      text: `${displayName(inviter) || "Un joueur"} vous invite à jouer à « ${campaign.name} »${campaign.gameName ? ` (${campaign.gameName})` : ""}.`,
      link: `/campaigns/${campaign.id}`,
      failure: "Notification d'invitation à une campagne en échec",
    });
  }
  return { outcome, notices };
}

/** Annule une invitation en attente : le MJ, ou celui qui l'a envoyée. */
export async function cancelCampaignInvitation(id: string, invitationId: string, userId: string): Promise<void> {
  const { campaign, role } = await requireFriendsCampaign(id, userId);
  if (!ObjectId.isValid(invitationId)) throw new CampaignError("Invitation introuvable.", 404);
  const result = await db
    .collection(INVITATIONS)
    .deleteOne({ _id: new ObjectId(invitationId), campaignId: new ObjectId(campaign.id), status: "pending", ...(role.isGm ? {} : { invitedById: userId }) });
  if (!result.deletedCount) throw new CampaignError("Invitation introuvable.", 404);
}

/** Relance une invitation en attente (une fois par jour au plus). */
export async function remindCampaignInvitation(id: string, invitationId: string, userId: string): Promise<void> {
  const { campaign, role } = await requireFriendsCampaign(id, userId);
  if (!role.canInvite) throw new CampaignError("Seul le MJ relance une invitation.", 403);
  if (!ObjectId.isValid(invitationId)) throw new CampaignError("Invitation introuvable.", 404);
  const now = new Date();
  const exists = await db.collection(INVITATIONS).countDocuments({ _id: new ObjectId(invitationId), campaignId: new ObjectId(campaign.id), status: "pending" }, { limit: 1 });
  if (!exists) throw new CampaignError("Invitation introuvable.", 404);
  const doc = await db.collection(INVITATIONS).findOneAndUpdate(
    {
      _id: new ObjectId(invitationId),
      campaignId: new ObjectId(campaign.id),
      status: "pending",
      $or: [{ remindedAt: { $exists: false } }, { remindedAt: { $lt: new Date(now.getTime() - REMIND_EVERY_MS) } }],
    },
    { $set: { remindedAt: now } },
  );
  if (!doc) throw new CampaignError("Déjà relancée aujourd'hui.", 429);
  const inviter = (await getUsersByIds([userId]))[0];
  await notifyUser(doc.invitedUserId, "Invitation à une campagne", `${displayName(inviter) || "Un joueur"} vous attend dans « ${campaign.name} ».`, {
    link: `/campaigns/${campaign.id}`,
  }).catch((error) => console.error("Relance d'invitation en échec", error));
}

async function toMyInvitations(docs: WithId<Document>[]): Promise<MyCampaignInvitation[]> {
  if (!docs.length) return [];
  const campaigns = await toCampaigns(await db.collection(CAMPAIGNS).find({ _id: { $in: docs.map((doc) => doc.campaignId) } }).toArray());
  const byId = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  const invitations = await toInvitations(docs);
  return invitations.flatMap((invitation) => {
    const campaign = byId.get(invitation.campaignId);
    if (!campaign || campaign.status !== "active") return [];
    return [
      {
        ...invitation,
        campaign: {
          id: campaign.id,
          name: campaign.name,
          ...(campaign.gameId ? { gameId: campaign.gameId, gameName: campaign.gameName, gameSlug: campaign.gameSlug } : {}),
          gmName: campaign.gmName ?? "",
          sessionCount: campaign.sessionCount,
          players: (campaign.members ?? []).map((member) => ({ name: member.name, ...(member.avatar ? { avatar: member.avatar } : {}) })),
        },
      },
    ];
  });
}

/** Mes invitations en attente. */
export async function listMyCampaignInvitations(userId: string): Promise<MyCampaignInvitation[]> {
  const docs = await db.collection(INVITATIONS).find({ invitedUserId: userId, status: "pending" }).sort({ createdAt: -1 }).limit(50).toArray();
  return toMyInvitations(docs);
}

/** Mon invitation en attente à cette campagne, s'il y en a une. */
export async function getMyCampaignInvitation(campaignId: string, userId: string): Promise<MyCampaignInvitation | null> {
  if (!ObjectId.isValid(campaignId)) return null;
  const doc = await db.collection(INVITATIONS).findOne({ campaignId: new ObjectId(campaignId), invitedUserId: userId, status: "pending" });
  return doc ? ((await toMyInvitations([doc]))[0] ?? null) : null;
}

/** Fait entrer un joueur : la place est vérifiée, son invitation éventuelle est close. */
async function join(campaign: Campaign, userId: string): Promise<boolean> {
  const notice = await withSeatLock(campaign.id, () => joinLocked(campaign.id, userId));
  if (!notice) return false;
  await sendNotices([notice]);
  return true;
}

/** Rend la notification à envoyer au MJ si le joueur est vraiment entré, `null` sinon. */
async function joinLocked(campaignId: string, userId: string): Promise<Notice | null> {
  // Relue sous le verrou : deux entrées croisées comptent l'une après l'autre.
  const campaign = await getCampaign(campaignId);
  if (!campaign) throw new CampaignError("Campagne introuvable.", 404);
  if (campaign.status !== "active") throw new CampaignError("La campagne est terminée.");
  if (campaign.members?.some((member) => member.userId === userId)) return null;
  const limit = await campaignPlayerLimit(campaign.gmUserId);
  if ((await seatsTaken(campaign, userId)) >= limit) throw new CampaignError("La campagne est complète.", 409);
  const now = new Date();
  // La garde `members.userId: { $ne }` rend l'entrée idempotente ; une invitation acceptée efface un ancien retrait.
  const entered = await db
    .collection(CAMPAIGNS)
    .updateOne(
      { _id: new ObjectId(campaign.id), "members.userId": { $ne: userId } },
      { $push: { members: { userId, joinedAt: now } } as Document, $pull: { removedUserIds: userId } as Document, $set: { updatedAt: now } },
    );
  await db.collection(INVITATIONS).updateMany({ campaignId: new ObjectId(campaign.id), invitedUserId: userId, status: "pending" }, { $set: { status: "accepted", updatedAt: now } });
  if (entered.modifiedCount !== 1) return null;
  const user = (await getUsersByIds([userId]))[0];
  return {
    userId: campaign.gmUserId,
    title: "Un joueur a rejoint votre campagne",
    text: `${displayName(user) || "Un joueur"} a rejoint « ${campaign.name} ».`,
    link: `/campaigns/${campaign.id}`,
    failure: "Notification d'arrivée dans une campagne en échec",
  };
}

/** Accepte ou refuse mon invitation à une campagne. */
export async function respondToCampaignInvitation(campaignId: string, userId: string, accept: boolean): Promise<Campaign> {
  const campaign = await getCampaign(campaignId);
  if (!campaign || campaign.playGroupId) throw new CampaignError("Invitation introuvable.", 404);
  const pending = await db.collection(INVITATIONS).findOne({ campaignId: new ObjectId(campaign.id), invitedUserId: userId, status: "pending" });
  if (!pending) throw new CampaignError("Invitation introuvable.", 404);
  if (!accept) {
    await db.collection(INVITATIONS).updateOne({ _id: pending._id }, { $set: { status: "declined", updatedAt: new Date() } });
    return campaign;
  }
  await join(campaign, userId);
  return (await getCampaign(campaign.id))!;
}

function newLinkToken(): string {
  return randomBytes(16).toString("hex");
}

/** Le lien d'invitation, pour qui peut inviter ; `null` s'il n'y en a pas ou qu'il a expiré. */
export async function getCampaignInviteLink(id: string, userId: string): Promise<{ token: string; expiresAt: string; uses: number } | null> {
  const { campaign, role } = await requireFriendsCampaign(id, userId);
  if (!role.canInvite) return null;
  const doc = await db.collection(CAMPAIGNS).findOne({ _id: new ObjectId(campaign.id) }, { projection: { inviteLink: 1 } });
  const link = doc?.inviteLink as { token: string; expiresAt: Date; uses?: number } | undefined;
  if (!link || link.expiresAt.getTime() < Date.now()) return null;
  return { token: link.token, expiresAt: link.expiresAt.toISOString(), uses: link.uses ?? 0 };
}

/** Crée (ou remplace) le lien d'invitation : sept jours, l'ancien cesse de marcher. Réservé au MJ. */
export async function renewCampaignInviteLink(id: string, userId: string): Promise<{ token: string; expiresAt: string; uses: number }> {
  const { campaign, role } = await requireFriendsCampaign(id, userId);
  if (!role.isGm) throw new CampaignError("Seul le MJ crée un lien d'invitation.", 403);
  if (campaign.status !== "active") throw new CampaignError("La campagne est terminée.");
  const link = { token: newLinkToken(), expiresAt: new Date(Date.now() + CAMPAIGN_LINK_DAYS * 24 * 60 * 60 * 1000), uses: 0 };
  await db.collection(CAMPAIGNS).updateOne({ _id: new ObjectId(campaign.id) }, { $set: { inviteLink: link } });
  return { token: link.token, expiresAt: link.expiresAt.toISOString(), uses: 0 };
}

export async function disableCampaignInviteLink(id: string, userId: string): Promise<void> {
  const { campaign, role } = await requireFriendsCampaign(id, userId);
  if (!role.isGm) throw new CampaignError("Seul le MJ désactive le lien d'invitation.", 403);
  await db.collection(CAMPAIGNS).updateOne({ _id: new ObjectId(campaign.id) }, { $unset: { inviteLink: "" } });
}

/** La campagne d'un lien d'invitation encore valable. */
export async function findCampaignByInviteToken(token: string): Promise<Campaign | null> {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  const doc = await db.collection(CAMPAIGNS).findOne({ "inviteLink.token": token, "inviteLink.expiresAt": { $gt: new Date() }, playGroupId: { $exists: false } });
  return doc ? (await toCampaigns([doc]))[0] : null;
}

/** Rejoint une campagne par son lien : la même entrée qu'une invitation acceptée. */
export async function joinCampaignByLink(token: string, userId: string): Promise<Campaign> {
  const campaign = await findCampaignByInviteToken(token);
  if (!campaign) throw new CampaignError("Ce lien d'invitation n'est plus valable.", 404);
  if (campaign.members?.some((member) => member.userId === userId)) return campaign;
  // Un joueur que le MJ a retiré ne revient pas par le lien : il lui faut une nouvelle invitation.
  if (await db.collection(CAMPAIGNS).countDocuments({ _id: new ObjectId(campaign.id), removedUserIds: userId }, { limit: 1 })) {
    throw new CampaignError("Le MJ vous a retiré de cette campagne : demandez-lui une nouvelle invitation.", 403);
  }
  if (await join(campaign, userId)) {
    await db.collection(CAMPAIGNS).updateOne({ _id: new ObjectId(campaign.id), "inviteLink.token": token }, { $inc: { "inviteLink.uses": 1 } });
  }
  return (await getCampaign(campaign.id))!;
}

/**
 * Un joueur quitte la campagne, ou le MJ le retire. Ses fiches s'en détachent
 * et redeviennent privées ; ses notes « pour la table » restent dans le
 * journal, à son nom. Le MJ ne part pas sans passer son rôle.
 */
export async function removeCampaignMember(id: string, byUserId: string, memberUserId: string): Promise<void> {
  const { campaign, role } = await requireFriendsCampaign(id, byUserId);
  const self = byUserId === memberUserId;
  if (!self && !role.isGm) throw new CampaignError("Seul le MJ retire un joueur.", 403);
  if (memberUserId === campaign.gmUserId) throw new CampaignError("Le MJ passe d'abord son rôle à un autre joueur (ou supprime la campagne).");
  if (!campaign.members?.some((member) => member.userId === memberUserId)) throw new CampaignError("Ce joueur n'est pas dans la campagne.", 404);
  const _id = new ObjectId(campaign.id);
  await db
    .collection(CAMPAIGNS)
    .updateOne({ _id }, { $pull: { members: { userId: memberUserId } } as Document, ...(self ? {} : { $addToSet: { removedUserIds: memberUserId } as Document }), $set: { updatedAt: new Date() } });
  await adoptLooseNotes(_id, memberUserId);
  await detachCharacters(_id, memberUserId);
  await releasePrivateNotes(_id, memberUserId);
  // Ses notes privées sans fiche n'ont plus de journal où être lues : elles partent avec lui.
  await db.collection(JOURNAL_NOTES).deleteMany({ campaignId: _id, authorId: memberUserId, visibility: { $ne: "table" }, characterId: { $exists: false } });
  if (!self) {
    await notifyUser(memberUserId, "Campagne quittée", `Le MJ vous a retiré de « ${campaign.name} ». Vos fiches en sont détachées.`).catch((error) =>
      console.error("Notification de retrait d'une campagne en échec", error),
    );
  }
}

// ---------------------------------------------------------------------------
// La prochaine séance : sa date, et l'agenda de ses joueurs
// ---------------------------------------------------------------------------

/** Une séance dure au plus deux jours (un week-end de jeu). */
const NEXT_SESSION_MAX_MS = 48 * 60 * 60 * 1000;

/**
 * Les joueurs dont l'agenda montre la séance. Entre amis : tous les joueurs
 * de la campagne, MJ compris, fiche posée ou non. Dans un groupe de jeu : le
 * MJ et ceux qui ont posé une fiche dans la campagne, pas tout le groupe.
 */
export async function campaignAttendeeIds(campaign: Campaign): Promise<string[]> {
  if (!campaign.playGroupId) return [...new Set([campaign.gmUserId, ...(campaign.members ?? []).map((member) => member.userId)])];
  const owners = (await db
    .collection("characters")
    .distinct("ownerId", { campaignId: new ObjectId(campaign.id), deleted: { $ne: true }, archived: { $ne: true } })) as unknown[];
  // `ownerId` est un ObjectId dans `characters`, une chaîne partout ailleurs.
  const ids = [...new Set([campaign.gmUserId, ...owners.map((owner) => String(owner))])];
  // Une fiche reste parfois rattachée après un départ du groupe : seuls ses membres comptent.
  const group = await db.collection("playGroups").findOne({ id: campaign.playGroupId }, { projection: { "members.userId": 1 } });
  const inGroup = new Set(((group?.members ?? []) as { userId: string }[]).map((member) => member.userId));
  return ids.filter((id) => inGroup.has(id));
}

function formatSessionDate(iso: string): string {
  // Les notifications s'écrivent en français, à l'heure de Paris, comme les autres.
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(new Date(iso));
}

function campaignHref(campaign: Pick<Campaign, "id" | "playGroupId">): string {
  return campaign.playGroupId ? `/play-groups/${campaign.playGroupId}?view=characters&campaign=${campaign.id}` : `/campaigns/${campaign.id}`;
}

/** Fixe ou déplace la prochaine séance (le MJ, ou un administrateur du groupe). */
export async function setCampaignNextSession(
  id: string,
  userId: string,
  input: { startsAt: string; endsAt: string; place?: string; notify?: boolean },
  now: Date = new Date(),
): Promise<Campaign> {
  const campaign = await getCampaign(id);
  if (!campaign) throw new CampaignError("Campagne introuvable.", 404);
  const role = await campaignRole(campaign, userId);
  if (!role.member) throw new CampaignError("Campagne introuvable.", 404);
  if (!role.canManage) throw new CampaignError("Seul le MJ fixe la prochaine séance.", 403);
  if (campaign.status !== "active") throw new CampaignError("La campagne est terminée.");
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new CampaignError("Date de séance invalide.");
  if (endsAt <= startsAt) throw new CampaignError("La séance doit finir après son début.");
  if (endsAt.getTime() - startsAt.getTime() > NEXT_SESSION_MAX_MS) throw new CampaignError("Une séance dure au plus 48 heures.");
  if (endsAt <= now) throw new CampaignError("Cette séance serait déjà finie.");
  const place = input.place?.trim().slice(0, 120);
  const moved = Boolean(campaign.nextSession);
  await db.collection(CAMPAIGNS).updateOne(
    { _id: new ObjectId(id) },
    { $set: { nextSession: { startsAt, endsAt, ...(place ? { place } : {}), setById: userId, setAt: now }, updatedAt: now } },
  );
  const fresh = (await getCampaign(id))!;
  const sameDate = moved && campaign.nextSession?.startsAt === fresh.nextSession?.startsAt && campaign.nextSession?.endsAt === fresh.nextSession?.endsAt;
  const unchanged = sameDate && (campaign.nextSession?.place ?? "") === (fresh.nextSession?.place ?? "");
  if (input.notify !== false && !unchanged) {
    const by = displayName((await getUsersByIds([userId]))[0]) || "Le MJ";
    const when = formatSessionDate(startsAt.toISOString());
    const where = place ? ` (${place})` : "";
    const title = !moved ? "Prochaine séance fixée" : sameDate ? "Séance modifiée" : "Séance déplacée";
    const text = !moved
      ? `${by} a fixé la prochaine séance de « ${fresh.name} » au ${when}${where}.`
      : `${by} a changé la prochaine séance de « ${fresh.name} » : ${when}${where}.`;
    const recipients = (await campaignAttendeeIds(fresh)).filter((attendee) => attendee !== userId);
    await sendNotices(recipients.map((recipient) => ({ userId: recipient, title, text, link: campaignHref(fresh), failure: "Notification de séance en échec" })));
  }
  return fresh;
}

/** Efface la date de la prochaine séance, sans prévenir personne. */
export async function clearCampaignNextSession(id: string, userId: string): Promise<Campaign> {
  const campaign = await getCampaign(id);
  if (!campaign) throw new CampaignError("Campagne introuvable.", 404);
  const role = await campaignRole(campaign, userId);
  if (!role.member) throw new CampaignError("Campagne introuvable.", 404);
  if (!role.canManage) throw new CampaignError("Seul le MJ efface la prochaine séance.", 403);
  await db.collection(CAMPAIGNS).updateOne({ _id: new ObjectId(id) }, { $unset: { nextSession: "" }, $set: { updatedAt: new Date() } });
  return (await getCampaign(id))!;
}

/**
 * Les séances de campagne qui croisent `[from, to]` dans l'agenda de ce
 * joueur : celles des campagnes entre amis dont il est, et celles des
 * campagnes de groupe dont il est le MJ ou où il a posé une fiche (et dont il
 * est toujours membre du groupe). Une séance en cours y reste jusqu'à sa fin.
 */
export async function listCampaignSessionsFor(
  userId: string,
  range: { from: Date; to: Date; gameIds?: string[] },
): Promise<CampaignSessionItem[]> {
  const when = { "nextSession.endsAt": { $gte: range.from }, "nextSession.startsAt": { $lte: range.to } };
  const games = range.gameIds?.filter((gameId) => ObjectId.isValid(gameId)).map((gameId) => new ObjectId(gameId));
  const byGame = games ? { gameId: { $in: games } } : {};
  const placed = (await db
    .collection("characters")
    .distinct("campaignId", { ownerId: ObjectId.isValid(userId) ? new ObjectId(userId) : userId, campaignId: { $exists: true }, deleted: { $ne: true }, archived: { $ne: true } })) as ObjectId[];
  const docs = await db
    .collection(CAMPAIGNS)
    .find({
      status: "active",
      ...when,
      ...byGame,
      $or: [
        { "members.userId": userId },
        { playGroupId: { $exists: true }, gmUserId: userId },
        ...(placed.length ? [{ playGroupId: { $exists: true }, _id: { $in: placed } }] : []),
      ],
    })
    .sort({ "nextSession.startsAt": 1 })
    .limit(50)
    .toArray();
  const campaigns = await toCampaigns(docs);
  const groupIds = [...new Set(campaigns.map((campaign) => campaign.playGroupId).filter(Boolean))] as string[];
  const groups = groupIds.length
    ? await db.collection("playGroups").find({ id: { $in: groupIds }, "members.userId": userId }, { projection: { id: 1, name: 1 } }).toArray()
    : [];
  const groupNames = new Map(groups.map((group) => [group.id as string, group.name as string]));
  const gameIds = [...new Set(campaigns.map((campaign) => campaign.gameId).filter(Boolean))].map((gameId) => new ObjectId(gameId));
  const icons = gameIds.length ? await db.collection("games").find({ _id: { $in: gameIds } }, { projection: { icon: 1 } }).toArray() : [];
  const iconOf = new Map(icons.map((game) => [game._id.toString(), game.icon as string | undefined]));
  return campaigns.flatMap((campaign) => {
    if (!campaign.nextSession) return [];
    if (campaign.playGroupId && !groupNames.has(campaign.playGroupId)) return [];
    const icon = campaign.gameId ? iconOf.get(campaign.gameId) : undefined;
    return [
      {
        ...campaign.nextSession,
        campaignId: campaign.id,
        campaignName: campaign.name,
        session: campaign.sessionCount + 1,
        isGm: campaign.gmUserId === userId,
        friends: campaign.friends,
        ...(campaign.playGroupId ? { playGroupId: campaign.playGroupId, playGroupName: groupNames.get(campaign.playGroupId) } : {}),
        ...(campaign.gameId ? { gameId: campaign.gameId, gameName: campaign.gameName, gameSlug: campaign.gameSlug } : {}),
        ...(icon ? { gameIcon: icon } : {}),
        href: campaignHref(campaign),
      },
    ];
  });
}

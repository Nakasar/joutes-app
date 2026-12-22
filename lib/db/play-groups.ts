import db from "@/lib/mongodb";
import { Filter, ObjectId, UpdateFilter, WithId } from "mongodb";
import { purgeStreamTarget } from "@/lib/db/stream-links";
import { readRollFilter } from "@/lib/play-groups/access";
import { removeOwnerPlayGroupDecks } from "@/lib/db/play-group-decks";
import type {
  PlayGroup,
  PlayGroupAnnouncement,
  PlayGroupContentItem,
  PlayGroupDocument,
  PlayGroupFollowerDocument,
  PlayGroupInvitation,
  PlayGroupInvitationDocument,
  PlayGroupLiveStream,
  PlayGroupMember,
  PlayGroupMemberRole,
  PlayGroupOptions,
  PlayGroupVisibility,
} from "@/lib/types/PlayGroup";
import { PLAY_GROUP_MAX_LIVES } from "@/lib/types/PlayGroup";
import { queueAchievementCheck } from "@/lib/achievements/queue";

const PLAY_GROUPS_COLLECTION = "playGroups";
const PLAY_GROUP_INVITATIONS_COLLECTION = "playGroupInvitations";
const PLAY_GROUP_FOLLOWERS_COLLECTION = "playGroupFollowers";

const playGroupsCollection = db.collection<PlayGroupDocument>(PLAY_GROUPS_COLLECTION);
const playGroupInvitationsCollection = db.collection<PlayGroupInvitationDocument>(PLAY_GROUP_INVITATIONS_COLLECTION);
const playGroupFollowersCollection = db.collection<PlayGroupFollowerDocument>(PLAY_GROUP_FOLLOWERS_COLLECTION);

function toPlayGroup(doc: WithId<PlayGroupDocument>): PlayGroup {
  return {
    id: doc.id || doc._id.toString(),
    name: doc.name,
    description: doc.description || undefined,
    ownerId: doc.ownerId,
    visibility: doc.visibility,
    members: (doc.members || []).map((member: PlayGroupMember) => ({
      userId: member.userId,
      role: member.role,
      joinedAt: member.joinedAt,
    })),
    enabledGameIds: doc.enabledGameIds ?? null,
    options: doc.options,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** Whether a game is available for a group's collection/wishlists. `null` enabledGameIds means every game is allowed. */
export function isGameEnabledForPlayGroup(group: Pick<PlayGroup, "enabledGameIds">, gameId: string): boolean {
  return !group.enabledGameIds || group.enabledGameIds.includes(gameId);
}

function toPlayGroupInvitation(doc: WithId<PlayGroupInvitationDocument>): PlayGroupInvitation {
  return {
    id: doc.id || doc._id.toString(),
    playGroupId: doc.playGroupId,
    playGroupName: doc.playGroupName,
    invitedUserId: doc.invitedUserId,
    invitedById: doc.invitedById,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function createPlayGroup(input: { name: string; description?: string; ownerId: string }): Promise<PlayGroup> {
  const now = new Date().toISOString();
  const group: PlayGroupDocument = {
    _id: new ObjectId(),
    id: new ObjectId().toString(),
    name: input.name.trim(),
    description: input.description?.trim() || undefined,
    ownerId: input.ownerId,
    members: [{ userId: input.ownerId, role: "owner", joinedAt: now }],
    createdAt: now,
    updatedAt: now,
  };

  await playGroupsCollection.insertOne(group);
  queueAchievementCheck(input.ownerId, "social");

  return toPlayGroup(group);
}

export async function getPlayGroupsForUser(userId: string): Promise<PlayGroup[]> {
  const groups = await playGroupsCollection.find({ "members.userId": userId }).sort({ createdAt: -1 }).toArray();

  return groups.map(toPlayGroup);
}

export async function getPlayGroupById(playGroupId: string): Promise<PlayGroup | null> {
  const group = await playGroupsCollection.findOne({ id: playGroupId });
  return group ? toPlayGroup(group) : null;
}

/** Plusieurs groupes en une lecture, dans l'ordre demandé ; les introuvables sont omis. */
export async function getPlayGroupsByIds(playGroupIds: string[]): Promise<PlayGroup[]> {
  if (playGroupIds.length === 0) return [];
  const groups = await playGroupsCollection.find({ id: { $in: playGroupIds } }).toArray();
  const byId = new Map(groups.map((group) => [group.id, toPlayGroup(group)]));
  return playGroupIds.flatMap((id) => byId.get(id) ?? []);
}

export async function getPlayGroupByIdAndUser(playGroupId: string, userId: string): Promise<PlayGroup | null> {
  const group = await playGroupsCollection.findOne({ id: playGroupId, "members.userId": userId });
  return group ? toPlayGroup(group) : null;
}

export async function updatePlayGroupEnabledGames(playGroupId: string, enabledGameIds: string[] | null): Promise<PlayGroup | null> {
  const now = new Date().toISOString();
  const update: UpdateFilter<PlayGroupDocument> = enabledGameIds
    ? { $set: { enabledGameIds, updatedAt: now } }
    : { $set: { updatedAt: now }, $unset: { enabledGameIds: "" } };

  const result = await playGroupsCollection.findOneAndUpdate({ id: playGroupId }, update, { returnDocument: "after" });

  return result ? toPlayGroup(result) : null;
}

/** Le nom et la description du groupe — le reste de l'identité vit dans `options`. */
export async function updatePlayGroupProfile(
  playGroupId: string,
  input: { name: string; description?: string },
): Promise<PlayGroup | null> {
  const now = new Date().toISOString();
  const name = input.name.trim();
  const description = input.description?.trim();

  const result = await playGroupsCollection.findOneAndUpdate(
    { id: playGroupId },
    description
      ? { $set: { name, description, updatedAt: now } }
      : { $set: { name, updatedAt: now }, $unset: { description: "" } },
    { returnDocument: "after" },
  );

  return result ? toPlayGroup(result) : null;
}

/**
 * Écrit une partie de la personnalisation du groupe.
 *
 * Chaque clé est posée sur son propre sous-chemin (`options.theme`,
 * `options.links`…) plutôt qu'en réécrivant tout le bloc depuis une relecture :
 * deux admins qui enregistrent en même temps — l'un la marque, l'autre le
 * rythme — ne s'effacent plus l'un l'autre. Les listes (annonces, contenus,
 * directs) ont en plus leurs propres écritures ciblées, plus bas.
 */
export async function updatePlayGroupOptions(
  playGroupId: string,
  patch: Partial<PlayGroupOptions>,
): Promise<PlayGroup | null> {
  const now = new Date().toISOString();

  const set: Record<string, unknown> = { updatedAt: now };
  for (const [key, value] of Object.entries(patch)) {
    set[`options.${key}`] = value;
  }

  const result = await playGroupsCollection.findOneAndUpdate(
    { id: playGroupId },
    { $set: set },
    { returnDocument: "after" },
  );

  return result ? toPlayGroup(result) : null;
}

/** Une écriture ciblée sur une liste d'`options`, sans relire ni réécrire le reste. */
async function updateOptionsList(
  playGroupId: string,
  update: UpdateFilter<PlayGroupDocument>,
): Promise<PlayGroup | null> {
  const result = await playGroupsCollection.findOneAndUpdate(
    { id: playGroupId },
    { ...update, $set: { ...(update.$set ?? {}), updatedAt: new Date().toISOString() } },
    { returnDocument: "after" },
  );

  return result ? toPlayGroup(result) : null;
}

/** Les annonces du groupe, de la plus récente à la plus ancienne. */
export function sortPlayGroupAnnouncements(announcements: PlayGroupAnnouncement[]): PlayGroupAnnouncement[] {
  return [...announcements].sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

export async function addPlayGroupAnnouncement(
  playGroupId: string,
  announcement: PlayGroupAnnouncement,
): Promise<PlayGroup | null> {
  // En tête de liste, sans relire : deux annonces publiées coup sur coup se
  // suivent au lieu de s'écraser.
  return updateOptionsList(playGroupId, {
    $push: { "options.announcements": { $each: [announcement], $position: 0 } },
  } as UpdateFilter<PlayGroupDocument>);
}

export async function updatePlayGroupAnnouncement(
  playGroupId: string,
  announcementId: string,
  patch: Partial<Pick<PlayGroupAnnouncement, "title" | "body" | "scope">>,
): Promise<PlayGroup | null> {
  const group = await getPlayGroupById(playGroupId);
  if (!group) {
    return null;
  }

  const now = new Date().toISOString();
  const fields: Record<string, unknown> = { "options.announcements.$[item].updatedAt": now };
  for (const [key, value] of Object.entries(patch)) {
    fields[`options.announcements.$[item].${key}`] = value;
  }

  const result = await playGroupsCollection.findOneAndUpdate(
    { id: playGroupId },
    { $set: { ...fields, updatedAt: now } },
    { arrayFilters: [{ "item.id": announcementId }], returnDocument: "after" },
  );

  return result ? toPlayGroup(result) : null;
}

export async function removePlayGroupAnnouncement(playGroupId: string, announcementId: string): Promise<PlayGroup | null> {
  return updateOptionsList(playGroupId, {
    $pull: { "options.announcements": { id: announcementId } },
  } as UpdateFilter<PlayGroupDocument>);
}

export async function addPlayGroupContent(playGroupId: string, content: PlayGroupContentItem): Promise<PlayGroup | null> {
  return updateOptionsList(playGroupId, {
    $push: { "options.contents": { $each: [content], $position: 0 } },
  } as UpdateFilter<PlayGroupDocument>);
}

export async function updatePlayGroupContent(
  playGroupId: string,
  contentId: string,
  patch: Partial<Omit<PlayGroupContentItem, "id" | "authorId">>,
): Promise<PlayGroup | null> {
  const group = await getPlayGroupById(playGroupId);
  if (!group) {
    return null;
  }

  const now = new Date().toISOString();
  const fields: Record<string, unknown> = { "options.contents.$[item].updatedAt": now };
  for (const [key, value] of Object.entries(patch)) {
    fields[`options.contents.$[item].${key}`] = value;
  }

  const result = await playGroupsCollection.findOneAndUpdate(
    { id: playGroupId },
    { $set: { ...fields, updatedAt: now } },
    { arrayFilters: [{ "item.id": contentId }], returnDocument: "after" },
  );

  return result ? toPlayGroup(result) : null;
}

export async function removePlayGroupContent(playGroupId: string, contentId: string): Promise<PlayGroup | null> {
  return updateOptionsList(playGroupId, {
    $pull: { "options.contents": { id: contentId } },
  } as UpdateFilter<PlayGroupDocument>);
}

/**
 * Déclare — ou remplace — le direct d'un membre.
 *
 * Un membre ne tient qu'un direct à la fois : redéclarer remplace le sien
 * plutôt que d'en empiler un second. `startedAt` n'est réécrit que si l'URL
 * change, pour qu'une faute de frappe corrigée ne ramène pas « depuis 42 min »
 * à zéro.
 */
export async function setPlayGroupLiveStream(
  playGroupId: string,
  live: PlayGroupLiveStream,
): Promise<PlayGroup | null> {
  const group = await getPlayGroupById(playGroupId);
  if (!group) {
    return null;
  }

  const lives = group.options?.lives ?? [];
  const existing = lives.find((item) => item.memberId === live.memberId);
  const others = lives.filter((item) => item.memberId !== live.memberId);

  if (!existing && others.length >= PLAY_GROUP_MAX_LIVES) {
    return null;
  }

  const merged: PlayGroupLiveStream = {
    ...live,
    id: existing?.id ?? live.id,
    startedAt: existing && existing.url === live.url ? existing.startedAt : live.startedAt,
  };

  return updatePlayGroupOptions(playGroupId, { lives: [...others, merged] });
}

export async function removePlayGroupLiveStream(playGroupId: string, liveId: string): Promise<PlayGroup | null> {
  return updateOptionsList(playGroupId, {
    $pull: { "options.lives": { id: liveId } },
  } as UpdateFilter<PlayGroupDocument>);
}

/**
 * Les groupes visibles par ce lecteur, pour le rôle d'armes.
 *
 * Un groupe privé n'en sort que pour ses membres — la règle est écrite dans
 * `readRollFilter`, à côté de `isPlayGroupListable` qui la dit en clair. Sans
 * lecteur, seuls les groupes publics remontent.
 *
 * La borne existe parce que la page classe et cherche en mémoire : au-delà,
 * c'est une pagination qu'il faudra, pas une limite plus haute. Elle porte sur
 * les groupes visibles, le filtre étant appliqué par la requête.
 */
export async function listPlayGroups(
  limit = 120,
  viewerId: string | null = null,
): Promise<PlayGroup[]> {
  // Le filtre est posé dans la requête, pas après : un groupe privé ne doit pas
  // seulement être caché à l'écran, il ne doit pas quitter la base. C'est aussi
  // ce qui fait porter la borne sur les groupes visibles plutôt que sur un
  // paquet dont une partie serait ensuite jetée. La règle elle-même vit dans
  // `readRollFilter`, à côté de `isPlayGroupListable` qui la dit en clair.
  const docs = await playGroupsCollection
    .find(
      readRollFilter(viewerId) as Filter<PlayGroupDocument>,
      {
        // Le corps d'un article fait des dizaines de milliers de caractères et
        // la page n'en montre que le titre : les tirer pour cent groupes à
        // chaque requête coûterait mille fois ce qui s'affiche. Une projection
        // d'exclusion — les deux corps, rien d'autre — laisse le reste intact.
        projection: { "options.contents.body": 0, "options.announcements.body": 0 },
      },
    )
    .sort({ updatedAt: -1 })
    .limit(limit)
    .toArray();

  return docs.map(toPlayGroup);
}

/** Rendre le groupe public, ou le retirer du rôle d'armes. */
export async function setPlayGroupVisibility(
  playGroupId: string,
  visibility: PlayGroupVisibility,
): Promise<PlayGroup | null> {
  const result = await playGroupsCollection.findOneAndUpdate(
    { id: playGroupId },
    { $set: { visibility, updatedAt: new Date().toISOString() } },
    { returnDocument: "after" },
  );

  return result ? toPlayGroup(result) : null;
}

/**
 * Les abonnés de plusieurs groupes d'un coup.
 *
 * `countPlayGroupFollowers` appelée en boucle ferait une requête par groupe :
 * sur une page qui en affiche cent, c'est cent allers-retours pour trois
 * chiffres par ligne.
 */
export async function countFollowersByPlayGroup(playGroupIds: string[]): Promise<Map<string, number>> {
  if (playGroupIds.length === 0) {
    return new Map();
  }

  const rows = await playGroupFollowersCollection
    .aggregate<{ _id: string; count: number }>([
      { $match: { playGroupId: { $in: playGroupIds } } },
      { $group: { _id: "$playGroupId", count: { $sum: 1 } } },
    ])
    .toArray();

  return new Map(rows.map((row) => [row._id, row.count]));
}

export async function countPlayGroupFollowers(playGroupId: string): Promise<number> {
  return playGroupFollowersCollection.countDocuments({ playGroupId });
}

/**
 * Les groupes qu'un lecteur suit déjà.
 *
 * Le pendant en gros de `isFollowingPlayGroup` : la page d'exploration doit
 * savoir pour chaque ligne si le bouton dit « Suivre » ou « Suivi », et une
 * requête par ligne pour un booléen ne se défend pas.
 */
export async function readFollowedPlayGroupIds(userId: string): Promise<Set<string>> {
  const rows = await playGroupFollowersCollection
    .find({ userId }, { projection: { playGroupId: 1 } })
    .toArray();

  return new Set(rows.map((row) => row.playGroupId));
}

export async function isFollowingPlayGroup(playGroupId: string, userId: string): Promise<boolean> {
  const follower = await playGroupFollowersCollection.findOne({ playGroupId, userId });
  return !!follower;
}

/**
 * S'abonner à la vitrine. Idempotent : déjà abonné, rien ne change.
 *
 * `updateOne` avec `upsert` plutôt qu'un `findOne` suivi d'un `insertOne` :
 * deux requêtes parties du même double toucher ne peuvent pas créer deux
 * lignes, et le compteur d'abonnés ne peut donc pas compter deux fois la même
 * personne.
 */
export async function followPlayGroup(playGroupId: string, userId: string): Promise<boolean> {
  await playGroupFollowersCollection.updateOne(
    { playGroupId, userId },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        playGroupId,
        userId,
        createdAt: new Date().toISOString(),
      },
    },
    { upsert: true },
  );

  return true;
}

/** Se désabonner. Idempotent : pas abonné, rien ne change. */
export async function unfollowPlayGroup(playGroupId: string, userId: string): Promise<boolean> {
  await playGroupFollowersCollection.deleteOne({ playGroupId, userId });
  return false;
}

/**
 * Bascule l'abonnement à la vitrine, et renvoie l'état obtenu.
 *
 * Écrite par-dessus les deux verbes idempotents, en gardant sa suppression
 * d'abord : c'est elle qui rend la bascule atomique — supprimer puis, si rien
 * n'a été supprimé, ajouter. La server action du web l'appelle telle quelle.
 */
export async function togglePlayGroupFollower(playGroupId: string, userId: string): Promise<boolean> {
  const deleted = await playGroupFollowersCollection.deleteOne({ playGroupId, userId });
  if (deleted.deletedCount > 0) {
    return false;
  }

  return followPlayGroup(playGroupId, userId);
}

export async function addPlayGroupMember(playGroupId: string, userId: string, role: Exclude<PlayGroupMemberRole, "owner"> = "member"): Promise<boolean> {
  const now = new Date().toISOString();
  const filter: Filter<PlayGroupDocument> = { id: playGroupId, "members.userId": { $ne: userId } };
  const update: UpdateFilter<PlayGroupDocument> = {
    $push: { members: { userId, role, joinedAt: now } },
    $set: { updatedAt: now },
  };
  const result = await playGroupsCollection.updateOne(filter, update);
  if (result.modifiedCount > 0) queueAchievementCheck(userId, "social");

  return result.modifiedCount > 0;
}

export async function updatePlayGroupMemberRole(playGroupId: string, userId: string, role: PlayGroupMemberRole): Promise<boolean> {
  const now = new Date().toISOString();
  const filter: Filter<PlayGroupDocument> = { id: playGroupId, "members.userId": userId };
  const update: UpdateFilter<PlayGroupDocument> = {
    $set: {
      "members.$.role": role,
      updatedAt: now,
    },
  };
  const result = await playGroupsCollection.updateOne(filter, update);

  return result.modifiedCount > 0;
}

export async function removePlayGroupMember(playGroupId: string, userId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const filter: Filter<PlayGroupDocument> = { id: playGroupId };
  const update: UpdateFilter<PlayGroupDocument> = {
    $pull: { members: { userId } },
    $set: { updatedAt: now },
  };
  const result = await playGroupsCollection.updateOne(filter, update);

  if (result.modifiedCount > 0) {
    // Un membre qui part emporte ses decks : le groupe ne garde pas ouverte
    // une liste privée dont l'auteur n'est plus là.
    await removeOwnerPlayGroupDecks(playGroupId, userId);
  }

  return result.modifiedCount > 0;
}

export async function createPlayGroupInvitation(input: {
  playGroupId: string;
  playGroupName: string;
  invitedUserId: string;
  invitedById: string;
}): Promise<PlayGroupInvitation> {
  const now = new Date().toISOString();
  const invitation: PlayGroupInvitationDocument = {
    _id: new ObjectId(),
    id: new ObjectId().toString(),
    playGroupId: input.playGroupId,
    playGroupName: input.playGroupName,
    invitedUserId: input.invitedUserId,
    invitedById: input.invitedById,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  await playGroupInvitationsCollection.insertOne(invitation);
  return toPlayGroupInvitation(invitation);
}

/** Les invitations encore en attente d'un groupe — l'écran des membres les liste. */
export async function getPendingInvitationsForPlayGroup(playGroupId: string): Promise<PlayGroupInvitation[]> {
  const invitations = await playGroupInvitationsCollection
    .find({ playGroupId, status: "pending" })
    .sort({ createdAt: -1 })
    .toArray();

  return invitations.map(toPlayGroupInvitation);
}

/**
 * Annule une invitation en attente.
 *
 * Supprimée plutôt que marquée « refusée » : le refus appartient à l'invité,
 * et lui prêter un geste qu'il n'a pas fait fausserait son historique.
 */
export async function cancelPlayGroupInvitation(invitationId: string, playGroupId: string): Promise<boolean> {
  const result = await playGroupInvitationsCollection.deleteOne({ id: invitationId, playGroupId, status: "pending" });
  return result.deletedCount > 0;
}

export async function getPendingInvitationsForUser(userId: string): Promise<PlayGroupInvitation[]> {
  const invitations = await playGroupInvitationsCollection.find({ invitedUserId: userId, status: "pending" }).sort({ createdAt: -1 }).toArray();

  return invitations.map(toPlayGroupInvitation);
}

export async function acceptPlayGroupInvitation(invitationId: string, userId: string): Promise<PlayGroup | null> {
  const invitation = await playGroupInvitationsCollection.findOne({ id: invitationId, invitedUserId: userId, status: "pending" });
  if (!invitation) {
    return null;
  }

  const group = await getPlayGroupById(invitation.playGroupId);
  if (!group) {
    return null;
  }

  const alreadyMember = group.members.some((member) => member.userId === userId);
  if (alreadyMember) {
    await playGroupInvitationsCollection.updateOne({ id: invitationId }, { $set: { status: "accepted", updatedAt: new Date().toISOString() } });
    return group;
  }

  const now = new Date().toISOString();
  await playGroupsCollection.updateOne(
    { id: invitation.playGroupId } as Filter<PlayGroupDocument>,
    {
      $push: { members: { userId, role: "member", joinedAt: now } },
      $set: { updatedAt: now },
    } as UpdateFilter<PlayGroupDocument>
  );

  await playGroupInvitationsCollection.updateOne(
    { id: invitationId },
    { $set: { status: "accepted", updatedAt: now } }
  );
  queueAchievementCheck(userId, "social");

  return getPlayGroupById(invitation.playGroupId);
}

/**
 * Suppression d'un groupe de jeu et de ses invitations (modération). Les
 * listes possédées par le groupe sont supprimées par l'appelant
 * (`lib/db/reportable-content.ts`) pour éviter un cycle d'imports.
 */
export async function deletePlayGroup(playGroupId: string): Promise<boolean> {
  const result = await playGroupsCollection.deleteOne({ id: playGroupId });
  if (result.deletedCount === 0) {
    return false;
  }

  await playGroupInvitationsCollection.deleteMany({ playGroupId });
  await playGroupFollowersCollection.deleteMany({ playGroupId });

  // Le groupe disparaît, les directs qui devaient s'y annoncer aussi : une
  // destination fantôme ferait échouer une annonce sur deux sans que son
  // propriétaire comprenne pourquoi (voir `docs/STREAM_LINKING.md`).
  //
  // Au mieux, et jamais au prix de la suppression : le groupe est **déjà** parti
  // quand on arrive ici, et jeter maintenant ferait rendre un échec pour une
  // opération réussie. Une destination restée en place est inoffensive :
  // l'annonce la saute faute de droit, et l'écran de compte l'affiche comme
  // supprimée pour qu'on l'ôte.
  try {
    await purgeStreamTarget({ kind: "play-group", id: playGroupId });
  } catch (error) {
    console.error(`Purge des destinations de direct du groupe ${playGroupId} impossible:`, error);
  }

  return true;
}

import "server-only";

import { randomBytes } from "node:crypto";
import { del, list } from "@vercel/blob";
import { ObjectId, type Document } from "mongodb";
import { isAdminUserId } from "@/lib/admin/access";
import db from "@/lib/mongodb";
import { deleteCampaign, removeCampaignMember } from "@/lib/db/campaigns";
import { deleteCharacter } from "@/lib/db/characters";
import { deleteCube } from "@/lib/db/cubes";
import { deleteDeck } from "@/lib/db/decks";
import { deleteEventsByLairId } from "@/lib/db/events";
import { deleteLair, removeOwnerFromLair } from "@/lib/db/lairs";
import { deleteCollection } from "@/lib/db/library-collections";
import { deleteResource } from "@/lib/db/library-resources";
import { deletePlayGroupSessions } from "@/lib/db/play-group-sessions";
import { deletePlayGroup, removePlayGroupMember } from "@/lib/db/play-groups";
import { deleteSellListsForPlayGroup } from "@/lib/db/sell-lists";
import { deleteWishlistsForPlayGroup } from "@/lib/db/wishlists";
import { blobFolderFor } from "@/lib/library/model";
import { importFolderFor } from "@/lib/sheets/import-upload";
import { DELETED_ACCOUNT_NAME, DELETED_COLLECTIONS, deletedAccountEmail, pickOrganizer, pickSuccessor } from "./deletion-plan";

/**
 * Suppression d'un compte par son propriétaire. Définitive et immédiate.
 *
 * Ce qui part et ce qui reste est dit dans `deletion-plan.ts`. L'ordre compte :
 * les contenus et leurs fichiers d'abord, le document du compte en dernier. Une
 * panne au milieu laisse la personne libre de recommencer (au pire en se
 * reconnectant), et chaque étape supporte d'être rejouée.
 */
export type DeleteAccountResult = { ok: true } | { ok: false; code: "NOT_FOUND" | "ADMIN" };

/** Les codes que better-auth envoie par e-mail : `<type>-otp-<adresse>`. */
const OTP_TYPES = ["sign-in", "email-verification", "forget-password", "change-email"];

type StoredUser = {
  _id: ObjectId;
  email?: string;
  displayName?: string;
  username?: string;
  createdAt?: Date | string;
  deletedAt?: Date;
};

export async function deleteAccount(userId: string): Promise<DeleteAccountResult> {
  if (!ObjectId.isValid(userId)) return { ok: false, code: "NOT_FOUND" };
  const _id = new ObjectId(userId);
  const user = await db.collection<StoredUser>("user").findOne({ _id });
  if (!user || user.deletedAt) return { ok: false, code: "NOT_FOUND" };
  // Un compte d'administration se retire d'abord de l'équipe : le supprimer
  // d'un clic laisserait la plateforme sans personne.
  if (await isAdminUserId(userId)) return { ok: false, code: "ADMIN" };

  // L'identifiant est rangé tantôt en texte, tantôt en ObjectId selon les
  // collections : les deux écritures se cherchent partout.
  const me = { $in: [userId, _id] };

  await handOverGroups(userId);
  await leaveCampaigns(userId);
  await leaveLairs(userId);
  await deleteOwnedContent(userId, me);
  await leaveEvents(userId, me);
  await handOverTournaments(userId);
  await anonymiseTournaments(userId, me, user);

  await db.collection("user").updateMany({ friends: me }, { $pull: { friends: me } } as Document);

  for (const [collection, fields] of Object.entries(DELETED_COLLECTIONS)) {
    // Les sessions partent en dernier, avec le compte.
    if (collection === "session") continue;
    await db.collection(collection).deleteMany({ $or: fields.map((field) => ({ [field]: me })) });
  }

  if (user.email) {
    const email = user.email.toLowerCase();
    await db.collection("verification").deleteMany({ identifier: { $in: OTP_TYPES.map((type) => `${type}-otp-${email}`) } });
  }

  // Avant de marquer le compte : une fois `deletedAt` écrit, plus personne ne
  // peut relancer la suppression pour finir ce qui aurait échoué ici.
  await deleteOwnFiles(userId);
  await db.collection("session").deleteMany({ userId: me });

  await db.collection("user").replaceOne(
    { _id },
    {
      name: DELETED_ACCOUNT_NAME,
      username: DELETED_ACCOUNT_NAME,
      displayName: DELETED_ACCOUNT_NAME,
      email: deletedAccountEmail(userId),
      emailVerified: false,
      isPublicProfile: false,
      lairs: [],
      games: [],
      friends: [],
      // Tout est coupé : l'absence de réglage vaut « activé » ailleurs.
      notifications: {
        emails: { weekly: { enabled: false }, platform: { enabled: false } },
        app: { weekly: { enabled: false }, push: { enabled: false } },
        discord: { dm: { enabled: false } },
      },
      createdAt: user.createdAt,
      deletedAt: new Date(),
    },
  );
  // Une connexion ouverte pendant l'effacement ne survit pas non plus.
  await db.collection("session").deleteMany({ userId: me });
  return { ok: true };
}

/** Ses groupes passent à quelqu'un d'autre ; un groupe où il n'y a plus personne disparaît. */
async function handOverGroups(userId: string): Promise<void> {
  const groups = await db
    .collection<{ id: string; ownerId: string; members: { userId: string; role: string; joinedAt: string }[] }>("playGroups")
    .find({ $or: [{ ownerId: userId }, { "members.userId": userId }] })
    .toArray();

  for (const group of groups) {
    const successor = pickSuccessor(group.members ?? [], userId);
    if (!successor) {
      await deleteEmptyGroup(group.id, userId);
      continue;
    }
    if (group.ownerId === userId) {
      await db
        .collection("playGroups")
        .updateOne({ id: group.id, "members.userId": successor }, { $set: { ownerId: successor, "members.$.role": "owner" } });
    }
    // Les campagnes du groupe qu'il menait reviennent au propriétaire du groupe.
    const owner = group.ownerId === userId ? successor : group.ownerId;
    await db.collection("campaigns").updateMany({ playGroupId: group.id, gmUserId: userId }, { $set: { gmUserId: owner } });
    await removePlayGroupMember(group.id, userId);
  }

  await db
    .collection("playGroupSessions")
    .updateMany({ "rsvps.userId": userId }, { $pull: { rsvps: { userId } } } as Document);
  await db
    .collection("playGroupSessions")
    .updateMany({ "slots.voterIds": userId }, { $pull: { "slots.$[].voterIds": userId } } as Document);
}

/** Le groupe part en dernier : tant qu'il existe, un nouvel essai retrouve ce qu'il possède. */
async function deleteEmptyGroup(groupId: string, userId: string): Promise<void> {
  // La dernière personne du groupe en devient propriétaire : supprimer une campagne le demande.
  await db.collection("playGroups").updateOne({ id: groupId, "members.userId": userId }, { $set: { ownerId: userId, "members.$.role": "owner" } });
  const campaigns = await db.collection("campaigns").find({ playGroupId: groupId }, { projection: { _id: 1 } }).toArray();
  for (const campaign of campaigns) await deleteCampaign(campaign._id.toString(), userId);

  const owner = ObjectId.isValid(groupId) ? { $in: [groupId, new ObjectId(groupId)] } : groupId;
  for (const collection of ["collection-cards", "collection-products", "collection-values"]) {
    await db.collection(collection).deleteMany({ playGroupId: owner });
  }
  await db.collection("collection-loans").deleteMany({ ownerId: owner, ownerType: "playGroup" });
  await Promise.all([deleteWishlistsForPlayGroup(groupId), deleteSellListsForPlayGroup(groupId), deletePlayGroupSessions(groupId)]);
  await deleteFolder(`play-groups/${groupId}/`);
  await deletePlayGroup(groupId);
}

/** Ses campagnes entre amis : un autre joueur devient MJ, ou la campagne part avec le dernier. */
async function leaveCampaigns(userId: string): Promise<void> {
  const campaigns = await db
    .collection<{ gmUserId: string; members?: { userId: string; joinedAt: string }[] }>("campaigns")
    .find({ playGroupId: { $exists: false }, $or: [{ gmUserId: userId }, { "members.userId": userId }] })
    .toArray();

  for (const campaign of campaigns) {
    const id = campaign._id.toString();
    const successor = pickSuccessor(campaign.members ?? [], userId);
    if (!successor) {
      await deleteCampaign(id, userId);
      continue;
    }
    if (campaign.gmUserId === userId) {
      await db.collection("campaigns").updateOne({ _id: campaign._id }, { $set: { gmUserId: successor } });
    }
    await removeCampaignMember(id, userId, userId);
  }

  // Ses notes privées partent ; celles écrites « pour la table » restent dans le journal commun.
  const author = { $in: [userId, new ObjectId(userId)] };
  await db.collection("journal-notes").deleteMany({ authorId: author, visibility: { $ne: "table" } });
}

/**
 * Ses lieux. Un lieu privé sans autre propriétaire est supprimé avec ses
 * évènements : c'est souvent une adresse personnelle. Un lieu public reste, il
 * attend simplement un nouveau gérant.
 */
async function leaveLairs(userId: string): Promise<void> {
  const lairs = await db.collection<{ isPrivate?: boolean; owners?: string[] }>("lairs").find({ owners: userId }).toArray();

  for (const lair of lairs) {
    const id = lair._id.toString();
    if (lair.isPrivate && (lair.owners ?? []).every((owner) => owner === userId)) {
      await deleteEventsByLairId(id);
      await db.collection("user").updateMany({ lairs: id }, { $pull: { lairs: id } } as Document);
      await deleteFolder(`lairs/${id}/`);
      await deleteLair(id);
    } else {
      await removeOwnerFromLair(id, userId);
    }
  }
}

async function deleteOwnedContent(userId: string, me: Document): Promise<void> {
  const idsOf = async (collection: string, filter: Document) =>
    (await db.collection(collection).find(filter, { projection: { _id: 1 } }).toArray()).map((doc) => doc._id as ObjectId);

  // Un deck importé pour la méta appartient au tournoi dont il vient, pas à
  // la personne qui a lancé l'import.
  for (const id of await idsOf("decks", { playerId: userId, "meta.imported": { $ne: true } })) {
    await deleteFolder(`decks/${id.toString()}/`);
    await deleteDeck(id.toString(), userId);
  }
  await db.collection("decks").updateMany({ favoritedBy: userId }, { $pull: { favoritedBy: userId } } as Document);

  const characters = await db.collection("characters").find({ ownerId: me }).toArray();
  for (const character of characters) {
    if (character.deleted) await db.collection("characters").deleteOne({ _id: character._id });
    else await deleteCharacter(character._id.toString(), userId);
  }
  await db.collection("character-versions").deleteMany({ characterId: { $in: characters.map((character) => character._id) } });

  // Un modèle publié sert à d'autres fiches : il reste, sans nom.
  await db
    .collection("sheet-templates")
    .updateMany({ ownerId: me, visibility: { $nin: ["public", "link"] } }, { $set: { deleted: true, visibility: "private" } });

  for (const id of await idsOf("library-resources", { authorId: me })) await deleteResource(id.toString(), userId);
  for (const id of await idsOf("library-collections", { ownerId: me })) await deleteCollection(id.toString(), userId);
  for (const id of await idsOf("cubes", { ownerId: me })) await deleteCube(id.toString());

  // Les listes d'un groupe portent son identifiant, pas celui d'un compte.
  const personal = { ownerId: me, ownerType: "user" };
  const wishlists = await idsOf("wishlists", personal);
  await db.collection("wishlist-items").deleteMany({ wishlistId: { $in: wishlists } });
  await db.collection("wishlists").deleteMany({ _id: { $in: wishlists } });
  const sellLists = await idsOf("sellLists", personal);
  await db.collection("sellListItems").deleteMany({ sellListId: { $in: sellLists } });
  await db.collection("sellLists").deleteMany({ _id: { $in: sellLists } });

  // Ce qu'il a prêté part avec sa collection ; ce qu'on lui a prêté reste noté chez le prêteur.
  await db.collection("collection-loans").deleteMany({ ownerId: me, ownerType: "user" });
  // Le nom de l'emprunteur est aussi recopié sur l'exemplaire prêté.
  const borrowed = await db
    .collection("collection-loans")
    .find({ borrowerUserId: me, returnedAt: null }, { projection: { entryId: 1 } })
    .toArray();
  for (const collection of ["collection-cards", "collection-products"]) {
    await db
      .collection(collection)
      .updateMany(
        { _id: { $in: borrowed.map((loan) => loan.entryId as ObjectId) }, borrowedBy: { $exists: true } },
        { $set: { borrowedBy: DELETED_ACCOUNT_NAME } },
      );
  }
  await db
    .collection("collection-loans")
    .updateMany({ borrowerUserId: me }, { $set: { borrowerName: DELETED_ACCOUNT_NAME }, $unset: { borrowerUserId: "" } });
}

/** Il quitte les évènements à venir ; les évènements passés gardent leur compte d'inscrits. */
async function leaveEvents(userId: string, me: Document): Promise<void> {
  const events = db.collection("events");
  const now = new Date().toISOString();

  await db.collection("event-tickets").deleteMany({ participantId: userId });
  await events.updateMany({ favoritedBy: userId }, { $pull: { favoritedBy: userId } } as Document);
  await events.updateMany({ "waitlist.userId": userId }, { $pull: { waitlist: { userId } } } as Document);
  await events.updateMany(
    { participants: userId, startDateTime: { $gte: now } },
    {
      $pull: { participants: userId },
      $unset: { [`participantRegistrations.${userId}`]: "", [`participantRegisteredAt.${userId}`]: "" },
      // Le panneau Discord affiche le nombre d'inscrits.
      $set: { boardsNeedsUpdate: true },
    } as Document,
  );
  await db
    .collection("event-guest-participants")
    .updateMany({ userId: me }, { $set: { username: DELETED_ACCOUNT_NAME }, $unset: { discriminator: "" } });

  for (const collection of ["gameTables", "limitedEvents"]) {
    await db
      .collection(collection)
      .updateMany({ "seats.userId": userId }, { $set: { "seats.$[seat].name": DELETED_ACCOUNT_NAME } }, { arrayFilters: [{ "seat.userId": userId }] });
  }
}

/** Un tournoi pas encore terminé qu'il était seul à organiser revient à un arbitre, s'il y en a un. */
async function handOverTournaments(userId: string): Promise<void> {
  const tournaments = await db
    .collection<{ createdBy?: string; organizerIds?: string[]; judgeIds?: string[] }>("tournaments")
    .find(
      { status: { $ne: "completed" }, $or: [{ createdBy: userId }, { organizerIds: userId }] },
      { projection: { createdBy: 1, organizerIds: 1, judgeIds: 1 } },
    )
    .toArray();
  for (const tournament of tournaments) {
    const successor = pickOrganizer(tournament, userId);
    if (successor) await db.collection("tournaments").updateOne({ _id: tournament._id }, { $addToSet: { organizerIds: successor } } as Document);
  }
}

/** Les tournois copient le nom de leurs joueurs : c'est là qu'il faut l'effacer. */
async function anonymiseTournaments(userId: string, me: Document, user: StoredUser): Promise<void> {
  const players = db.collection<{ tournamentId: ObjectId; displayName: string }>("tournament-players");
  const mine = await players.find({ userId: me } as Document, { projection: { tournamentId: 1, displayName: 1 } }).toArray();
  if (mine.length === 0) return;

  const playerIds = mine.map((player) => player._id);
  const tournaments = await db
    .collection("tournaments")
    .find({ _id: { $in: mine.map((player) => player.tournamentId) } }, { projection: { status: 1 } })
    .toArray();
  const statusOf = new Map(tournaments.map((tournament) => [tournament._id.toString(), tournament.status as string]));

  // Un tournoi pas encore joué le perd simplement de sa liste d'inscrits. Le
  // statut ne suffit pas : il se règle à la main, et un tournoi resté en
  // préparation peut déjà avoir des matchs, qui citent la fiche du joueur.
  const [inMatches, inPuzzles] = await Promise.all([
    db.collection("tournament-matches").distinct("players.playerId", { "players.playerId": { $in: playerIds.map(String) } }),
    db.collection("tournament-puzzle-results").distinct("playerId", { playerId: { $in: playerIds } }),
  ]);
  const played = new Set([...inMatches, ...inPuzzles].map(String));
  const removable = mine
    .filter((player) => statusOf.get(player.tournamentId.toString()) === "draft" && !played.has(player._id.toString()))
    .map((player) => player._id);
  await db.collection("tournament-puzzle-seats").deleteMany({ playerId: { $in: removable } });
  await db.collection("tournament-feat-awards").deleteMany({ playerId: { $in: removable } });
  await players.deleteMany({ _id: { $in: removable } });
  await db.collection("tournament-notes").deleteMany({ playerId: { $in: playerIds } });

  const names = new Set([user.displayName, user.username, ...mine.map((player) => player.displayName)].filter(Boolean));
  const activity = db.collection<{ params?: Record<string, string | number>; actorLabel?: string }>("tournament-activity");
  for await (const entry of activity.find({ tournamentId: { $in: mine.map((player) => player.tournamentId) } })) {
    const clean = (value: string | number) => (typeof value === "string" && names.has(value) ? DELETED_ACCOUNT_NAME : value);
    const params = Object.fromEntries(Object.entries(entry.params ?? {}).map(([key, value]) => [key, clean(value)]));
    const actorLabel = entry.actorLabel ? String(clean(entry.actorLabel)) : undefined;
    if (JSON.stringify(params) !== JSON.stringify(entry.params ?? {}) || actorLabel !== entry.actorLabel) {
      await activity.updateOne({ _id: entry._id }, { $set: { params, ...(actorLabel ? { actorLabel } : {}) } });
    }
  }

  await db
    .collection("tournament-rounds")
    .updateMany(
      { "standings.userId": userId },
      { $set: { "standings.$[line].displayName": DELETED_ACCOUNT_NAME }, $unset: { "standings.$[line].discriminator": "" } },
      { arrayFilters: [{ "line.userId": userId }] },
    );

  for (const player of mine) {
    await players.updateOne(
      { _id: player._id },
      {
        // La clé ouvre le portail du joueur sans compte : elle change aussi.
        // Il quitte un tournoi en cours, qui l'apparierait sinon à chaque ronde ; ses résultats restent.
        $set: {
          displayName: DELETED_ACCOUNT_NAME,
          syncKey: `tpsk_${randomBytes(24).toString("hex")}`,
          ...(statusOf.get(player.tournamentId.toString()) === "completed" ? {} : { status: "dropped" }),
        },
        $unset: { discriminator: "", formAnswers: "" },
      } as Document,
    );
  }
}

/**
 * Ses fichiers, par leur dossier et jamais par une adresse lue dans un
 * document : une adresse se recopie, et suivre celle d'un portrait pourrait
 * effacer l'image d'un autre. Une panne du stockage arrête la suppression, qui
 * se relance : des photos oubliées en ligne ne se retrouveraient plus.
 */
async function deleteOwnFiles(userId: string): Promise<void> {
  await deleteFolder(`users/${userId}/`);
  await deleteFolder(blobFolderFor(userId));
  await deleteFolder(importFolderFor(userId));
  // Une fiche copiée, ou illustrée par son MJ, garde les images déposées par un autre.
  const characters = `characters/${userId}/`;
  await deleteFolder(characters, await imagesOnOtherSheets(characters));
}

/** Les adresses de ce dossier encore citées par une fiche ou une version de fiche. */
async function imagesOnOtherSheets(folder: string): Promise<Set<string>> {
  const used = new Set<string>();
  const cited = { $regex: folder };
  for (const name of ["characters", "character-versions"]) {
    const rows = db.collection(name).aggregate<{ url: string }>([
      {
        $project: {
          urls: {
            $concatArrays: [
              ["$portrait"],
              { $map: { input: { $objectToArray: { $ifNull: ["$values", {}] } }, in: "$$this.v" } },
            ],
          },
        },
      },
      { $unwind: "$urls" },
      { $match: { urls: cited } },
      { $group: { _id: "$urls" } },
      { $project: { _id: 0, url: "$_id" } },
    ]);
    for await (const { url } of rows) used.add(url);
  }
  return used;
}

async function deleteFolder(prefix: string, keep: ReadonlySet<string> = new Set()): Promise<void> {
  // Hors de Vercel (poste local, tests), il n'y a pas de stockage à vider.
  if (!process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN) return;
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    const urls = page.blobs.map((blob) => blob.url).filter((url) => !keep.has(url));
    if (urls.length > 0) await del(urls);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
}

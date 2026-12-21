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
import { DELETED_ACCOUNT_NAME, DELETED_COLLECTIONS, deletedAccountEmail, pickSuccessor } from "./deletion-plan";

/**
 * Suppression d'un compte par son propriétaire. Définitive et immédiate.
 *
 * Ce qui part et ce qui reste est dit dans `deletion-plan.ts`. L'ordre compte :
 * les contenus d'abord, le document du compte et ses sessions en dernier. Une
 * panne au milieu laisse la personne connectée, libre de recommencer, et chaque
 * étape supporte d'être rejouée.
 */
export type DeleteAccountResult = { ok: true } | { ok: false; code: "NOT_FOUND" | "ADMIN" };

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
  await anonymiseTournaments(userId, me, user);

  await db.collection("user").updateMany({ friends: me }, { $pull: { friends: me } } as Document);

  for (const [collection, fields] of Object.entries(DELETED_COLLECTIONS)) {
    // Les sessions partent en dernier, avec le compte.
    if (collection === "session") continue;
    await db.collection(collection).deleteMany({ $or: fields.map((field) => ({ [field]: me })) });
  }

  if (user.email) await db.collection("verification").deleteMany({ identifier: { $regex: escapeForRegex(user.email) } });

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
  await db.collection("session").deleteMany({ userId: me });

  await deleteFiles(userId);
  return { ok: true };
}

function escapeForRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
      await deletePlayGroup(group.id);
      await Promise.all([
        deleteWishlistsForPlayGroup(group.id),
        deleteSellListsForPlayGroup(group.id),
        deletePlayGroupSessions(group.id),
      ]);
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
  for (const id of await idsOf("decks", { playerId: userId, "meta.imported": { $ne: true } })) await deleteDeck(id.toString(), userId);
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

/** Les tournois copient le nom de leurs joueurs : c'est là qu'il faut l'effacer. */
async function anonymiseTournaments(userId: string, me: Document, user: StoredUser): Promise<void> {
  const players = db.collection<{ tournamentId: ObjectId; displayName: string }>("tournament-players");
  const mine = await players.find({ userId: me } as Document, { projection: { tournamentId: 1, displayName: 1 } }).toArray();
  if (mine.length === 0) return;

  const playerIds = mine.map((player) => player._id);
  // Un tournoi pas encore commencé le perd simplement de sa liste d'inscrits.
  const upcoming = await db
    .collection("tournaments")
    .find({ _id: { $in: mine.map((player) => player.tournamentId) }, status: "draft" }, { projection: { _id: 1 } })
    .toArray();
  await players.deleteMany({ _id: { $in: playerIds }, tournamentId: { $in: upcoming.map((tournament) => tournament._id) } });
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
        $set: { displayName: DELETED_ACCOUNT_NAME, syncKey: `tpsk_${randomBytes(24).toString("hex")}` },
        $unset: { discriminator: "", formAnswers: "" },
      } as Document,
    );
  }
}

/**
 * Ses fichiers, par leur dossier et jamais par une adresse lue dans un
 * document : une adresse se recopie, et suivre celle d'un portrait pourrait
 * effacer l'image d'un autre. Au mieux : une image orpheline ne fait pas échouer
 * la suppression du compte, déjà faite à ce stade.
 */
async function deleteFiles(userId: string): Promise<void> {
  try {
    for (const prefix of [`users/${userId}/`, `characters/${userId}/`, blobFolderFor(userId)]) {
      let cursor: string | undefined;
      do {
        const page = await list({ prefix, cursor, limit: 1000 });
        const urls = page.blobs.map((blob) => blob.url);
        // Un prétiré copié par quelqu'un d'autre garde son portrait.
        const copied = new Set(await db.collection("characters").distinct("portrait", { portrait: { $in: urls } }));
        const orphans = urls.filter((url) => !copied.has(url));
        if (orphans.length > 0) await del(orphans);
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
    }
  } catch (error) {
    console.error("Fichiers d'un compte supprimé non effacés :", error);
  }
}

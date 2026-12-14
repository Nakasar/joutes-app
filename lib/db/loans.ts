import 'server-only';

import { ObjectId, type Document, type WithId } from "mongodb";
import db from "@/lib/mongodb";
import { getUsersByIds } from "@/lib/db/users";
import { getPlayGroupsForUser, getPlayGroupById } from "@/lib/db/play-groups";
import { areConnected, hidesCollection, isGroupMember } from "@/lib/db/social-circle";
import { notifyUser } from "@/lib/services/notifications";
import { canRemind, dueDateRefusal, entryDetail, lendRefusal, loanToday, reminderDueDate, type LoanableEntry } from "@/lib/loans/rules";
import type { Loan, LoanItemType, LoanOwnerType, LoanRequest, LoansOverview } from "@/lib/types/Loan";
import type { User } from "@/lib/types/User";

const LOANS = "collection-loans";
const REQUESTS = "loan-requests";
const SELL_LIST_ITEMS = "sellListItems";

export type LoanOwner = { type: LoanOwnerType; id: string };

/** Refus motivé : la route le rend tel quel, avec son statut. */
export class LoanError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
    this.name = "LoanError";
  }
}

export const LOANS_LINK = "/collection/loans";

function entriesCollection(itemType: LoanItemType) {
  return db.collection(itemType === "card" ? "collection-cards" : "collection-products");
}

function ownerField(owner: LoanOwner): "userId" | "playGroupId" {
  return owner.type === "user" ? "userId" : "playGroupId";
}

function ownerFilter(owner: LoanOwner): Record<string, unknown> {
  return { ownerType: owner.type, ownerId: new ObjectId(owner.id) };
}

function userLabel(user: Pick<User, "username" | "displayName"> | undefined): string {
  return user?.displayName || user?.username || "Un joueur";
}

function toLoan(doc: WithId<Document>): Loan {
  return {
    id: doc._id.toString(),
    ownerType: doc.ownerType,
    ownerId: doc.ownerId.toString(),
    ...(doc.ownerName ? { ownerName: doc.ownerName } : {}),
    itemType: doc.itemType,
    entryId: doc.entryId.toString(),
    itemId: doc.itemId,
    gameId: doc.gameId.toString(),
    ...(doc.gameSlug ? { gameSlug: doc.gameSlug } : {}),
    name: doc.name,
    ...(doc.image ? { image: doc.image } : {}),
    ...(doc.detail ? { detail: doc.detail } : {}),
    ...(doc.borrowerUserId ? { borrowerUserId: doc.borrowerUserId.toString() } : {}),
    borrowerName: doc.borrowerName,
    lentAt: doc.lentAt,
    ...(doc.dueAt ? { dueAt: doc.dueAt } : {}),
    ...(doc.returnedAt ? { returnedAt: (doc.returnedAt as Date).toISOString() } : {}),
    ...(doc.note ? { note: doc.note } : {}),
    remind: doc.remind === true,
    createdAt: (doc.createdAt as Date).toISOString(),
  };
}

function toRequest(doc: WithId<Document>): LoanRequest {
  return {
    id: doc._id.toString(),
    requesterId: doc.requesterId.toString(),
    ...(doc.requesterName ? { requesterName: doc.requesterName } : {}),
    ownerId: doc.ownerId.toString(),
    ...(doc.ownerName ? { ownerName: doc.ownerName } : {}),
    itemType: doc.itemType,
    itemId: doc.itemId,
    gameId: doc.gameId.toString(),
    ...(doc.gameSlug ? { gameSlug: doc.gameSlug } : {}),
    name: doc.name,
    ...(doc.image ? { image: doc.image } : {}),
    ...(doc.wantedUntil ? { wantedUntil: doc.wantedUntil } : {}),
    ...(doc.message ? { message: doc.message } : {}),
    status: doc.status,
    ...(doc.loanId ? { loanId: doc.loanId.toString() } : {}),
    createdAt: (doc.createdAt as Date).toISOString(),
    ...(doc.resolvedAt ? { resolvedAt: (doc.resolvedAt as Date).toISOString() } : {}),
  };
}

async function gameSlugOf(gameId: ObjectId): Promise<string | undefined> {
  const game = await db.collection("games").findOne({ _id: gameId }, { projection: { slug: 1 } });
  return (game?.slug as string | undefined) ?? undefined;
}

async function ownerName(owner: LoanOwner): Promise<string> {
  if (owner.type === "playGroup") return (await getPlayGroupById(owner.id))?.name ?? "Un groupe";
  const [user] = await getUsersByIds([owner.id]);
  return userLabel(user);
}

/** L'exemplaire est-il en vente ? Un exemplaire en vente ne se prête pas, et inversement. */
export async function isEntryForSale(entryId: ObjectId): Promise<boolean> {
  return Boolean(
    await db.collection(SELL_LIST_ITEMS).findOne({ collectionEntryId: entryId }, { projection: { _id: 1 } })
  );
}

export type LendInput = {
  owner: LoanOwner;
  itemType: LoanItemType;
  entryId: string;
  /** Qui prête : le propriétaire, ou le membre du groupe qui prête l'exemplaire du groupe. */
  lentByUserId: string;
  /** Jeu de l'objet, quand l'appelant le connaît : un exemplaire de carte ne le porte pas. */
  gameId?: string;
  borrowerUserId?: string;
  /** Obligatoire sans `borrowerUserId` ; ignoré avec (le nom vient du compte). */
  borrowerName?: string;
  lentAt?: string;
  dueAt?: string;
  note?: string;
  remind?: boolean;
  requestId?: ObjectId;
};

/**
 * Prête un exemplaire.
 *
 * L'exemplaire porte ensuite `borrowedBy` (le nom affiché), écrit seulement s'il
 * était libre : deux prêts lancés en même temps sur le même exemplaire n'en
 * laissent passer qu'un.
 */
export async function lendEntry(input: LendInput): Promise<Loan> {
  if (!ObjectId.isValid(input.entryId)) throw new LoanError("Exemplaire introuvable.", 404);
  const entryId = new ObjectId(input.entryId);
  const entries = entriesCollection(input.itemType);
  const entry = await entries.findOne({ _id: entryId, [ownerField(input.owner)]: new ObjectId(input.owner.id) });
  if (!entry) throw new LoanError("Exemplaire introuvable.", 404);

  const refusal = lendRefusal(input.itemType, entry as LoanableEntry);
  if (refusal) throw new LoanError(refusal, 409);
  if (await isEntryForSale(entryId)) {
    throw new LoanError("Cet exemplaire est en vente : retirez l'annonce avant de le prêter.", 409);
  }

  const lentAt = input.lentAt ?? loanToday();
  if (lentAt > loanToday()) throw new LoanError("La date du prêt ne peut pas être dans le futur.");
  const dueRefusal = dueDateRefusal(lentAt, input.dueAt);
  if (dueRefusal) throw new LoanError(dueRefusal);

  let borrowerName = input.borrowerName?.trim();
  let borrowerUserId: ObjectId | undefined;
  if (input.borrowerUserId) {
    // Un exemplaire de groupe se prête à un membre du groupe, soi compris.
    const groupLoan = input.owner.type === "playGroup";
    if (!ObjectId.isValid(input.borrowerUserId) || (!groupLoan && input.borrowerUserId === input.lentByUserId)) {
      throw new LoanError("Emprunteur invalide.");
    }
    const [borrower] = await getUsersByIds([input.borrowerUserId]);
    if (!borrower) throw new LoanError("Emprunteur introuvable.", 404);
    const allowed = input.requestId
      ? true
      : groupLoan
        ? await isGroupMember(input.owner.id, input.borrowerUserId)
        : await areConnected(input.lentByUserId, input.borrowerUserId);
    if (!allowed) {
      throw new LoanError(
        groupLoan
          ? "Un exemplaire du groupe se prête à un membre du groupe."
          : "On ne prête qu'à un ami ou à un membre d'un de ses groupes.",
        403
      );
    }
    borrowerName = userLabel(borrower);
    borrowerUserId = new ObjectId(input.borrowerUserId);
  }
  if (!borrowerName) throw new LoanError("À qui prêtez-vous cet exemplaire ?");
  borrowerName = borrowerName.slice(0, 100);

  // Le jeu se résout avant de réserver l'exemplaire : sans lui, le prêt n'aurait
  // ni lien ni filtre valables, et rien n'est à défaire.
  const gameId = await gameIdOf(entry, input.gameId);
  if (!gameId) throw new LoanError("Le jeu de cet exemplaire est introuvable.", 422);

  const claimed = await entries.updateOne(
    { _id: entryId, borrowedBy: { $exists: false } },
    { $set: { borrowedBy: borrowerName } }
  );
  if (claimed.modifiedCount === 0) throw new LoanError("Cet exemplaire est déjà prêté.", 409);

  const now = new Date();
  const document = {
    ownerType: input.owner.type,
    ownerId: new ObjectId(input.owner.id),
    ownerName: await ownerName(input.owner),
    lentByUserId: new ObjectId(input.lentByUserId),
    itemType: input.itemType,
    entryId,
    itemId: (input.itemType === "card" ? entry.cardId : entry.productId) as string,
    gameId,
    gameSlug: await gameSlugOf(gameId),
    name: entry.name as string,
    ...(entry.image ? { image: entry.image as string } : {}),
    ...(entryDetail(input.itemType, entry as LoanableEntry) ? { detail: entryDetail(input.itemType, entry as LoanableEntry) } : {}),
    ...(borrowerUserId ? { borrowerUserId } : {}),
    borrowerName,
    lentAt,
    ...(input.dueAt ? { dueAt: input.dueAt } : {}),
    ...(input.note?.trim() ? { note: input.note.trim().slice(0, 300) } : {}),
    remind: input.remind === true && Boolean(input.dueAt),
    ...(input.requestId ? { requestId: input.requestId } : {}),
    returnedAt: null,
    createdAt: now,
  };

  let insertedId: ObjectId;
  try {
    insertedId = (await db.collection(LOANS).insertOne(document)).insertedId;
  } catch (error) {
    // Le prêt n'est pas écrit : l'exemplaire redevient libre.
    await entries.updateOne({ _id: entryId, borrowedBy: borrowerName }, { $unset: { borrowedBy: "" } });
    throw error;
  }

  if (borrowerUserId) {
    const due = input.dueAt ? `, retour prévu le ${frenchDate(input.dueAt)}` : "";
    await notifyUser(
      borrowerUserId.toString(),
      "Un prêt pour vous",
      `${document.ownerName} vous a prêté ${document.name}${due}.`,
      { link: LOANS_LINK }
    ).catch((error) => console.error("Notification de prêt en échec", error));
  }

  return toLoan({ _id: insertedId, ...document });
}

/**
 * Le jeu d'un exemplaire : écrit sur un produit, donné par l'appelant ou relu du
 * catalogue pour une carte (`collection-cards` ne le porte pas). La relecture
 * prend la première carte de cet identifiant, ce qui suffit à l'affichage.
 */
async function gameIdOf(entry: Document, given: string | undefined): Promise<ObjectId | undefined> {
  if (entry.gameId instanceof ObjectId) return entry.gameId;
  if (given && ObjectId.isValid(given)) return new ObjectId(given);
  const cardId = entry.cardId as string | undefined;
  if (!cardId) return undefined;
  const card = await db.collection("cards").findOne({ id: cardId }, { projection: { gameId: 1 } });
  const gameId = card?.gameId;
  if (gameId instanceof ObjectId) return gameId;
  return typeof gameId === "string" && ObjectId.isValid(gameId) ? new ObjectId(gameId) : undefined;
}

function frenchDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Rend un exemplaire : clôt son prêt en cours (s'il en a un) et libère
 * l'exemplaire. Sert aussi aux prêts d'avant ce module, qui n'ont qu'un
 * `borrowedBy`.
 */
export async function returnEntry(owner: LoanOwner, itemType: LoanItemType, entryId: string): Promise<boolean> {
  if (!ObjectId.isValid(entryId)) return false;
  const _id = new ObjectId(entryId);
  const freed = await entriesCollection(itemType).updateOne(
    { _id, [ownerField(owner)]: new ObjectId(owner.id) },
    { $unset: { borrowedBy: "" } }
  );
  if (freed.matchedCount === 0) return false;
  await db
    .collection(LOANS)
    .updateMany({ ...ownerFilter(owner), entryId: _id, returnedAt: null }, { $set: { returnedAt: new Date() } });
  return true;
}

/**
 * Le propriétaire d'un prêt, si ce joueur a la main dessus : le sien, ou celui
 * d'un groupe dont il est membre. Accepte aussi l'identifiant d'un prêt d'avant
 * ce module (`legacy:<type>:<exemplaire>`), rendu par `getLoansOverview`.
 */
export async function resolveLoanForUser(
  userId: string,
  loanId: string
): Promise<{ owner: LoanOwner; itemType: LoanItemType; entryId: string; loanId?: string } | null> {
  const legacy = /^legacy:(card|product):([0-9a-f]{24})$/.exec(loanId);
  let owner: LoanOwner;
  let itemType: LoanItemType;
  let entryId: string;
  let resolvedLoanId: string | undefined;
  if (legacy) {
    itemType = legacy[1] as LoanItemType;
    entryId = legacy[2];
    const entry = await entriesCollection(itemType).findOne(
      { _id: new ObjectId(entryId) },
      { projection: { userId: 1, playGroupId: 1 } }
    );
    if (!entry) return null;
    owner = entry.playGroupId
      ? { type: "playGroup", id: entry.playGroupId.toString() }
      : { type: "user", id: entry.userId.toString() };
  } else {
    if (!ObjectId.isValid(loanId)) return null;
    const loan = await db.collection(LOANS).findOne({ _id: new ObjectId(loanId) });
    if (!loan) return null;
    owner = { type: loan.ownerType, id: loan.ownerId.toString() };
    itemType = loan.itemType;
    entryId = loan.entryId.toString();
    resolvedLoanId = loanId;
  }
  if (owner.type === "user" && owner.id !== userId) return null;
  if (owner.type === "playGroup") {
    const group = await getPlayGroupById(owner.id);
    if (!group?.members.some((member) => member.userId === userId)) return null;
  }
  return { owner, itemType, entryId, ...(resolvedLoanId ? { loanId: resolvedLoanId } : {}) };
}

/**
 * Rend un ancien « prêté à » (identifiant `legacy:…`) : seulement s'il n'a pas
 * été remplacé entre-temps par un prêt suivi, qu'il ne faut pas clore.
 */
export async function returnLegacyEntry(owner: LoanOwner, itemType: LoanItemType, entryId: string): Promise<boolean> {
  if (!ObjectId.isValid(entryId)) return false;
  const tracked = await db
    .collection(LOANS)
    .findOne({ ...ownerFilter(owner), entryId: new ObjectId(entryId), returnedAt: null }, { projection: { _id: 1 } });
  if (tracked) return false;
  return returnEntry(owner, itemType, entryId);
}

/** Rend un prêt désigné par son identifiant. */
export async function returnLoan(owner: LoanOwner, loanId: string): Promise<boolean> {
  if (!ObjectId.isValid(loanId)) return false;
  const loan = await db.collection(LOANS).findOne({ _id: new ObjectId(loanId), ...ownerFilter(owner), returnedAt: null });
  if (!loan) return false;
  return returnEntry(owner, loan.itemType, loan.entryId.toString());
}

/**
 * Pose ou retire le « prêté à » en texte libre d'un exemplaire — le chemin des
 * anciens écrans et de l'API d'avant les prêts. Un texte crée un prêt à ce nom,
 * `null` rend l'exemplaire.
 */
export async function setEntryBorrowedText(
  owner: LoanOwner,
  itemType: LoanItemType,
  entryId: string,
  borrowedBy: string | null,
  byUserId: string,
  /** Filtre de plus sur l'exemplaire, comme la carte de l'URL (`{ cardId }`). */
  match: Record<string, unknown> = {}
): Promise<boolean> {
  if (!ObjectId.isValid(entryId)) return false;
  const _id = new ObjectId(entryId);
  const entry = await entriesCollection(itemType).findOne(
    { ...match, _id, [ownerField(owner)]: new ObjectId(owner.id) },
    { projection: { borrowedBy: 1 } }
  );
  if (!entry) return false;
  if (borrowedBy === null) return returnEntry(owner, itemType, entryId);
  if (entry.borrowedBy === borrowedBy) return true;
  if (entry.borrowedBy) {
    // Changer de nom en cours de prêt : le prêt garde ses dates et ne change que
    // d'emprunteur, désormais hors Joutes. Rien n'est rendu, donc rien ne se
    // perd si l'exemplaire ne pouvait plus être prêté (en vente, PDF…).
    const name = borrowedBy.trim().slice(0, 100);
    await entriesCollection(itemType).updateOne({ _id }, { $set: { borrowedBy: name } });
    await db
      .collection(LOANS)
      .updateMany(
        { ...ownerFilter(owner), entryId: _id, returnedAt: null },
        { $set: { borrowerName: name }, $unset: { borrowerUserId: "" } }
      );
    return true;
  }
  await lendEntry({ owner, itemType, entryId, lentByUserId: byUserId, borrowerName: borrowedBy });
  return true;
}

export type LoanPatch = { dueAt?: string | null; note?: string | null; remind?: boolean };

export async function updateLoan(owner: LoanOwner, loanId: string, patch: LoanPatch): Promise<Loan | null> {
  if (!ObjectId.isValid(loanId)) return null;
  const _id = new ObjectId(loanId);
  const loan = await db.collection(LOANS).findOne({ _id, ...ownerFilter(owner), returnedAt: null });
  if (!loan) return null;
  const set: Record<string, unknown> = {};
  const unset: Record<string, ""> = {};
  if (patch.dueAt !== undefined) {
    if (patch.dueAt === null) {
      unset.dueAt = "";
      set.remind = false;
    } else {
      const refusal = dueDateRefusal(loan.lentAt, patch.dueAt);
      if (refusal) throw new LoanError(refusal);
      set.dueAt = patch.dueAt;
      unset.reminderSentFor = "";
    }
  }
  if (patch.note !== undefined) {
    if (patch.note === null || !patch.note.trim()) unset.note = "";
    else set.note = patch.note.trim().slice(0, 300);
  }
  if (patch.remind !== undefined) {
    const hasDue = patch.dueAt !== undefined ? Boolean(patch.dueAt) : Boolean(loan.dueAt);
    set.remind = patch.remind && hasDue;
  }
  const updated = await db.collection(LOANS).findOneAndUpdate(
    { _id },
    {
      ...(Object.keys(set).length ? { $set: set } : {}),
      ...(Object.keys(unset).length ? { $unset: unset } : {}),
    },
    { returnDocument: "after" }
  );
  return updated ? toLoan(updated) : null;
}

/** Relance l'emprunteur (inscrit sur Joutes) d'un prêt en cours, une fois par jour au plus. */
export async function remindBorrower(owner: LoanOwner, loanId: string): Promise<void> {
  if (!ObjectId.isValid(loanId)) throw new LoanError("Prêt introuvable.", 404);
  const _id = new ObjectId(loanId);
  const loan = await db.collection(LOANS).findOne({ _id, ...ownerFilter(owner), returnedAt: null });
  if (!loan) throw new LoanError("Prêt introuvable.", 404);
  if (!loan.borrowerUserId) throw new LoanError("Cet emprunteur n'a pas de compte Joutes : relancez-le vous-même.");
  if (!canRemind(loan.lastRemindedAt as Date | undefined)) {
    throw new LoanError("Vous l'avez déjà relancé aujourd'hui.", 429);
  }
  const due = loan.dueAt ? ` (retour prévu le ${frenchDate(loan.dueAt)})` : "";
  await notifyUser(
    loan.borrowerUserId.toString(),
    "Un prêt à rendre",
    `${loan.ownerName ?? "Son propriétaire"} aimerait récupérer ${loan.name}${due}.`,
    { link: LOANS_LINK }
  );
  // Noté seulement une fois la relance partie : un échec laisse réessayer.
  await db.collection(LOANS).updateOne({ _id }, { $set: { lastRemindedAt: new Date() } });
}

/** Le prêt en cours de chaque exemplaire donné, pour les badges des écrans de collection. */
export async function getActiveLoansForEntries(entryIds: ObjectId[]): Promise<Map<string, Loan>> {
  if (entryIds.length === 0) return new Map();
  const docs = await db.collection(LOANS).find({ entryId: { $in: entryIds }, returnedAt: null }).toArray();
  return new Map(docs.map((doc) => [doc.entryId.toString(), toLoan(doc)]));
}

/**
 * Les exemplaires prêtés avant ce module : un `borrowedBy` sans prêt en cours.
 * Ils s'affichent avec les autres, sans date, et se rendent de la même façon.
 */
async function legacyLoans(owners: LoanOwner[], activeEntryIds: Set<string>): Promise<Loan[]> {
  const byField = (type: LoanOwnerType) =>
    owners.filter((owner) => owner.type === type).map((owner) => new ObjectId(owner.id));
  const userIds = byField("user");
  const groupIds = byField("playGroup");
  const or = [
    ...(userIds.length ? [{ userId: { $in: userIds } }] : []),
    ...(groupIds.length ? [{ playGroupId: { $in: groupIds } }] : []),
  ];
  if (or.length === 0) return [];

  const names = new Map<string, string>();
  const loans: Loan[] = [];
  for (const itemType of ["card", "product"] as const) {
    const docs = await entriesCollection(itemType)
      .find({ borrowedBy: { $exists: true, $ne: "" }, $or: or })
      .limit(200)
      .toArray();
    const games = await legacyGames(itemType, docs);
    for (const doc of docs) {
      if (activeEntryIds.has(doc._id.toString())) continue;
      const owner: LoanOwner = doc.playGroupId
        ? { type: "playGroup", id: doc.playGroupId.toString() }
        : { type: "user", id: doc.userId.toString() };
      if (!names.has(owner.id)) names.set(owner.id, await ownerName(owner));
      loans.push({
        id: `legacy:${itemType}:${doc._id.toString()}`,
        ownerType: owner.type,
        ownerId: owner.id,
        ownerName: names.get(owner.id),
        itemType,
        entryId: doc._id.toString(),
        itemId: (itemType === "card" ? doc.cardId : doc.productId) as string,
        gameId: games.get(doc._id.toString())?.id ?? "",
        ...(games.get(doc._id.toString())?.slug ? { gameSlug: games.get(doc._id.toString())!.slug } : {}),
        name: doc.name as string,
        ...(doc.image ? { image: doc.image as string } : {}),
        ...(entryDetail(itemType, doc as LoanableEntry) ? { detail: entryDetail(itemType, doc as LoanableEntry) } : {}),
        borrowerName: doc.borrowedBy as string,
        lentAt: "",
        remind: false,
        legacy: true,
        createdAt: (doc.createdAt instanceof Date ? doc.createdAt : new Date(0)).toISOString(),
      });
    }
  }
  return loans;
}

/**
 * Le jeu (id et slug) de chaque ancien exemplaire prêté : écrit sur un produit,
 * relu du catalogue pour une carte (`collection-cards` ne le porte pas), en une
 * requête par collection.
 */
async function legacyGames(itemType: LoanItemType, docs: Document[]): Promise<Map<string, { id: string; slug?: string }>> {
  const gameByEntry = new Map<string, ObjectId>();
  if (itemType === "product") {
    for (const doc of docs) if (doc.gameId instanceof ObjectId) gameByEntry.set(doc._id.toString(), doc.gameId);
  } else {
    const cardIds = [...new Set(docs.map((doc) => doc.cardId as string).filter(Boolean))];
    const cards = cardIds.length
      ? await db.collection("cards").find({ id: { $in: cardIds } }, { projection: { id: 1, gameId: 1 } }).toArray()
      : [];
    const gameByCard = new Map<string, ObjectId>();
    for (const card of cards) {
      const raw = card.gameId;
      const gameId = raw instanceof ObjectId ? raw : typeof raw === "string" && ObjectId.isValid(raw) ? new ObjectId(raw) : null;
      if (gameId && !gameByCard.has(card.id as string)) gameByCard.set(card.id as string, gameId);
    }
    for (const doc of docs) {
      const gameId = gameByCard.get(doc.cardId as string);
      if (gameId) gameByEntry.set(doc._id.toString(), gameId);
    }
  }
  const gameIds = [...new Set([...gameByEntry.values()].map((id) => id.toString()))].map((id) => new ObjectId(id));
  const games = gameIds.length
    ? await db.collection("games").find({ _id: { $in: gameIds } }, { projection: { slug: 1 } }).toArray()
    : [];
  const slugById = new Map(games.map((game) => [game._id.toString(), game.slug as string | undefined]));
  return new Map(
    [...gameByEntry.entries()].map(([entryId, gameId]) => [
      entryId,
      { id: gameId.toString(), slug: slugById.get(gameId.toString()) },
    ])
  );
}

/** Tout ce qui concerne les prêts d'un joueur : les siens et ceux de ses groupes. */
export async function getLoansOverview(userId: string): Promise<LoansOverview> {
  const me = new ObjectId(userId);
  const groups = await getPlayGroupsForUser(userId);
  const owners: LoanOwner[] = [{ type: "user", id: userId }, ...groups.map((g) => ({ type: "playGroup" as const, id: g.id }))];
  const ownedBy = {
    $or: owners.map((owner) => ({ ownerType: owner.type, ownerId: new ObjectId(owner.id) })),
  };

  const [lentDocs, borrowedDocs, historyDocs, incomingDocs, outgoingDocs] = await Promise.all([
    db.collection(LOANS).find({ ...ownedBy, returnedAt: null }).sort({ dueAt: 1, lentAt: 1 }).toArray(),
    db.collection(LOANS).find({ borrowerUserId: me, returnedAt: null }).sort({ dueAt: 1 }).toArray(),
    db
      .collection(LOANS)
      .find({ $or: [...ownedBy.$or, { borrowerUserId: me }], returnedAt: { $ne: null } })
      .sort({ returnedAt: -1 })
      .limit(50)
      .toArray(),
    db.collection(REQUESTS).find({ ownerId: me, status: "pending" }).sort({ createdAt: -1 }).toArray(),
    db.collection(REQUESTS).find({ requesterId: me, status: "pending" }).sort({ createdAt: -1 }).toArray(),
  ]);

  // Un exemplaire retiré de la collection (vendu, échangé, supprimé) clôt son
  // prêt : il ne reviendra pas dans une collection qui ne l'a plus.
  const orphaned = await orphanedLoanIds([...lentDocs, ...borrowedDocs]);
  if (orphaned.size > 0) {
    await db
      .collection(LOANS)
      .updateMany({ _id: { $in: [...orphaned].map((id) => new ObjectId(id)) } }, { $set: { returnedAt: new Date() } });
  }
  const alive = (doc: WithId<Document>) => !orphaned.has(doc._id.toString());

  const lent = lentDocs.filter(alive).map(toLoan);
  const legacy = await legacyLoans(owners, new Set(lent.map((loan) => loan.entryId)));

  return {
    lent: [...lent, ...legacy],
    borrowed: borrowedDocs.filter(alive).map(toLoan),
    incoming: incomingDocs.map(toRequest),
    outgoing: outgoingDocs.map(toRequest),
    history: historyDocs.map(toLoan),
  };
}

/** Les prêts en cours dont l'exemplaire n'existe plus. */
async function orphanedLoanIds(docs: WithId<Document>[]): Promise<Set<string>> {
  const orphaned = new Set<string>();
  for (const itemType of ["card", "product"] as const) {
    const ofType = docs.filter((doc) => doc.itemType === itemType);
    if (ofType.length === 0) continue;
    const existing = new Set(
      (await entriesCollection(itemType)
        .find({ _id: { $in: ofType.map((doc) => doc.entryId as ObjectId) } }, { projection: { _id: 1 } })
        .toArray()).map((doc) => doc._id.toString())
    );
    for (const doc of ofType) if (!existing.has(doc.entryId.toString())) orphaned.add(doc._id.toString());
  }
  return orphaned;
}

/** Nombre de choses qui attendent le joueur : demandes reçues et prêts en retard. */
export async function countLoanAlerts(userId: string): Promise<number> {
  const today = loanToday();
  const [requests, overdue] = await Promise.all([
    db.collection(REQUESTS).countDocuments({ ownerId: new ObjectId(userId), status: "pending" }),
    db.collection(LOANS).countDocuments({
      ownerType: "user",
      ownerId: new ObjectId(userId),
      returnedAt: null,
      dueAt: { $lt: today },
    }),
  ]);
  return requests + overdue;
}

// ---------------------------------------------------------------------------
// Demandes d'emprunt
// ---------------------------------------------------------------------------

export type LoanRequestInput = {
  requesterId: string;
  ownerId: string;
  itemType: LoanItemType;
  itemId: string;
  gameId?: string;
  wantedUntil?: string;
  message?: string;
};

/**
 * Demande à un joueur de prêter une carte ou un produit qu'il possède. Seuls un
 * ami ou un membre d'un groupe commun peuvent demander, et une seule demande en
 * attente par objet et par propriétaire.
 */
export async function createLoanRequest(input: LoanRequestInput): Promise<LoanRequest> {
  if (!ObjectId.isValid(input.ownerId) || input.ownerId === input.requesterId) {
    throw new LoanError("Propriétaire invalide.");
  }
  if (!(await areConnected(input.requesterId, input.ownerId))) {
    throw new LoanError("On ne peut emprunter qu'à un ami ou à un membre d'un de ses groupes.", 403);
  }
  const today = loanToday();
  if (input.wantedUntil) {
    const refusal = dueDateRefusal(today, input.wantedUntil);
    if (refusal) throw new LoanError(refusal);
  }

  const owner = new ObjectId(input.ownerId);
  // Un identifiant de produit n'est unique que dans son jeu : une demande de
  // produit doit le dire.
  const productGame =
    input.itemType === "product" && input.gameId && ObjectId.isValid(input.gameId) ? new ObjectId(input.gameId) : undefined;
  if (input.itemType === "product" && !productGame) throw new LoanError("Jeu du produit manquant.");
  // La collection cachée se lit en même temps que l'exemplaire : sinon un
  // compte caché qui possède l'objet répondrait un peu plus lentement qu'un
  // compte qui ne l'a pas.
  const [entry, hidden] = await Promise.all([
    entriesCollection(input.itemType).findOne(
      {
        userId: owner,
        [input.itemType === "card" ? "cardId" : "productId"]: input.itemId,
        ...(productGame ? { gameId: productGame } : {}),
      },
      { sort: { borrowedBy: 1 } }
    ),
    hidesCollection(input.ownerId),
  ]);
  // Une collection cachée répond comme une collection qui n'a pas l'objet : un
  // autre message trahirait ce que le réglage doit taire.
  if (!entry || hidden) {
    throw new LoanError("Ce joueur ne possède pas cet objet.", 404);
  }

  const requester = new ObjectId(input.requesterId);
  const pending = await db.collection(REQUESTS).findOne({
    requesterId: requester,
    ownerId: owner,
    itemType: input.itemType,
    itemId: input.itemId,
    ...(productGame ? { gameId: productGame } : {}),
    status: "pending",
  });
  if (pending) throw new LoanError("Vous avez déjà une demande en attente pour cet objet.", 409);

  const [requesterUser, ownerUser] = await getUsersByIds([input.requesterId, input.ownerId]).then((users) => [
    users.find((user) => user.id === input.requesterId),
    users.find((user) => user.id === input.ownerId),
  ]);
  const gameId = await gameIdOf(entry, input.gameId);
  if (!gameId) throw new LoanError("Le jeu de cet objet est introuvable.", 422);
  const document = {
    requesterId: requester,
    requesterName: userLabel(requesterUser),
    ownerId: owner,
    ownerName: userLabel(ownerUser),
    itemType: input.itemType,
    itemId: input.itemId,
    gameId,
    gameSlug: await gameSlugOf(gameId),
    name: entry.name as string,
    ...(entry.image ? { image: entry.image as string } : {}),
    ...(input.wantedUntil ? { wantedUntil: input.wantedUntil } : {}),
    ...(input.message?.trim() ? { message: input.message.trim().slice(0, 300) } : {}),
    status: "pending",
    createdAt: new Date(),
  };
  const { insertedId } = await db.collection(REQUESTS).insertOne(document);

  const until = input.wantedUntil ? ` jusqu'au ${frenchDate(input.wantedUntil)}` : "";
  await notifyUser(
    input.ownerId,
    "Demande d'emprunt",
    `${document.requesterName} voudrait emprunter ${document.name}${until}.`,
    { link: LOANS_LINK }
  ).catch((error) => console.error("Notification de demande d'emprunt en échec", error));

  return toRequest({ _id: insertedId, ...document });
}

async function pendingRequestFor(ownerId: string, requestId: string) {
  if (!ObjectId.isValid(requestId)) throw new LoanError("Demande introuvable.", 404);
  const request = await db
    .collection(REQUESTS)
    .findOne({ _id: new ObjectId(requestId), ownerId: new ObjectId(ownerId), status: "pending" });
  if (!request) throw new LoanError("Demande introuvable.", 404);
  return request;
}

/**
 * Accepte une demande : prête l'exemplaire choisi par le propriétaire. Sans
 * exemplaire désigné, le premier libre fait l'affaire.
 */
export async function acceptLoanRequest(
  ownerId: string,
  requestId: string,
  options: { entryId?: string; dueAt?: string; note?: string; remind?: boolean } = {}
): Promise<Loan> {
  if (!ObjectId.isValid(requestId)) throw new LoanError("Demande introuvable.", 404);
  // La demande est réservée avant de prêter : une annulation simultanée ne
  // passe plus (elle ne vise que les demandes en attente), et deux acceptations
  // ne créent pas deux prêts.
  const request = await db
    .collection(REQUESTS)
    .findOneAndUpdate(
      { _id: new ObjectId(requestId), ownerId: new ObjectId(ownerId), status: "pending" },
      { $set: { status: "accepting" } },
      { returnDocument: "after" }
    );
  if (!request) throw new LoanError("Demande introuvable.", 404);
  const release = () =>
    db.collection(REQUESTS).updateOne({ _id: request._id, status: "accepting" }, { $set: { status: "pending" } });

  try {
    const owner: LoanOwner = { type: "user", id: ownerId };
    let entryId = options.entryId;
    if (!entryId) {
      const free = await entriesCollection(request.itemType).find(
        {
          userId: new ObjectId(ownerId),
          [request.itemType === "card" ? "cardId" : "productId"]: request.itemId,
          // Un identifiant de produit n'est unique que dans son jeu.
          ...(request.itemType === "product" ? { gameId: request.gameId, format: { $ne: "pdf" } } : {}),
          borrowedBy: { $exists: false },
        },
        { projection: { _id: 1 } }
      ).toArray();
      const forSale = new Set(
        (await db
          .collection(SELL_LIST_ITEMS)
          .find({ collectionEntryId: { $in: free.map((doc) => doc._id) } }, { projection: { collectionEntryId: 1 } })
          .toArray()).map((doc) => doc.collectionEntryId.toString())
      );
      const pick = free.find((doc) => !forSale.has(doc._id.toString()));
      if (!pick) throw new LoanError("Aucun exemplaire libre à prêter.", 409);
      entryId = pick._id.toString();
    }

    // Une date « jusqu'au » déjà passée ne peut plus servir de retour prévu : le
    // prêt part sans date plutôt que d'être refusé.
    const wanted =
      typeof request.wantedUntil === "string" && request.wantedUntil >= loanToday() ? request.wantedUntil : undefined;
    const dueAt = options.dueAt ?? wanted;
    const loan = await lendEntry({
      owner,
      itemType: request.itemType,
      entryId,
      lentByUserId: ownerId,
      gameId: request.gameId.toString(),
      borrowerUserId: request.requesterId.toString(),
      dueAt,
      note: options.note ?? request.message,
      remind: options.remind ?? Boolean(dueAt),
      requestId: request._id,
    });

    await db
      .collection(REQUESTS)
      .updateOne({ _id: request._id }, { $set: { status: "accepted", resolvedAt: new Date(), loanId: new ObjectId(loan.id) } });
    return loan;
  } catch (error) {
    await release();
    throw error;
  }
}

export async function declineLoanRequest(ownerId: string, requestId: string): Promise<void> {
  const request = await pendingRequestFor(ownerId, requestId);
  await db.collection(REQUESTS).updateOne({ _id: request._id }, { $set: { status: "declined", resolvedAt: new Date() } });
  await notifyUser(
    request.requesterId.toString(),
    "Demande d'emprunt refusée",
    `${request.ownerName ?? "Le propriétaire"} ne peut pas vous prêter ${request.name} pour le moment.`,
    { link: LOANS_LINK }
  ).catch((error) => console.error("Notification de refus en échec", error));
}

export async function cancelLoanRequest(requesterId: string, requestId: string): Promise<boolean> {
  if (!ObjectId.isValid(requestId)) return false;
  const result = await db.collection(REQUESTS).updateOne(
    { _id: new ObjectId(requestId), requesterId: new ObjectId(requesterId), status: "pending" },
    { $set: { status: "cancelled", resolvedAt: new Date() } }
  );
  return result.modifiedCount === 1;
}

// ---------------------------------------------------------------------------
// Rappels
// ---------------------------------------------------------------------------

/**
 * Rappel la veille du retour prévu, au prêteur et à l'emprunteur inscrit. Un
 * prêt n'est rappelé qu'une fois par date de retour (`reminderSentFor`) : le
 * passage peut tourner plusieurs fois par jour sans répéter.
 */
export async function sendLoanReminders(now: Date = new Date()): Promise<number> {
  const dueAt = reminderDueDate(now);
  const docs = await db
    .collection(LOANS)
    .find({ returnedAt: null, remind: true, dueAt, reminderSentFor: { $ne: dueAt } })
    .limit(500)
    .toArray();

  for (const loan of docs) {
    await db.collection(LOANS).updateOne({ _id: loan._id }, { $set: { reminderSentFor: dueAt } });
    const lender = loan.ownerType === "user" ? loan.ownerId.toString() : loan.lentByUserId?.toString();
    if (lender) {
      await notifyUser(lender, "Retour prévu demain", `${loan.name}, prêté à ${loan.borrowerName}, doit revenir demain.`, {
        link: LOANS_LINK,
      }).catch((error) => console.error("Rappel de prêt en échec", error));
    }
    if (loan.borrowerUserId) {
      await notifyUser(
        loan.borrowerUserId.toString(),
        "À rendre demain",
        `${loan.name}, prêté par ${loan.ownerName ?? "son propriétaire"}, est à rendre demain.`,
        { link: LOANS_LINK }
      ).catch((error) => console.error("Rappel de prêt en échec", error));
    }
  }
  return docs.length;
}

import "server-only";

import { ObjectId, type Filter, type UpdateFilter } from "mongodb";
import db from "@/lib/mongodb";
import { escapeRegex } from "@/lib/utils/regex";
import {
  OPEN_STATUSES,
  PROPOSAL_GROUPS,
  repeatWindowStart,
  staleBefore,
  trustedVisibleSince,
  type ProposalChanges,
  type ProposalCursor,
  type ProposalGroup,
  type ProposalKind,
  type ProposalStatus,
  type RejectReason,
  type ReviewVerdict,
} from "@/lib/contributions/proposals";
import { TRUST_LOSS_DAYS, TRUST_WINDOW, type ContributorRank } from "@/lib/contributions/reputation";

/*
 * Les propositions de contribution en base.
 *
 * Quatre collections :
 * - `contributionProposals` : une proposition, ses changements champ par champ,
 *   son statut et son score ;
 * - `contributionReviews` : un avis, pondéré par le rang de son auteur au
 *   moment où il l'a donné ;
 * - `contributorLog` : le journal d'un contributeur (points, rangs, sanctions) ;
 * - `user.contributor` : le résumé tenu à jour à chaque décision, pour
 *   afficher la Réputation et décider des droits sans agrégation.
 *
 * Aucune transaction : le dépôt n'en ouvre nulle part (le replica set n'est
 * pas garanti). Chaque changement de statut est un `findOneAndUpdate` gardé par
 * le statut attendu : deux relecteurs qui publient ensemble n'écrivent la fiche
 * qu'une fois.
 */

const PROPOSALS = "contributionProposals";
const REVIEWS = "contributionReviews";
const LOG = "contributorLog";
const USERS = "user";

export type ProposalDecision = {
  /** Qui a tranché ; absent quand c'est le décompte des avis ou le délai. */
  by?: string;
  byAdmin?: boolean;
  at: Date;
  reason?: RejectReason;
  message?: string;
  /** Échéance d'une demande de modifications. */
  dueAt?: Date;
};

export type ProposalDoc = {
  _id: ObjectId;
  kind: ProposalKind;
  gameId: ObjectId;
  target: {
    /** Absent pour une création, jusqu'à sa publication. */
    productId?: string;
    /** La carte corrigée ou traduite, ou la première carte d'un errata. */
    cardId?: string;
    /** La langue d'une traduction. */
    lang?: string;
    /** L'errata écrit à la publication d'une proposition d'errata. */
    errataId?: string;
    /** Le nom de la fiche, pour la liste et la recherche. */
    name: string;
  };
  changes: ProposalChanges;
  source: string;
  message?: string;
  authorId: string;
  status: ProposalStatus;
  score: { for: number; against: number };
  /** Favorables et contraires tous deux à 2 ou plus : un admin tranche. */
  disputed?: boolean;
  /** Une création a ses 3 points, il lui manque un Chevalier. */
  waitingKnight?: boolean;
  /** Ceux qui ont donné un avis sur la version en cours, pour les écarter de leur propre file. */
  reviewerIds: string[];
  /** Version de la proposition : chaque correction de l'auteur en ouvre une nouvelle, aux avis remis à zéro. */
  round: number;
  decision?: ProposalDecision;
  /** Publiée directement : son auteur est en confiance, ou admin. */
  direct?: boolean;
  /** Points versés à la publication (0 pour une retouche rapprochée). */
  points?: number;
  /** Une création publiée ajoute un exemplaire à la collection de son auteur. */
  addToCollection?: boolean;
  /** Champs que l'annulation n'a pas pu rétablir, retouchés depuis. */
  revertSkipped?: string[];
  createdAt: Date;
  updatedAt: Date;
  /** Dernier avis, ou dépôt : sert à repérer les propositions endormies. */
  lastActivityAt: Date;
  publishedAt?: Date;
  /** Publiée, refusée ou annulée : sert au taux de la confiance. */
  decidedAt?: Date;
};

export type ReviewDoc = {
  _id: ObjectId;
  proposalId: ObjectId;
  /** La version relue (`ProposalDoc.round`). */
  round: number;
  reviewerId: string;
  verdict: ReviewVerdict;
  weight: number;
  rank: ContributorRank;
  admin?: boolean;
  reason?: RejectReason;
  message?: string;
  createdAt: Date;
  /** +1 versé quand la décision finale a suivi cet avis. */
  rewarded?: boolean;
};

export type ContributorSummary = {
  reputation: number;
  published: number;
  reviews: number;
  trusted: boolean;
  trustRevokedByAdmin?: boolean;
  suspendedUntil?: Date;
};

export const EMPTY_CONTRIBUTOR: ContributorSummary = { reputation: 0, published: 0, reviews: 0, trusted: false };

export type ContributorLogType =
  | "published"
  | "rejected"
  | "reverted"
  | "review-reward"
  | "quiz-contest"
  | "rank"
  | "admin-adjust"
  | "suspended"
  | "unsuspended"
  | "trust-revoked"
  | "trust-restored";

export type ContributorLogDoc = {
  _id: ObjectId;
  userId: string;
  at: Date;
  type: ContributorLogType;
  delta?: number;
  proposalId?: ObjectId;
  byId?: string;
  note?: string;
};

function proposals() {
  return db.collection<ProposalDoc>(PROPOSALS);
}

function reviews() {
  return db.collection<ReviewDoc>(REVIEWS);
}

function log() {
  return db.collection<ContributorLogDoc>(LOG);
}

export function toObjectId(id: string): ObjectId | null {
  return ObjectId.isValid(id) && /^[0-9a-f]{24}$/i.test(id) ? ObjectId.createFromHexString(id) : null;
}

/* ------------------------------------------------------------------ */
/* Propositions                                                        */
/* ------------------------------------------------------------------ */

export async function insertProposal(doc: Omit<ProposalDoc, "_id">): Promise<ProposalDoc> {
  const result = await proposals().insertOne(doc as ProposalDoc);
  return { ...doc, _id: result.insertedId };
}

export async function getProposal(id: string): Promise<ProposalDoc | null> {
  const objectId = toObjectId(id);
  return objectId ? proposals().findOne({ _id: objectId }) : null;
}

/**
 * Change une proposition **si** elle est encore dans un des statuts attendus.
 * Rend la proposition modifiée, ou `null` si quelqu'un est passé avant.
 */
export async function updateProposalIf(
  id: ObjectId,
  expected: readonly ProposalStatus[],
  update: UpdateFilter<ProposalDoc>,
  /** Conditions de plus sur le document, vérifiées dans la même écriture. */
  extra: Filter<ProposalDoc> = {}
): Promise<ProposalDoc | null> {
  return proposals().findOneAndUpdate({ ...extra, _id: id, status: { $in: [...expected] } }, update, {
    returnDocument: "after",
  });
}

export type ProposalQuery = {
  authorId?: string;
  /** Écarte les propositions de cet auteur et celles qu'il a déjà relues. */
  reviewerId?: string;
  statuses?: readonly ProposalStatus[];
  gameId?: ObjectId;
  group?: ProposalGroup;
  search?: string;
  /** « À trancher » : avis partagés, ou sans avis depuis `STALE_DAYS`. */
  needsAdmin?: boolean;
  /** Publications directes encore annulables, en plus des propositions en relecture. */
  includeRecentDirect?: boolean;
  /** Publiées depuis cette date. */
  publishedSince?: Date;
  now?: Date;
};

export function proposalFilter(query: ProposalQuery): Filter<ProposalDoc> {
  const now = query.now ?? new Date();
  const and: Filter<ProposalDoc>[] = [];

  if (query.authorId) and.push({ authorId: query.authorId });
  if (query.gameId) and.push({ gameId: query.gameId });
  if (query.group) and.push({ kind: { $in: [...PROPOSAL_GROUPS[query.group]] } });
  if (query.search?.trim()) {
    and.push({ "target.name": { $regex: escapeRegex(query.search.trim()), $options: "i" } });
  }
  if (query.reviewerId) {
    and.push({ authorId: { $ne: query.reviewerId } }, { reviewerIds: { $ne: query.reviewerId } });
  }

  if (query.includeRecentDirect) {
    and.push({
      $or: [
        { status: { $in: [...(query.statuses ?? ["pending"])] } },
        { status: "published", direct: true, publishedAt: { $gte: trustedVisibleSince(now) } },
      ],
    });
  } else if (query.statuses) {
    and.push({ status: { $in: [...query.statuses] } });
  }

  if (query.publishedSince) and.push({ publishedAt: { $gte: query.publishedSince } });

  if (query.needsAdmin) {
    and.push({
      status: "pending",
      $or: [{ disputed: true }, { waitingKnight: true }, { lastActivityAt: { $lt: staleBefore(now) } }],
    });
  }

  return and.length === 0 ? {} : and.length === 1 ? and[0] : { $and: and };
}

export type ProposalPage = {
  items: ProposalDoc[];
  /** Curseur de la page suivante, s'il y en a une. */
  next: ProposalCursor | null;
  /** Curseur de la page précédente (la première ligne de celle-ci), s'il y en a une. */
  prev: ProposalCursor | null;
};

/**
 * Une page de propositions, par curseur sur (date de dépôt, identifiant) :
 * une proposition arrivée entre deux pages ne décale pas les suivantes.
 * `before` relit la page précédente, à l'envers, puis la remet à l'endroit.
 */
export async function listProposals(
  query: ProposalQuery,
  {
    limit,
    order = "desc",
    after,
    before,
  }: { limit: number; order?: "asc" | "desc"; after?: ProposalCursor | null; before?: ProposalCursor | null }
): Promise<ProposalPage> {
  const base = proposalFilter(query);
  const direction: 1 | -1 = order === "asc" ? 1 : -1;
  const backwards = !after && Boolean(before);
  const cursor = after ?? before ?? null;
  // En avançant on suit l'ordre ; en reculant, on le prend à rebours.
  const step: 1 | -1 = backwards ? (direction === 1 ? -1 : 1) : direction;

  const filter: Filter<ProposalDoc> = cursor
    ? {
        $and: [
          base,
          {
            $or: [
              { createdAt: step > 0 ? { $gt: cursor.at } : { $lt: cursor.at } },
              { createdAt: cursor.at, _id: step > 0 ? { $gt: new ObjectId(cursor.id) } : { $lt: new ObjectId(cursor.id) } },
            ],
          },
        ],
      }
    : base;

  const docs = await proposals()
    .find(filter)
    .sort({ createdAt: step, _id: step })
    .limit(limit + 1)
    .toArray();

  const more = docs.length > limit;
  const page = docs.slice(0, limit);
  if (backwards) page.reverse();

  const first = page[0];
  const last = page[page.length - 1];
  const cursorOf = (doc: ProposalDoc): ProposalCursor => ({ at: doc.createdAt, id: doc._id.toHexString() });

  return {
    items: page,
    next: last && (backwards || more) ? cursorOf(last) : null,
    prev: first && (backwards ? more : Boolean(cursor)) ? cursorOf(first) : null,
  };
}

/** Les identifiants d'un filtre, pour une action groupée de l'admin (`limit` au plus). */
export async function listProposalIds(query: ProposalQuery, limit: number): Promise<string[]> {
  const docs = await proposals()
    .find(proposalFilter(query), { projection: { _id: 1 } })
    .sort({ createdAt: 1, _id: 1 })
    .limit(limit)
    .toArray();
  return docs.map((doc) => doc._id.toHexString());
}

export async function countProposals(query: ProposalQuery): Promise<number> {
  return proposals().countDocuments(proposalFilter(query));
}

/** Les comptes par statut d'un auteur, pour les puces de « Mes contributions ». */
export async function countAuthorProposalsByStatus(authorId: string): Promise<Partial<Record<ProposalStatus, number>>> {
  const rows = await proposals()
    .aggregate<{ _id: ProposalStatus; count: number }>([
      { $match: { authorId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ])
    .toArray();
  return Object.fromEntries(rows.map((row) => [row._id, row.count]));
}

/** Les comptes par groupe de types de la file d'un relecteur. */
export async function countQueueByGroup(query: ProposalQuery): Promise<Record<ProposalGroup, number>> {
  const rest: ProposalQuery = { ...query, group: undefined };
  const rows = await proposals()
    .aggregate<{ _id: ProposalKind; count: number }>([
      { $match: proposalFilter(rest) },
      { $group: { _id: "$kind", count: { $sum: 1 } } },
    ])
    .toArray();
  const byKind = new Map(rows.map((row) => [row._id, row.count]));
  return Object.fromEntries(
    Object.entries(PROPOSAL_GROUPS).map(([group, kinds]) => [
      group,
      kinds.reduce((sum, kind) => sum + (byKind.get(kind) ?? 0), 0),
    ])
  ) as Record<ProposalGroup, number>;
}

/** Les jeux qui ont des propositions dans cette file, pour ses filtres. */
export async function queueGameIds(query: ProposalQuery): Promise<ObjectId[]> {
  const rest: ProposalQuery = { ...query, gameId: undefined };
  return proposals().distinct("gameId", proposalFilter(rest));
}

export async function listOpenProposalIdsOf(authorId: string): Promise<string[]> {
  const docs = await proposals()
    .find({ authorId, status: { $in: [...OPEN_STATUSES] } }, { projection: { _id: 1 } })
    .limit(500)
    .toArray();
  return docs.map((doc) => doc._id.toHexString());
}

export async function countOpenProposalsOf(authorId: string): Promise<number> {
  return proposals().countDocuments({ authorId, status: { $in: [...OPEN_STATUSES] } });
}

/**
 * Ce qui désigne une fiche : un produit, une carte (correction), ou une carte
 * dans une langue (traduction). Les errata n'en ont pas : chacun est neuf.
 */
export type TargetRef = { productId: string } | { cardId: string; lang?: string; kinds: readonly ProposalKind[] };

function targetFilter(ref: TargetRef): Filter<ProposalDoc> {
  if ("productId" in ref) return { "target.productId": ref.productId };
  return { "target.cardId": ref.cardId, kind: { $in: [...ref.kinds] }, ...(ref.lang ? { "target.lang": ref.lang } : {}) };
}

/** Les propositions encore ouvertes sur une fiche, pour éviter deux propositions du même champ. */
export async function openProposalsOn(gameId: ObjectId, ref: TargetRef): Promise<ProposalDoc[]> {
  return proposals()
    .find({ gameId, ...targetFilter(ref), status: { $in: [...OPEN_STATUSES] } })
    .toArray();
}

export async function openProposalsOnProduct(gameId: ObjectId, productId: string): Promise<ProposalDoc[]> {
  return openProposalsOn(gameId, { productId });
}

/** Une autre publication du même auteur sur la même fiche, récente : la nouvelle rapporte 0 point. */
export async function hasRecentPublicationOn(
  authorId: string,
  gameId: ObjectId,
  ref: TargetRef,
  now: Date,
  excludeId: ObjectId
): Promise<boolean> {
  const found = await proposals().findOne(
    {
      authorId,
      gameId,
      ...targetFilter(ref),
      status: "published",
      publishedAt: { $gte: repeatWindowStart(now) },
      _id: { $ne: excludeId },
    },
    { projection: { _id: 1 } }
  );
  return found !== null;
}

/** Les demandes de modifications dont le délai est passé : refusées, sans effet sur la confiance. */
export async function expireOverdueProposals(now: Date): Promise<ProposalDoc[]> {
  const overdue = await proposals()
    .find({ status: "changesRequested", "decision.dueAt": { $lt: now } }, { limit: 200 })
    .toArray();
  const expired: ProposalDoc[] = [];
  for (const doc of overdue) {
    const updated = await updateProposalIf(doc._id, ["changesRequested"], {
      $set: {
        status: "rejected",
        decision: { at: now, reason: "expired" },
        updatedAt: now,
      },
    });
    if (updated) expired.push(updated);
  }
  return expired;
}

/* ------------------------------------------------------------------ */
/* Avis                                                                */
/* ------------------------------------------------------------------ */

export async function insertReview(doc: Omit<ReviewDoc, "_id">): Promise<ReviewDoc> {
  const result = await reviews().insertOne(doc as ReviewDoc);
  return { ...doc, _id: result.insertedId };
}

/** Les avis d'une proposition, de la version demandée ou de toutes. */
export async function getReviews(proposalId: ObjectId, round?: number): Promise<ReviewDoc[]> {
  return reviews()
    .find(round === undefined ? { proposalId } : { proposalId, round })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
}

export async function markReviewRewarded(id: ObjectId): Promise<boolean> {
  const result = await reviews().updateOne({ _id: id, rewarded: { $ne: true } }, { $set: { rewarded: true } });
  return result.modifiedCount === 1;
}

/** Avis donnés et récompensés depuis minuit (Paris) : le plafond de 10 par jour. */
export async function countRewardsSince(reviewerId: string, since: Date): Promise<number> {
  return log().countDocuments({ userId: reviewerId, type: "review-reward", at: { $gte: since } });
}

export async function countReviewsBy(reviewerId: string): Promise<number> {
  return reviews().countDocuments({ reviewerId });
}

/* ------------------------------------------------------------------ */
/* Contributeurs                                                       */
/* ------------------------------------------------------------------ */

type ContributorUserDoc = {
  _id: ObjectId;
  createdAt?: Date | string;
  contributor?: Partial<ContributorSummary>;
};

export function readContributor(doc: { contributor?: Partial<ContributorSummary> } | null | undefined): ContributorSummary {
  const stored = doc?.contributor ?? {};
  return {
    reputation: stored.reputation ?? 0,
    published: stored.published ?? 0,
    reviews: stored.reviews ?? 0,
    trusted: stored.trusted ?? false,
    trustRevokedByAdmin: stored.trustRevokedByAdmin || undefined,
    suspendedUntil: stored.suspendedUntil ?? undefined,
  };
}

export async function getContributor(
  userId: string
): Promise<{ summary: ContributorSummary; accountCreatedAt: Date | null } | null> {
  const objectId = toObjectId(userId);
  if (!objectId) return null;
  const doc = await db
    .collection<ContributorUserDoc>(USERS)
    .findOne({ _id: objectId }, { projection: { contributor: 1, createdAt: 1 } });
  if (!doc) return null;
  const created = doc.createdAt ? new Date(doc.createdAt) : null;
  return {
    summary: readContributor(doc),
    accountCreatedAt: created && !Number.isNaN(created.getTime()) ? created : null,
  };
}

export async function getContributors(userIds: string[]): Promise<Map<string, ContributorSummary>> {
  const ids = [...new Set(userIds)].map(toObjectId).filter((id): id is ObjectId => id !== null);
  if (ids.length === 0) return new Map();
  const docs = await db
    .collection<ContributorUserDoc>(USERS)
    .find({ _id: { $in: ids } }, { projection: { contributor: 1 } })
    .toArray();
  return new Map(docs.map((doc) => [doc._id.toHexString(), readContributor(doc)]));
}

/** Ajoute (ou retire) de la Réputation ; rend la valeur d'avant et d'après. */
export async function addReputation(userId: string, delta: number): Promise<{ before: number; after: number } | null> {
  const objectId = toObjectId(userId);
  if (!objectId || delta === 0) return null;
  const before = await db
    .collection<ContributorUserDoc>(USERS)
    .findOneAndUpdate(
      { _id: objectId },
      { $inc: { "contributor.reputation": delta } },
      { returnDocument: "before", projection: { contributor: 1 } }
    );
  if (!before) return null;
  const previous = before.contributor?.reputation ?? 0;
  return { before: previous, after: previous + delta };
}

export async function setContributorFields(userId: string, fields: Partial<ContributorSummary>, unset: (keyof ContributorSummary)[] = []) {
  const objectId = toObjectId(userId);
  if (!objectId) return;
  const $set = Object.fromEntries(Object.entries(fields).map(([key, value]) => [`contributor.${key}`, value]));
  const $unset = Object.fromEntries(unset.map((key) => [`contributor.${key}`, ""]));
  await db.collection(USERS).updateOne(
    { _id: objectId },
    { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) }
  );
}

export async function incContributorCounter(userId: string, field: "published" | "reviews", delta: number) {
  const objectId = toObjectId(userId);
  if (!objectId || delta === 0) return;
  await db.collection(USERS).updateOne({ _id: objectId }, { $inc: { [`contributor.${field}`]: delta } });
}

/** Ce que lit la confiance : les dernières décisions et les échecs récents. */
export async function authorTrustInputs(
  authorId: string,
  now: Date
): Promise<{ lastDecided: boolean[]; recentFailures: number }> {
  const decided = await proposals()
    .find(
      {
        authorId,
        status: { $in: ["published", "rejected", "reverted"] },
        "decision.reason": { $ne: "expired" },
        decidedAt: { $exists: true },
      },
      { projection: { status: 1, decidedAt: 1 } }
    )
    .sort({ decidedAt: -1 })
    .limit(TRUST_WINDOW)
    .toArray();
  const since = new Date(now.getTime() - TRUST_LOSS_DAYS * 86_400_000);
  const recentFailures = await proposals().countDocuments({
    authorId,
    status: { $in: ["rejected", "reverted"] },
    "decision.reason": { $ne: "expired" },
    decidedAt: { $gte: since },
  });
  return { lastDecided: decided.map((doc) => doc.status === "published"), recentFailures };
}

/** Les meilleurs contributeurs, pour l'onglet de l'admin. */
export async function topContributors(limit: number): Promise<{ id: string; summary: ContributorSummary }[]> {
  const docs = await db
    .collection<ContributorUserDoc>(USERS)
    .find({ "contributor.reputation": { $exists: true } }, { projection: { contributor: 1 } })
    .sort({ "contributor.reputation": -1 })
    .limit(limit)
    .toArray();
  return docs.map((doc) => ({ id: doc._id.toHexString(), summary: readContributor(doc) }));
}

/** Le classement des contributeurs : une page, par Réputation décroissante (puis identifiant, pour départager). */
export async function listContributorsByReputation(
  skip: number,
  limit: number
): Promise<{ id: string; summary: ContributorSummary }[]> {
  const docs = await db
    .collection<ContributorUserDoc>(USERS)
    .find({ "contributor.reputation": { $gt: 0 } }, { projection: { contributor: 1 } })
    .sort({ "contributor.reputation": -1, _id: 1 })
    .skip(skip)
    .limit(limit)
    .toArray();
  return docs.map((doc) => ({ id: doc._id.toHexString(), summary: readContributor(doc) }));
}

/** Combien de comptes ont de la Réputation : la taille du classement. */
export async function countContributors(): Promise<number> {
  return db.collection<ContributorUserDoc>(USERS).countDocuments({ "contributor.reputation": { $gt: 0 } });
}

/** La place d'une Réputation dans le classement (1 = en tête). */
export async function contributorPosition(reputation: number): Promise<number> {
  const above = await db.collection<ContributorUserDoc>(USERS).countDocuments({ "contributor.reputation": { $gt: reputation } });
  return above + 1;
}

/** Les contributions publiées d'un joueur, comptées par jeu et par type. */
export async function publishedByGame(
  authorId: string
): Promise<{ gameId: string; total: number; byKind: Partial<Record<ProposalKind, number>> }[]> {
  const rows = await proposals()
    .aggregate<{ _id: { gameId: ObjectId; kind: ProposalKind }; count: number }>([
      { $match: { authorId, status: "published" } },
      { $group: { _id: { gameId: "$gameId", kind: "$kind" }, count: { $sum: 1 } } },
    ])
    .toArray();
  const byGame = new Map<string, { gameId: string; total: number; byKind: Partial<Record<ProposalKind, number>> }>();
  for (const row of rows) {
    const gameId = row._id.gameId.toHexString();
    const entry = byGame.get(gameId) ?? { gameId, total: 0, byKind: {} };
    entry.total += row.count;
    entry.byKind[row._id.kind] = (entry.byKind[row._id.kind] ?? 0) + row.count;
    byGame.set(gameId, entry);
  }
  return [...byGame.values()].sort((a, b) => b.total - a.total);
}

/* ------------------------------------------------------------------ */
/* Journal                                                             */
/* ------------------------------------------------------------------ */

export async function appendLog(entry: Omit<ContributorLogDoc, "_id">): Promise<void> {
  await log().insertOne(entry as ContributorLogDoc);
}

export async function listLog(userId: string, limit: number): Promise<ContributorLogDoc[]> {
  return log().find({ userId }).sort({ at: -1, _id: -1 }).limit(limit).toArray();
}

export async function countLog(userId: string): Promise<number> {
  return log().countDocuments({ userId });
}

import "server-only";

import { ObjectId } from "mongodb";
import { DateTime } from "luxon";
import { buildProductId } from "@/lib/constants/product-ids";
import { getGameById } from "@/lib/db/games";
import { getGameProduct, productIdExists } from "@/lib/db/products";
import { addProductToCollection } from "@/lib/db/products-collection";
import { anyUserHasPermission } from "@/lib/db/permissions";
import { isAdminUserId } from "@/lib/admin/access";
import { createGameProductAs, deleteGameProductAs, updateGameProductAs } from "@/lib/admin/products";
import { notifyUser } from "@/lib/services/notifications";
import { productSchema } from "@/lib/schemas/product.schema";
import type { GameProductDetail } from "@/lib/db/products";
import {
  addReputation,
  appendLog,
  authorTrustInputs,
  countOpenProposalsOf,
  countRewardsSince,
  expireOverdueProposals,
  getContributor,
  getProposal,
  getReviews,
  hasRecentPublicationOn,
  incContributorCounter,
  insertProposal,
  listOpenProposalIdsOf,
  insertReview,
  markReviewRewarded,
  openProposalsOnProduct,
  setContributorFields,
  toObjectId,
  updateProposalIf,
  type ContributorSummary,
  type ProposalDoc,
  type ReviewDoc,
} from "@/lib/db/contribution-proposals";
import {
  MESSAGE_MAX_LENGTH,
  OPEN_STATUSES,
  PROPOSAL_POINTS,
  REJECT_REASON_LABELS_FR,
  SOURCE_MAX_LENGTH,
  applyChanges,
  changesDueAt,
  diffProduct,
  editKindOf,
  isRejectReason,
  revertChanges,
  tally,
  type ProductSnapshot,
  type ProposalChanges,
  type ProposalKind,
  type RejectReason,
  type ReviewVerdict,
} from "./proposals";
import {
  RANK_LABELS_FR,
  REVIEWER_PERMISSION,
  REVIEW_REWARD,
  REVIEW_REWARD_DAILY_CAP,
  effectiveReviewerRank,
  maxOpenProposals,
  rankOf,
  reviewerRights,
  trustStatus,
  type ContributorRank,
  type ReviewerRights,
  type TrustStatus,
} from "./reputation";

/*
 * Le cycle d'une proposition : déposer, relire, publier ou refuser, annuler.
 *
 * Ce module ne connaît pas la porte : les actions du site et, plus tard, les
 * routes de l'app mobile et les outils MCP lui passent l'identifiant de la
 * personne connectée. Il vérifie lui-même ses droits (rang, confiance,
 * suspension, admin), parce que c'est la même règle partout.
 *
 * La publication écrit la fiche par les mêmes fonctions que l'admin
 * (`lib/admin/products.ts`) : il n'y a qu'une façon d'écrire le catalogue.
 */

export type ContributionResult<T = undefined> = { ok: true; value: T } | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

const MY_CONTRIBUTIONS_LINK = "/account?tab=contributions";

/* ------------------------------------------------------------------ */
/* Qui agit                                                            */
/* ------------------------------------------------------------------ */

export type ContributorContext = {
  userId: string;
  admin: boolean;
  summary: ContributorSummary;
  /** Rang que donne la Réputation : celui qu'on affiche. */
  rank: ContributorRank;
  /** Rang de relecture : le meilleur de la Réputation et de la permission `contributions:review`. */
  reviewerRank: ContributorRank;
  rights: ReviewerRights;
  trust: TrustStatus;
  suspended: boolean;
  accountCreatedAt: Date | null;
};

export async function getContributorContext(userId: string, now = new Date()): Promise<ContributorContext | null> {
  const [contributor, admin, permitted, trustInputs] = await Promise.all([
    getContributor(userId),
    isAdminUserId(userId),
    anyUserHasPermission([userId], REVIEWER_PERMISSION),
    authorTrustInputs(userId, now),
  ]);
  if (!contributor) return null;
  const { summary, accountCreatedAt } = contributor;
  const rank = rankOf(summary.reputation);
  const reviewerRank = effectiveReviewerRank(summary.reputation, permitted && !admin);
  const trust = trustStatus({
    reputation: summary.reputation,
    accountCreatedAt,
    lastDecided: trustInputs.lastDecided,
    recentFailures: trustInputs.recentFailures,
    revokedByAdmin: Boolean(summary.trustRevokedByAdmin),
    now,
  });
  return {
    userId,
    admin,
    summary,
    rank,
    reviewerRank,
    rights: reviewerRights(reviewerRank, { admin }),
    trust,
    suspended: Boolean(summary.suspendedUntil && summary.suspendedUntil.getTime() > now.getTime()),
    accountCreatedAt,
  };
}

/** Recalcule la confiance d'un auteur après une décision, et la range dans son résumé. */
async function refreshTrust(userId: string, now: Date) {
  const context = await getContributorContext(userId, now);
  if (!context) return;
  if (context.trust.trusted !== context.summary.trusted) {
    await setContributorFields(userId, { trusted: context.trust.trusted });
  }
}

/**
 * Ajoute de la Réputation, note la ligne au journal, et annonce un nouveau rang.
 * Une perte de rang (annulation, sanction) ne s'annonce pas : le journal la garde.
 */
async function grantReputation(
  userId: string,
  delta: number,
  entry: { type: "published" | "reverted" | "review-reward" | "admin-adjust"; proposalId?: ObjectId; byId?: string; note?: string },
  now: Date
) {
  if (delta === 0) {
    await appendLog({ userId, at: now, delta: 0, ...entry });
    return;
  }
  const change = await addReputation(userId, delta);
  await appendLog({ userId, at: now, delta, ...entry });
  if (!change) return;
  const before = rankOf(change.before);
  const after = rankOf(change.after);
  if (before !== after) {
    await appendLog({ userId, at: now, type: "rank", note: `${RANK_LABELS_FR[before]} → ${RANK_LABELS_FR[after]}` });
    if (change.after > change.before) {
      await notifyUser(
        userId,
        `Vous êtes ${RANK_LABELS_FR[after]}`,
        rankUpDescription(after),
        { link: MY_CONTRIBUTIONS_LINK }
      ).catch(() => undefined);
    }
  }
}

function rankUpDescription(rank: ContributorRank): string {
  switch (rank) {
    case "squire":
      return "Vous pouvez maintenant relire les propositions des autres joueurs.";
    case "knight":
      return "Vos avis pèsent 2, vous pouvez demander des modifications, et la confiance est à portée.";
    case "banneret":
      return "Vos avis pèsent 3 : vous décidez seul d'une proposition.";
    case "herald":
      return "Vous pouvez annuler une publication.";
    default:
      return "Merci pour tout ce que vous apportez au catalogue de Joutes.";
  }
}

/* ------------------------------------------------------------------ */
/* Fiches de produit                                                   */
/* ------------------------------------------------------------------ */

export function snapshotOf(product: Pick<GameProductDetail, "name" | "kind" | "setCode" | "image" | "attributes">): ProductSnapshot {
  return {
    name: product.name,
    kind: product.kind,
    setCode: product.setCode,
    image: product.image,
    attributes: { ...(product.attributes ?? {}) },
  };
}

/** La fiche proposée, vérifiée comme l'admin vérifierait la sienne. */
function checkSnapshot(snapshot: ProductSnapshot, id: string, contents: GameProductDetail["contents"] = []) {
  return productSchema.safeParse({
    id,
    name: snapshot.name,
    kind: snapshot.kind,
    image: snapshot.image ?? "",
    setCode: snapshot.setCode ?? "",
    contents,
    attributes: snapshot.attributes,
  });
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Une image proposée vient de notre stockage ou d'une adresse https. */
function checkImage(snapshot: ProductSnapshot): string | null {
  if (!snapshot.image) return null;
  try {
    const url = new URL(snapshot.image);
    return url.protocol === "https:" ? null : "L'image doit être une adresse https.";
  } catch {
    return "L'adresse de l'image n'est pas valide.";
  }
}

/* ------------------------------------------------------------------ */
/* Déposer                                                             */
/* ------------------------------------------------------------------ */

export type ProposeInput = {
  gameId: string;
  /** Absent : une création. */
  productId?: string;
  snapshot: ProductSnapshot;
  source: string;
  message?: string;
  addToCollection?: boolean;
};

export type ProposeOutcome = {
  id: string;
  status: ProposalDoc["status"];
  kind: ProposalKind;
  /** Publiée aussitôt : auteur en confiance, ou admin. */
  direct: boolean;
  points: number;
  fields: number;
};

export async function proposeProduct(userId: string, input: ProposeInput, now = new Date()): Promise<ContributionResult<ProposeOutcome>> {
  const context = await getContributorContext(userId, now);
  if (!context) return fail("Compte introuvable.");
  if (context.suspended) return fail("Vos contributions sont suspendues pour le moment.");

  const gameObjId = toObjectId(input.gameId);
  const game = gameObjId ? await getGameById(input.gameId) : null;
  if (!gameObjId || !game) return fail("Jeu introuvable.");

  const source = cleanText(input.source, SOURCE_MAX_LENGTH);
  const message = cleanText(input.message, MESSAGE_MAX_LENGTH) || undefined;
  if (!source) return fail("Indiquez votre source : un livre en main, un lien, une page de l'éditeur…");

  if ((await countOpenProposalsOf(userId)) >= maxOpenProposals(context.rank) && !context.admin) {
    return fail("Vous avez déjà beaucoup de propositions en attente : attendez qu'elles soient relues.");
  }

  const imageError = checkImage(input.snapshot);
  if (imageError) return fail(imageError);

  let kind: ProposalKind;
  let changes: ProposalChanges;
  let targetName: string;
  let productId: string | undefined;

  if (input.productId) {
    const current = await getGameProduct(gameObjId, input.productId);
    if (!current) return fail("Cette fiche n'existe plus.");
    changes = diffProduct(snapshotOf(current), input.snapshot);
    if (Object.keys(changes).length === 0) return fail("Rien n'a changé sur la fiche.");
    const checked = checkSnapshot(applyChanges(snapshotOf(current), changes), current.id, current.contents);
    if (!checked.success) return fail(checked.error.issues[0]?.message ?? "Fiche invalide.");

    const open = await openProposalsOnProduct(gameObjId, current.id);
    if (open.some((proposal) => proposal.authorId === userId)) {
      return fail("Vous avez déjà une proposition en attente sur cette fiche : modifiez-la plutôt que d'en déposer une autre.");
    }
    const overlapping = open.find((proposal) => Object.keys(proposal.changes).some((path) => path in changes));
    if (overlapping) {
      return fail("Une autre proposition change déjà ces champs : donnez plutôt votre avis sur elle.");
    }

    kind = editKindOf(changes);
    targetName = current.name;
    productId = current.id;
  } else {
    changes = diffProduct(null, input.snapshot);
    const checked = checkSnapshot(input.snapshot, buildProductId(input.snapshot.setCode, input.snapshot.name) || "nouveau-produit");
    if (!checked.success) return fail(checked.error.issues[0]?.message ?? "Fiche invalide.");
    kind = "product.create";
    targetName = input.snapshot.name.trim();
  }

  const direct = context.admin || (context.trust.trusted && kind !== "product.create");
  const doc = await insertProposal({
    kind,
    gameId: gameObjId,
    target: { productId, name: targetName },
    changes,
    source,
    message,
    authorId: userId,
    status: "pending",
    score: { for: 0, against: 0 },
    reviewerIds: [],
    round: 0,
    addToCollection: kind === "product.create" && input.addToCollection ? true : undefined,
    createdAt: now,
    updatedAt: now,
    lastActivityAt: now,
  });

  if (direct) {
    const published = await publish(doc, { by: userId, byAdmin: context.admin, direct: true }, now);
    if (!published.ok) {
      // La proposition reste en relecture : la fiche a refusé l'écriture, un relecteur verra pourquoi.
      return ok({ id: doc._id.toHexString(), status: "pending", kind, direct: false, points: 0, fields: Object.keys(changes).length });
    }
    return ok({
      id: doc._id.toHexString(),
      status: "published",
      kind,
      direct: true,
      points: published.value.points,
      fields: Object.keys(changes).length,
    });
  }

  return ok({ id: doc._id.toHexString(), status: "pending", kind, direct: false, points: 0, fields: Object.keys(changes).length });
}

/**
 * L'auteur corrige une proposition qu'on lui a renvoyée : une nouvelle version,
 * dont les avis repartent de zéro.
 */
export async function resubmitProposal(
  userId: string,
  proposalId: string,
  input: { snapshot: ProductSnapshot; source: string; message?: string },
  now = new Date()
): Promise<ContributionResult<{ id: string }>> {
  const proposal = await getProposal(proposalId);
  if (!proposal || proposal.authorId !== userId) return fail("Proposition introuvable.");
  if (proposal.status !== "changesRequested" && proposal.status !== "pending") {
    return fail("Cette proposition n'est plus modifiable.");
  }
  const source = cleanText(input.source, SOURCE_MAX_LENGTH);
  if (!source) return fail("Indiquez votre source.");
  const imageError = checkImage(input.snapshot);
  if (imageError) return fail(imageError);

  let changes: ProposalChanges;
  let kind: ProposalKind = proposal.kind;
  let name = proposal.target.name;
  if (proposal.target.productId && proposal.kind !== "product.create") {
    const current = await getGameProduct(proposal.gameId, proposal.target.productId);
    if (!current) return fail("Cette fiche n'existe plus.");
    changes = diffProduct(snapshotOf(current), input.snapshot);
    if (Object.keys(changes).length === 0) return fail("Rien n'a changé sur la fiche.");
    const checked = checkSnapshot(applyChanges(snapshotOf(current), changes), current.id, current.contents);
    if (!checked.success) return fail(checked.error.issues[0]?.message ?? "Fiche invalide.");
    kind = editKindOf(changes);
  } else {
    changes = diffProduct(null, input.snapshot);
    const checked = checkSnapshot(input.snapshot, buildProductId(input.snapshot.setCode, input.snapshot.name) || "nouveau-produit");
    if (!checked.success) return fail(checked.error.issues[0]?.message ?? "Fiche invalide.");
    name = input.snapshot.name.trim();
  }

  const updated = await updateProposalIf(proposal._id, ["changesRequested", "pending"], {
    $set: {
      kind,
      changes,
      source,
      message: cleanText(input.message, MESSAGE_MAX_LENGTH) || undefined,
      "target.name": name,
      status: "pending",
      score: { for: 0, against: 0 },
      reviewerIds: [],
      updatedAt: now,
      lastActivityAt: now,
    },
    $inc: { round: 1 },
    $unset: { decision: "", disputed: "", waitingKnight: "" },
  });
  if (!updated) return fail("Cette proposition n'est plus modifiable.");
  return ok({ id: proposalId });
}

export async function withdrawProposal(userId: string, proposalId: string, now = new Date()): Promise<ContributionResult> {
  const proposal = await getProposal(proposalId);
  if (!proposal || proposal.authorId !== userId) return fail("Proposition introuvable.");
  const updated = await updateProposalIf(proposal._id, OPEN_STATUSES, {
    $set: { status: "withdrawn", updatedAt: now, decision: { by: userId, at: now } },
  });
  return updated ? ok(undefined) : fail("Cette proposition n'est plus en attente.");
}

/* ------------------------------------------------------------------ */
/* Relire                                                              */
/* ------------------------------------------------------------------ */

export type ReviewInput = {
  verdict: ReviewVerdict;
  reason?: string;
  message?: string;
};

export type ReviewOutcome = {
  status: ProposalDoc["status"];
  score: { for: number; against: number };
  disputed: boolean;
  waitingKnight: boolean;
};

export async function reviewProposal(
  userId: string,
  proposalId: string,
  input: ReviewInput,
  now = new Date()
): Promise<ContributionResult<ReviewOutcome>> {
  const context = await getContributorContext(userId, now);
  if (!context) return fail("Compte introuvable.");
  if (context.suspended) return fail("Vos contributions sont suspendues pour le moment.");
  if (!context.rights.review) return fail("Il faut être Écuyer pour relire les propositions.");

  const proposal = await getProposal(proposalId);
  if (!proposal) return fail("Proposition introuvable.");
  if (proposal.status !== "pending") return fail("Cette proposition n'est plus en relecture.");
  if (proposal.authorId === userId && !context.admin) return fail("On ne relit pas ses propres propositions.");
  if (proposal.reviewerIds.includes(userId)) return fail("Vous avez déjà donné votre avis sur cette proposition.");

  const message = cleanText(input.message, MESSAGE_MAX_LENGTH) || undefined;
  const reason = isRejectReason(input.reason) && input.reason !== "expired" ? input.reason : undefined;

  if (input.verdict === "changes") {
    if (!context.rights.requestChanges) return fail("Il faut être Chevalier pour demander des modifications.");
    if (!message) return fail("Dites à l'auteur ce qu'il faut corriger.");
  }
  if (input.verdict === "reject" && !reason) return fail("Choisissez un motif de refus.");

  await insertReview({
    proposalId: proposal._id,
    round: proposal.round,
    reviewerId: userId,
    verdict: input.verdict,
    weight: context.rights.weight,
    rank: context.reviewerRank,
    admin: context.admin || undefined,
    reason,
    message,
    createdAt: now,
  });
  const reviewed = await updateProposalIf(proposal._id, ["pending"], {
    $addToSet: { reviewerIds: userId },
    $set: { lastActivityAt: now, updatedAt: now },
  });
  if (!reviewed) return fail("Cette proposition n'est plus en relecture.");
  if (!context.admin) {
    await incContributorCounter(userId, "reviews", 1);
  }

  // Une demande de modifications renvoie la proposition à son auteur, quel que soit le score.
  if (input.verdict === "changes") {
    await requestChanges(reviewed, { by: userId, byAdmin: context.admin, message: message!, reason }, now);
    return ok({ status: "changesRequested", score: reviewed.score, disputed: false, waitingKnight: false });
  }

  // Un admin décide seul.
  if (context.admin) {
    if (input.verdict === "approve") {
      const published = await publish(reviewed, { by: userId, byAdmin: true }, now);
      if (!published.ok) return fail(published.error);
      return ok({ status: "published", score: reviewed.score, disputed: false, waitingKnight: false });
    }
    await reject(reviewed, { by: userId, byAdmin: true, reason: reason!, message }, now);
    return ok({ status: "rejected", score: reviewed.score, disputed: false, waitingKnight: false });
  }

  const roundReviews = await getReviews(proposal._id, proposal.round);
  const result = tally(proposal.kind, roundReviews);
  const score = { for: result.for, against: result.against };

  if (result.outcome === "publish") {
    const published = await publish({ ...reviewed, score }, { by: undefined }, now);
    if (!published.ok) return fail(published.error);
    return ok({ status: "published", score, disputed: false, waitingKnight: false });
  }
  if (result.outcome === "reject") {
    const lastReject = [...roundReviews].reverse().find((review) => review.verdict === "reject");
    await reject({ ...reviewed, score }, { reason: lastReject?.reason ?? "wrong", message: lastReject?.message }, now);
    return ok({ status: "rejected", score, disputed: false, waitingKnight: false });
  }

  await updateProposalIf(proposal._id, ["pending"], {
    $set: {
      score,
      disputed: result.outcome === "disputed",
      waitingKnight: result.outcome === "waitingKnight",
    },
  });
  return ok({
    status: "pending",
    score,
    disputed: result.outcome === "disputed",
    waitingKnight: result.outcome === "waitingKnight",
  });
}

/* ------------------------------------------------------------------ */
/* Décisions                                                           */
/* ------------------------------------------------------------------ */

type Decider = { by?: string; byAdmin?: boolean };

/**
 * Publie une proposition : écrit la fiche, verse les points, récompense les
 * relecteurs qui l'ont approuvée. Le statut est pris avant l'écriture ; si la
 * fiche refuse l'écriture, la proposition revient en relecture.
 */
async function publish(
  proposal: ProposalDoc,
  decider: Decider & { direct?: boolean },
  now: Date
): Promise<ContributionResult<{ points: number; productId: string }>> {
  const claimed = await updateProposalIf(proposal._id, ["pending"], {
    $set: {
      status: "published",
      score: proposal.score,
      publishedAt: now,
      decidedAt: now,
      updatedAt: now,
      decision: { by: decider.by, byAdmin: decider.byAdmin || undefined, at: now },
      ...(decider.direct ? { direct: true } : {}),
    },
    $unset: { disputed: "", waitingKnight: "" },
  });
  if (!claimed) return fail("Cette proposition n'est plus en relecture.");

  const written = await writeProduct(claimed);
  if (!written.ok) {
    await updateProposalIf(proposal._id, ["published"], {
      $set: { status: "pending", updatedAt: now },
      $unset: { publishedAt: "", decidedAt: "", decision: "", direct: "" },
    });
    return fail(written.error);
  }
  const productId = written.value;

  const repeat =
    claimed.kind !== "product.create" &&
    (await hasRecentPublicationOn(claimed.authorId, claimed.gameId, productId, now, claimed._id));
  const points = repeat ? 0 : PROPOSAL_POINTS[claimed.kind];

  await updateProposalIf(claimed._id, ["published"], { $set: { points, "target.productId": productId } });
  await incContributorCounter(claimed.authorId, "published", 1);
  await grantReputation(claimed.authorId, points, { type: "published", proposalId: claimed._id, byId: decider.by }, now);

  if (claimed.addToCollection) {
    await addProductToCollection({ type: "user", id: claimed.authorId }, claimed.gameId.toHexString(), { productId }, claimed.authorId).catch(
      (error) => console.error("Ajout à la collection après publication :", error)
    );
  }

  if (!decider.direct) {
    await notifyUser(
      claimed.authorId,
      points > 0 ? `Proposition publiée · +${points} Réputation` : "Proposition publiée",
      `${claimed.target.name} : merci, c'est en ligne.`,
      { link: MY_CONTRIBUTIONS_LINK }
    ).catch(() => undefined);
  }

  await rewardReviewers(claimed, "approve", now);
  await refreshTrust(claimed.authorId, now);
  return ok({ points, productId });
}

/** Écrit la fiche que décrit la proposition ; rend l'identifiant du produit. */
async function writeProduct(proposal: ProposalDoc): Promise<ContributionResult<string>> {
  const gameId = proposal.gameId.toHexString();

  if (proposal.kind === "product.create") {
    const snapshot = applyChanges(null, proposal.changes);
    const id = await freeProductId(proposal.gameId, buildProductId(snapshot.setCode, snapshot.name) || "produit");
    const result = await createGameProductAs(proposal.authorId, gameId, {
      id,
      name: snapshot.name,
      kind: snapshot.kind,
      image: snapshot.image ?? "",
      setCode: snapshot.setCode ?? "",
      attributes: snapshot.attributes,
    });
    return result.success ? ok(id) : fail(result.error ?? "La fiche n'a pas pu être créée.");
  }

  const productId = proposal.target.productId;
  if (!productId) return fail("Fiche introuvable.");
  const current = await getGameProduct(proposal.gameId, productId);
  if (!current) return fail("Cette fiche n'existe plus.");
  const snapshot = applyChanges(snapshotOf(current), proposal.changes);
  const result = await updateGameProductAs(proposal.authorId, gameId, productId, {
    id: productId,
    name: snapshot.name,
    kind: snapshot.kind,
    image: snapshot.image ?? "",
    setCode: snapshot.setCode ?? "",
    contents: current.contents,
    attributes: snapshot.attributes,
  });
  return result.success ? ok(productId) : fail(result.error ?? "La fiche n'a pas pu être modifiée.");
}

/** Un identifiant libre, dérivé du nom : `-2`, `-3`… s'il est déjà pris. */
async function freeProductId(gameId: ObjectId, base: string): Promise<string> {
  const stem = base.slice(0, 58);
  if (!(await productIdExists(gameId, stem))) return stem;
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${stem}-${suffix}`;
    if (!(await productIdExists(gameId, candidate))) return candidate;
  }
  return `${stem}-${new ObjectId().toHexString().slice(-6)}`;
}

async function reject(
  proposal: ProposalDoc,
  decider: Decider & { reason: RejectReason; message?: string },
  now: Date
): Promise<boolean> {
  const updated = await updateProposalIf(proposal._id, ["pending", "changesRequested"], {
    $set: {
      status: "rejected",
      score: proposal.score,
      decidedAt: now,
      updatedAt: now,
      decision: { by: decider.by, byAdmin: decider.byAdmin || undefined, at: now, reason: decider.reason, message: decider.message },
    },
    $unset: { disputed: "", waitingKnight: "" },
  });
  if (!updated) return false;
  await appendLog({
    userId: updated.authorId,
    at: now,
    type: "rejected",
    proposalId: updated._id,
    byId: decider.by,
    note: REJECT_REASON_LABELS_FR[decider.reason],
  });
  await notifyUser(
    updated.authorId,
    "Proposition refusée",
    `${updated.target.name} : ${REJECT_REASON_LABELS_FR[decider.reason].toLowerCase()}${decider.message ? ` · « ${decider.message} »` : ""}`,
    { link: MY_CONTRIBUTIONS_LINK }
  ).catch(() => undefined);
  await rewardReviewers(updated, "reject", now);
  await refreshTrust(updated.authorId, now);
  return true;
}

async function requestChanges(
  proposal: ProposalDoc,
  decider: Decider & { message: string; reason?: RejectReason },
  now: Date
): Promise<boolean> {
  const dueAt = changesDueAt(now);
  const updated = await updateProposalIf(proposal._id, ["pending"], {
    $set: {
      status: "changesRequested",
      updatedAt: now,
      decision: { by: decider.by, byAdmin: decider.byAdmin || undefined, at: now, message: decider.message, reason: decider.reason, dueAt },
    },
    $unset: { disputed: "", waitingKnight: "" },
  });
  if (!updated) return false;
  const due = DateTime.fromJSDate(dueAt).setZone("Europe/Paris").setLocale("fr").toFormat("d LLLL");
  await notifyUser(
    updated.authorId,
    "Modifications demandées sur votre proposition",
    `${updated.target.name} : « ${decider.message} » À corriger avant le ${due}.`,
    { link: MY_CONTRIBUTIONS_LINK }
  ).catch(() => undefined);
  return true;
}

/**
 * +1 à chaque relecteur dont l'avis va dans le sens de la décision, 10 par jour
 * au plus. Les admins n'en reçoivent pas : ils tranchent, ils ne gagnent rien.
 */
async function rewardReviewers(proposal: ProposalDoc, verdict: "approve" | "reject", now: Date) {
  const roundReviews = await getReviews(proposal._id, proposal.round);
  const since = DateTime.fromJSDate(now).setZone("Europe/Paris").startOf("day").toJSDate();
  for (const review of roundReviews) {
    if (review.verdict !== verdict || review.admin || review.rewarded) continue;
    if ((await countRewardsSince(review.reviewerId, since)) >= REVIEW_REWARD_DAILY_CAP) continue;
    if (!(await markReviewRewarded(review._id))) continue;
    await grantReputation(review.reviewerId, REVIEW_REWARD, { type: "review-reward", proposalId: proposal._id }, now);
  }
}

/* ------------------------------------------------------------------ */
/* Annuler une publication                                             */
/* ------------------------------------------------------------------ */

export async function revertProposal(
  userId: string,
  proposalId: string,
  input: { reason: string; message?: string },
  now = new Date()
): Promise<ContributionResult<{ skipped: string[] }>> {
  const context = await getContributorContext(userId, now);
  if (!context) return fail("Compte introuvable.");
  if (!context.rights.revert) return fail("Il faut être Héraut pour annuler une publication.");
  const reason = isRejectReason(input.reason) && input.reason !== "expired" ? input.reason : null;
  if (!reason) return fail("Choisissez un motif d'annulation.");
  const message = cleanText(input.message, MESSAGE_MAX_LENGTH) || undefined;

  const proposal = await getProposal(proposalId);
  if (!proposal || proposal.status !== "published") return fail("Cette proposition n'est pas publiée.");
  if (proposal.authorId === userId && !context.admin) return fail("On n'annule pas ses propres publications.");

  const claimed = await updateProposalIf(proposal._id, ["published"], {
    $set: {
      status: "reverted",
      decidedAt: now,
      updatedAt: now,
      decision: { by: userId, byAdmin: context.admin || undefined, at: now, reason, message },
    },
  });
  if (!claimed) return fail("Cette proposition n'est plus publiée.");

  const skipped = await unwriteProduct(claimed);
  if (skipped.length > 0) {
    await updateProposalIf(claimed._id, ["reverted"], { $set: { revertSkipped: skipped } });
  }

  const points = claimed.points ?? 0;
  await incContributorCounter(claimed.authorId, "published", -1);
  await grantReputation(
    claimed.authorId,
    -points,
    { type: "reverted", proposalId: claimed._id, byId: userId, note: REJECT_REASON_LABELS_FR[reason] },
    now
  );
  await notifyUser(
    claimed.authorId,
    "Publication annulée",
    `${claimed.target.name} : ${REJECT_REASON_LABELS_FR[reason].toLowerCase()}${points ? ` · −${points} Réputation` : ""}`,
    { link: MY_CONTRIBUTIONS_LINK }
  ).catch(() => undefined);
  await refreshTrust(claimed.authorId, now);
  return ok({ skipped });
}

/**
 * Défait ce qu'une publication a écrit. Une création supprime la fiche, si
 * personne ne l'a mise en collection ; une correction remet les valeurs
 * d'avant des champs que personne n'a retouchés. Rend ce qui n'a pas pu l'être.
 */
async function unwriteProduct(proposal: ProposalDoc): Promise<string[]> {
  const productId = proposal.target.productId;
  if (!productId) return [];
  const gameId = proposal.gameId.toHexString();
  if (proposal.kind === "product.create") {
    const result = await deleteGameProductAs(gameId, productId);
    return result.success ? [] : ["*"];
  }
  const current = await getGameProduct(proposal.gameId, productId);
  if (!current) return Object.keys(proposal.changes);
  const { snapshot, restored, skipped } = revertChanges(snapshotOf(current), proposal.changes);
  if (restored.length === 0) return skipped;
  const result = await updateGameProductAs(proposal.authorId, gameId, productId, {
    id: productId,
    name: snapshot.name,
    kind: snapshot.kind,
    image: snapshot.image ?? "",
    setCode: snapshot.setCode ?? "",
    contents: current.contents,
    attributes: snapshot.attributes,
  });
  return result.success ? skipped : Object.keys(proposal.changes);
}

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

async function requireAdminActor(userId: string): Promise<boolean> {
  return isAdminUserId(userId);
}

/** Publie ou refuse plusieurs propositions d'un coup ; rend combien ont été traitées. */
export async function adminDecide(
  adminId: string,
  proposalIds: string[],
  input: { verdict: "approve" | "reject"; reason?: string; message?: string },
  now = new Date()
): Promise<ContributionResult<{ done: number; failed: number }>> {
  if (!(await requireAdminActor(adminId))) return fail("Accès non autorisé.");
  const reason = isRejectReason(input.reason) && input.reason !== "expired" ? input.reason : null;
  if (input.verdict === "reject" && !reason) return fail("Choisissez un motif de refus.");
  const message = cleanText(input.message, MESSAGE_MAX_LENGTH) || undefined;
  let done = 0;
  let failed = 0;
  for (const id of proposalIds.slice(0, 500)) {
    const proposal = await getProposal(id);
    if (!proposal || !OPEN_STATUSES.includes(proposal.status)) {
      failed += 1;
      continue;
    }
    if (input.verdict === "approve") {
      if (proposal.status !== "pending") {
        failed += 1;
        continue;
      }
      const published = await publish(proposal, { by: adminId, byAdmin: true }, now);
      if (published.ok) done += 1;
      else failed += 1;
    } else if (await reject(proposal, { by: adminId, byAdmin: true, reason: reason!, message }, now)) {
      done += 1;
    } else {
      failed += 1;
    }
  }
  return ok({ done, failed });
}

export async function adminSuspend(
  adminId: string,
  userId: string,
  days: number | null,
  note: string | undefined,
  now = new Date()
): Promise<ContributionResult> {
  if (!(await requireAdminActor(adminId))) return fail("Accès non autorisé.");
  if (days === null) {
    await setContributorFields(userId, {}, ["suspendedUntil"]);
    await appendLog({ userId, at: now, type: "unsuspended", byId: adminId, note });
    return ok(undefined);
  }
  const span = Math.max(1, Math.min(365, Math.round(days)));
  const until = new Date(now.getTime() + span * 86_400_000);
  await setContributorFields(userId, { suspendedUntil: until });
  await appendLog({ userId, at: now, type: "suspended", byId: adminId, note: `${span} j${note ? ` · ${note}` : ""}` });
  return ok(undefined);
}

export async function adminAdjustReputation(
  adminId: string,
  userId: string,
  delta: number,
  note: string,
  now = new Date()
): Promise<ContributionResult> {
  if (!(await requireAdminActor(adminId))) return fail("Accès non autorisé.");
  const amount = Math.round(delta);
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 10_000) return fail("Montant invalide.");
  if (!note.trim()) return fail("Indiquez un motif.");
  await grantReputation(userId, amount, { type: "admin-adjust", byId: adminId, note: note.trim().slice(0, 200) }, now);
  await refreshTrust(userId, now);
  return ok(undefined);
}

export async function adminSetTrust(adminId: string, userId: string, revoke: boolean, now = new Date()): Promise<ContributionResult> {
  if (!(await requireAdminActor(adminId))) return fail("Accès non autorisé.");
  if (revoke) {
    await setContributorFields(userId, { trustRevokedByAdmin: true, trusted: false });
    await appendLog({ userId, at: now, type: "trust-revoked", byId: adminId });
  } else {
    await setContributorFields(userId, {}, ["trustRevokedByAdmin"]);
    await appendLog({ userId, at: now, type: "trust-restored", byId: adminId });
    await refreshTrust(userId, now);
  }
  return ok(undefined);
}

/** Refuse d'un coup toutes les propositions en attente d'un joueur (vandalisme). */
export async function adminRejectAllOpen(
  adminId: string,
  userId: string,
  reason: string,
  now = new Date()
): Promise<ContributionResult<{ done: number; failed: number }>> {
  const ids = await listOpenProposalIdsOf(userId);
  return adminDecide(adminId, ids, { verdict: "reject", reason }, now);
}

/** Refuse d'elles-mêmes les demandes de modifications dont le délai est passé. Appelé à la lecture des files. */
export async function expireOverdue(now = new Date()): Promise<void> {
  const expired = await expireOverdueProposals(now);
  for (const proposal of expired) {
    await notifyUser(
      proposal.authorId,
      "Proposition refusée",
      `${proposal.target.name} : délai de correction dépassé.`,
      { link: MY_CONTRIBUTIONS_LINK }
    ).catch(() => undefined);
  }
}

export type { ReviewDoc };

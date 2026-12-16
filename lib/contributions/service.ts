import "server-only";

import { ObjectId } from "mongodb";
import { DateTime } from "luxon";
import { revalidatePath } from "next/cache";
import { buildProductId } from "@/lib/constants/product-ids";
import { getGameById } from "@/lib/db/games";
import { getGameProduct, productIdExists } from "@/lib/db/products";
import { addProductToCollection, removeSoleOwnerProductEntries } from "@/lib/db/products-collection";
import { anyUserHasPermission } from "@/lib/db/permissions";
import { isAdminUserId } from "@/lib/admin/access";
import { createGameProductAs, deleteGameProductAs, updateGameProductAs } from "@/lib/admin/products";
import { patchGameCardAs } from "@/lib/admin/cards";
import { saveTranslationAs } from "@/lib/admin/translations";
import { getGameCard, type CardAttributeValue, type GameCardDetail } from "@/lib/db/cards";
import { createErrata, deleteErrataById, checkErrataCardIds, ErrataInputError } from "@/lib/db/erratas";
import { readCardTranslations } from "@/lib/cards/translations";
import { locales, type Locale } from "@/i18n/config";
import { notifyUser } from "@/lib/services/notifications";
import { queueAchievementCheck } from "@/lib/achievements/queue";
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
  openProposalsOn,
  setContributorFields,
  toObjectId,
  updateProposalIf,
  type ContributorSummary,
  type ProposalDoc,
  type TargetRef,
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
  errataChanges,
  isProductKind,
  isRejectReason,
  readErrataChanges,
  revertChanges,
  tally,
  type ProductSnapshot,
  type ProposalChanges,
  type ErrataProposalInput,
  type ProposalKind,
  type RejectReason,
  type ReviewVerdict,
  trustedVisibleSince,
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
export async function grantReputation(
  userId: string,
  delta: number,
  entry: { type: "published" | "reverted" | "review-reward" | "admin-adjust" | "quiz-contest"; proposalId?: ObjectId; byId?: string; note?: string },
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
  /** L'errata écrit, quand une proposition d'errata est publiée aussitôt. */
  errataId?: string;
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

    const open = await openProposalsOn(gameObjId, { productId: current.id });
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

/* ------------------------------------------------------------------ */
/* Cartes, traductions, errata                                         */
/* ------------------------------------------------------------------ */

type Opening = { context: ContributorContext; gameObjId: ObjectId; source: string; message?: string };

/** Les vérifications communes à tout dépôt : compte, suspension, jeu, source, plafond de propositions ouvertes. */
async function openProposal(
  userId: string,
  gameId: string,
  rawSource: string,
  rawMessage: string | undefined,
  now: Date
): Promise<ContributionResult<Opening>> {
  const context = await getContributorContext(userId, now);
  if (!context) return fail("Compte introuvable.");
  if (context.suspended) return fail("Vos contributions sont suspendues pour le moment.");
  const gameObjId = toObjectId(gameId);
  const game = gameObjId ? await getGameById(gameId) : null;
  if (!gameObjId || !game) return fail("Jeu introuvable.");
  const source = cleanText(rawSource, SOURCE_MAX_LENGTH);
  if (!source) return fail("Indiquez votre source : la carte en main, un lien, une annonce de l'éditeur…");
  if ((await countOpenProposalsOf(userId)) >= maxOpenProposals(context.rank) && !context.admin) {
    return fail("Vous avez déjà beaucoup de propositions en attente : attendez qu'elles soient relues.");
  }
  return ok({ context, gameObjId, source, message: cleanText(rawMessage, MESSAGE_MAX_LENGTH) || undefined });
}

/** Range la proposition et la publie aussitôt si son auteur peut publier directement. */
async function depositProposal(
  opening: Opening,
  doc: Pick<ProposalDoc, "kind" | "target" | "changes">,
  direct: boolean,
  now: Date
): Promise<ContributionResult<ProposeOutcome>> {
  const { context, gameObjId, source, message } = opening;
  const inserted = await insertProposal({
    ...doc,
    gameId: gameObjId,
    source,
    message,
    authorId: context.userId,
    status: "pending",
    score: { for: 0, against: 0 },
    reviewerIds: [],
    round: 0,
    createdAt: now,
    updatedAt: now,
    lastActivityAt: now,
  });
  const fields = Object.keys(doc.changes).length;
  const id = inserted._id.toHexString();
  if (direct) {
    const published = await publish(inserted, { by: context.userId, byAdmin: context.admin, direct: true }, now);
    if (published.ok) {
      return ok({ id, status: "published", kind: doc.kind, direct: true, points: published.value.points, fields });
    }
    // Refusée à l'écriture (donnée invalide) : la proposition reste en relecture.
  }
  return ok({ id, status: "pending", kind: doc.kind, direct: false, points: 0, fields });
}

/** Refuse une proposition qui chevauche une proposition ouverte sur la même carte. */
function checkOverlap(open: ProposalDoc[], userId: string, changes: ProposalChanges): string | null {
  if (open.some((proposal) => proposal.authorId === userId)) {
    return "Vous avez déjà une proposition en attente sur cette carte : modifiez-la plutôt que d'en déposer une autre.";
  }
  if (open.some((proposal) => Object.keys(proposal.changes).some((path) => path in changes))) {
    return "Une autre proposition change déjà ces champs : donnez plutôt votre avis sur elle.";
  }
  return null;
}

/** Ne garde, d'une carte proposée, que les champs qu'une contribution peut changer sur cette carte. */
function proposedCard(current: ProductSnapshot, proposed: ProductSnapshot): ProductSnapshot {
  const attributes: ProductSnapshot["attributes"] = {};
  for (const key of Object.keys(current.attributes)) {
    if (key in (proposed.attributes ?? {})) attributes[key] = proposed.attributes[key];
  }
  return { name: proposed.name, kind: "", text: proposed.text, attributes };
}

function cardChanges(current: ProductSnapshot, proposed: ProductSnapshot): ContributionResult<ProposalChanges> {
  const changes = diffProduct(current, proposedCard(current, proposed));
  if (Object.keys(changes).length === 0) return fail("Rien n'a changé sur la carte.");
  if (changes.name && !changes.name.after) return fail("Le nom de la carte est requis.");
  if (typeof changes.text?.after === "string" && changes.text.after.length > 5000) return fail("Le texte de la carte est trop long.");
  return ok(changes);
}

export type CardEditInput = { gameId: string; cardId: string; snapshot: ProductSnapshot; source: string; message?: string };

/** Corrige une carte : nom, texte, attributs. 3 points. */
export async function proposeCardEdit(userId: string, input: CardEditInput, now = new Date()): Promise<ContributionResult<ProposeOutcome>> {
  const opened = await openProposal(userId, input.gameId, input.source, input.message, now);
  if (!opened.ok) return opened;
  const card = await getGameCard(opened.value.gameObjId, input.cardId);
  if (!card) return fail("Cette carte n'existe plus.");
  const changes = cardChanges(cardSnapshotOf(card), input.snapshot);
  if (!changes.ok) return changes;
  const open = await openProposalsOn(opened.value.gameObjId, { cardId: card.id, kinds: ["card.edit"] });
  const overlap = checkOverlap(open, userId, changes.value);
  if (overlap) return fail(overlap);
  const { context } = opened.value;
  return depositProposal(
    opened.value,
    { kind: "card.edit", target: { cardId: card.id, name: card.name }, changes: changes.value },
    context.admin || context.trust.trusted,
    now
  );
}

export type CardTranslationInput = {
  gameId: string;
  cardId: string;
  lang: string;
  name?: string;
  text?: string;
  source: string;
  message?: string;
};

function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

function translationChanges(card: GameCardDetail, lang: string, input: { name?: string; text?: string }): ContributionResult<ProposalChanges> {
  if (!isLocale(lang)) return fail("Langue inconnue.");
  if (card.lang === lang) return fail("La carte est déjà dans cette langue.");
  // Un champ absent garde la traduction en place ; seule une chaîne vide l'efface.
  const current = translationSnapshotOf(card, lang);
  const name = input.name === undefined ? current.name : input.name.trim();
  const text = input.text === undefined ? (current.text ?? "") : input.text.trim();
  if (!name && !text) return fail("Traduisez au moins le nom ou le texte.");
  if (name.length > 200) return fail("Le nom est trop long.");
  if (text.length > 5000) return fail("Le texte est trop long.");
  const changes = diffProduct(current, { name, kind: "", text, attributes: {} });
  if (Object.keys(changes).length === 0) return fail("Cette traduction est déjà celle de la carte.");
  return ok(changes);
}

/** Traduit le nom et le texte d'une carte dans une langue. 2 points. */
export async function proposeCardTranslation(
  userId: string,
  input: CardTranslationInput,
  now = new Date()
): Promise<ContributionResult<ProposeOutcome>> {
  const opened = await openProposal(userId, input.gameId, input.source, input.message, now);
  if (!opened.ok) return opened;
  const card = await getGameCard(opened.value.gameObjId, input.cardId);
  if (!card) return fail("Cette carte n'existe plus.");
  const changes = translationChanges(card, input.lang, input);
  if (!changes.ok) return changes;
  const open = await openProposalsOn(opened.value.gameObjId, { cardId: card.id, lang: input.lang, kinds: ["card.translation"] });
  const overlap = checkOverlap(open, userId, changes.value);
  if (overlap) return fail(overlap);
  const { context } = opened.value;
  return depositProposal(
    opened.value,
    { kind: "card.translation", target: { cardId: card.id, lang: input.lang, name: card.name }, changes: changes.value },
    context.admin || context.trust.trusted,
    now
  );
}

export type ErrataInput = Omit<ErrataProposalInput, "source"> & { gameId: string; source?: string; message?: string };

async function checkErrata(input: ErrataInput, gameId: string): Promise<ContributionResult<{ changes: ProposalChanges; name: string; cardIds: string[] }>> {
  if (!input.details?.trim()) return fail("Le contenu de l'errata est requis.");
  if (input.details.length > 10_000) return fail("Le contenu de l'errata est trop long.");
  if (!isLocale(input.originalLang)) return fail("Langue inconnue.");
  if (!(input.errataDate instanceof Date) || Number.isNaN(input.errataDate.getTime())) return fail("Date invalide.");
  let cardIds: string[];
  try {
    cardIds = await checkErrataCardIds(input.cardIds, gameId);
  } catch (error) {
    if (error instanceof ErrataInputError) return fail(error.message);
    throw error;
  }
  const first = await getGameCard(new ObjectId(gameId), cardIds[0]);
  return ok({
    changes: errataChanges({ ...input, cardIds, source: cleanText(input.source, SOURCE_MAX_LENGTH) || undefined }),
    name: first?.name ?? cardIds[0],
    cardIds,
  });
}

/**
 * Propose un errata, une clarification ou un ruling. Écrit tout de suite pour
 * un admin, un modérateur des errata (`erratas:manage`) ou un contributeur en
 * confiance ; relu sinon. 5 points à la publication.
 */
export async function submitErrata(userId: string, input: ErrataInput, now = new Date()): Promise<ContributionResult<ProposeOutcome>> {
  // La source d'un errata est facultative (un ruling entendu en tournoi) : la proposition garde au moins le type.
  const opened = await openProposal(userId, input.gameId, input.source?.trim() || "—", input.message, now);
  if (!opened.ok) return opened;
  const checked = await checkErrata(input, input.gameId);
  if (!checked.ok) return checked;
  const { context } = opened.value;
  const moderator = await anyUserHasPermission([userId], "erratas:manage");
  const outcome = await depositProposal(
    opened.value,
    { kind: "errata", target: { cardId: checked.value.cardIds[0], name: checked.value.name }, changes: checked.value.changes },
    context.admin || context.trust.trusted || moderator,
    now
  );
  if (!outcome.ok || outcome.value.status !== "published") return outcome;
  const stored = await getProposal(outcome.value.id);
  return ok({ ...outcome.value, errataId: stored?.target.errataId });
}

/**
 * L'auteur corrige une proposition qu'on lui a renvoyée : une nouvelle version,
 * dont les avis repartent de zéro.
 */
export type ResubmitInput = {
  /** Produit ou carte : la fiche proposée. */
  snapshot?: ProductSnapshot;
  /** Traduction : le nom et le texte proposés. */
  translation?: { name?: string; text?: string };
  /** Errata : l'errata proposé. */
  errata?: Omit<ErrataInput, "gameId">;
  source: string;
  message?: string;
};

export async function resubmitProposal(
  userId: string,
  proposalId: string,
  input: ResubmitInput,
  now = new Date()
): Promise<ContributionResult<{ id: string }>> {
  const proposal = await getProposal(proposalId);
  if (!proposal || proposal.authorId !== userId) return fail("Proposition introuvable.");
  if (proposal.status !== "changesRequested" && proposal.status !== "pending") {
    return fail("Cette proposition n'est plus modifiable.");
  }
  const context = await getContributorContext(userId, now);
  if (!context) return fail("Compte introuvable.");
  if (context.suspended) return fail("Vos contributions sont suspendues pour le moment.");
  const source = cleanText(input.source, SOURCE_MAX_LENGTH) || (proposal.kind === "errata" ? "—" : "");
  if (!source) return fail("Indiquez votre source.");

  let changes: ProposalChanges;
  let kind: ProposalKind = proposal.kind;
  let name = proposal.target.name;
  let cardId = proposal.target.cardId;
  if (proposal.kind === "card.edit" || proposal.kind === "card.translation") {
    const card = proposal.target.cardId ? await getGameCard(proposal.gameId, proposal.target.cardId) : null;
    if (!card) return fail("Cette carte n'existe plus.");
    const result =
      proposal.kind === "card.edit"
        ? input.snapshot
          ? cardChanges(cardSnapshotOf(card), input.snapshot)
          : fail("Carte manquante.")
        : translationChanges(card, proposal.target.lang ?? "", input.translation ?? {});
    if (!result.ok) return result;
    changes = result.value;
  } else if (proposal.kind === "errata") {
    if (!input.errata) return fail("Errata manquant.");
    const result = await checkErrata({ ...input.errata, gameId: proposal.gameId.toHexString() }, proposal.gameId.toHexString());
    if (!result.ok) return result;
    changes = result.value.changes;
    name = result.value.name;
    cardId = result.value.cardIds[0];
  } else {
    if (!input.snapshot) return fail("Fiche manquante.");
    const imageError = checkImage(input.snapshot);
    if (imageError) return fail(imageError);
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
  }

  // Comme au dépôt : pas deux propositions ouvertes sur les mêmes champs.
  const ref: TargetRef | null = proposal.target.productId
    ? { productId: proposal.target.productId }
    : proposal.target.cardId && proposal.kind !== "errata"
      ? { cardId: proposal.target.cardId, lang: proposal.target.lang, kinds: [proposal.kind] }
      : null;
  if (ref && proposal.kind !== "product.create") {
    const others = (await openProposalsOn(proposal.gameId, ref)).filter((other) => !other._id.equals(proposal._id));
    if (others.some((other) => Object.keys(other.changes).some((path) => path in changes))) {
      return fail("Une autre proposition change déjà ces champs : donnez plutôt votre avis sur elle.");
    }
  }

  const updated = await updateProposalIf(proposal._id, ["changesRequested", "pending"], {
    $set: {
      kind,
      changes,
      source,
      message: cleanText(input.message, MESSAGE_MAX_LENGTH) || undefined,
      "target.name": name,
      ...(cardId ? { "target.cardId": cardId } : {}),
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

  // Le vote se réserve d'abord : deux envois du même relecteur ne comptent qu'une fois.
  const reviewed = await updateProposalIf(proposal._id, ["pending"], {
    $addToSet: { reviewerIds: userId },
    $set: { lastActivityAt: now, updatedAt: now },
  }, { reviewerIds: { $ne: userId }, round: proposal.round });
  if (!reviewed) return fail("Vous avez déjà donné votre avis, ou la proposition n'est plus en relecture.");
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
      if (!published.ok) return fail(`Avis enregistré, mais la publication a échoué : ${published.error}`);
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
    if (!published.ok) {
      await updateProposalIf(proposal._id, ["pending"], { $set: { score } });
      return fail(`Avis enregistré, mais la publication a échoué : ${published.error}`);
    }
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
): Promise<ContributionResult<{ points: number }>> {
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

  const written = await writeTarget(claimed);
  if (!written.ok) {
    await updateProposalIf(proposal._id, ["published"], {
      $set: { status: "pending", updatedAt: now },
      $unset: { publishedAt: "", decidedAt: "", decision: "", direct: "" },
    });
    return fail(written.error);
  }
  const { ref, set } = written.value;

  const repeat = ref !== null && (await hasRecentPublicationOn(claimed.authorId, claimed.gameId, ref, now, claimed._id));
  const points = repeat ? 0 : PROPOSAL_POINTS[claimed.kind];

  await updateProposalIf(claimed._id, ["published"], { $set: { points, ...set } });
  await incContributorCounter(claimed.authorId, "published", 1);
  await grantReputation(claimed.authorId, points, { type: "published", proposalId: claimed._id, byId: decider.by }, now);

  const productId = typeof set["target.productId"] === "string" ? set["target.productId"] : undefined;
  if (claimed.addToCollection && productId) {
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
  queueAchievementCheck(claimed.authorId, "contributions");
  return ok({ points });
}

/**
 * Ce qu'écrit une publication, selon son type. Rend la fiche touchée, pour la
 * règle de la retouche rapprochée (aucune pour une création ou un errata), et
 * les champs à ranger sur la proposition.
 */
type Written = { ref: TargetRef | null; set: Record<string, string> };

async function writeTarget(proposal: ProposalDoc): Promise<ContributionResult<Written>> {
  if (isProductKind(proposal.kind)) {
    const written = await writeProduct(proposal);
    if (!written.ok) return written;
    return ok({
      ref: proposal.kind === "product.create" ? null : { productId: written.value },
      set: { "target.productId": written.value },
    });
  }
  if (proposal.kind === "card.edit") {
    const written = await writeCard(proposal);
    if (!written.ok) return written;
    return ok({ ref: { cardId: proposal.target.cardId!, kinds: ["card.edit"] }, set: {} });
  }
  if (proposal.kind === "card.translation") {
    const written = await writeTranslation(proposal, "after");
    if (!written.ok) return written;
    return ok({ ref: { cardId: proposal.target.cardId!, lang: proposal.target.lang, kinds: ["card.translation"] }, set: {} });
  }
  const errata = readErrataChanges(proposal.changes);
  if (!errata) return fail("L'errata proposé est incomplet.");
  try {
    const created = await createErrata({
      ...errata,
      originalLang: errata.originalLang as Locale,
      createdBy: proposal.authorId,
      gameId: proposal.gameId.toHexString(),
    });
    const game = await getGameById(proposal.gameId.toHexString());
    for (const cardId of created.cardIds) {
      revalidatePath(`/games/${game?.slug ?? proposal.gameId.toHexString()}/cards/${cardId}`);
    }
    return ok({ ref: null, set: { "target.errataId": created.id } });
  } catch (error) {
    if (error instanceof ErrataInputError) return fail(error.message);
    console.error("Publication d'un errata proposé :", error);
    return fail("L'errata n'a pas pu être écrit.");
  }
}

/** Les champs d'une carte qu'une contribution peut changer : nom, texte, attributs simples. */
export function cardSnapshotOf(card: Pick<GameCardDetail, "name" | "text" | "attributes">): ProductSnapshot {
  const attributes: Record<string, CardAttributeValue> = {};
  for (const [key, value] of Object.entries(card.attributes ?? {})) {
    if (typeof value === "boolean") continue;
    attributes[key] = value;
  }
  return { name: card.name, kind: "", text: card.text, attributes };
}

/** La traduction d'une carte dans une langue, brouillon compris : ce qu'une proposition remplace. */
export function translationSnapshotOf(card: Pick<GameCardDetail, "translations">, lang: string): ProductSnapshot {
  const translation = readCardTranslations(card.translations)?.[lang];
  return { name: translation?.name ?? "", kind: "", text: translation?.text, attributes: {} };
}

async function writeCard(proposal: ProposalDoc): Promise<ContributionResult<string>> {
  const cardId = proposal.target.cardId;
  if (!cardId) return fail("Carte introuvable.");
  const patch = cardPatchOf(proposal.changes, "after");
  const result = await patchGameCardAs(proposal.authorId, proposal.gameId.toHexString(), cardId, patch);
  return result.success ? ok(cardId) : fail(result.error ?? "La carte n'a pas pu être modifiée.");
}

/** Le correctif d'une carte, d'après les changements, dans un sens ou dans l'autre. */
function cardPatchOf(changes: ProposalChanges, side: "before" | "after", only?: readonly string[]) {
  const patch: { name?: string; text?: string | null; attributes?: Record<string, CardAttributeValue | null> } = {};
  for (const [path, change] of Object.entries(changes)) {
    if (only && !only.includes(path)) continue;
    const value = change[side];
    if (path === "name") patch.name = value === null ? undefined : String(value);
    else if (path === "text") patch.text = value === null ? null : String(value);
    else if (path.startsWith("attributes.")) {
      patch.attributes ??= {};
      patch.attributes[path.slice("attributes.".length)] = value as CardAttributeValue | null;
    }
  }
  return patch;
}

async function writeTranslation(proposal: ProposalDoc, side: "before" | "after"): Promise<ContributionResult<string>> {
  const { cardId, lang } = proposal.target;
  if (!cardId || !lang) return fail("Carte introuvable.");
  const card = await getGameCard(proposal.gameId, cardId);
  if (!card) return fail("Cette carte n'existe plus.");
  const current = translationSnapshotOf(card, lang);
  const pick = (path: "name" | "text") => {
    const change = proposal.changes[path];
    if (!change) return current[path] || undefined;
    const value = change[side];
    return value === null ? undefined : String(value);
  };
  const name = pick("name");
  const text = pick("text");
  // Rien à garder (annulation d'une première traduction) : un brouillon vide, que la fiche n'affiche pas.
  const status = name || text ? "done" : "draft";
  const result = await saveTranslationAs(proposal.authorId, proposal.gameId.toHexString(), lang, cardId, { name, text, status });
  return result.success ? ok(cardId) : fail(result.error ?? "La traduction n'a pas pu être enregistrée.");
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
    queueAchievementCheck(review.reviewerId, "contributions");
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
  if (!context.admin) {
    // Un Héraut n'annule qu'une publication directe récente ; le reste a été relu par la communauté.
    if (context.suspended) return fail("Vos contributions sont suspendues pour le moment.");
    if (!proposal.direct || !proposal.publishedAt || proposal.publishedAt < trustedVisibleSince(now)) {
      return fail("Seul un administrateur peut annuler cette publication.");
    }
  }

  const claimed = await updateProposalIf(proposal._id, ["published"], {
    $set: {
      status: "reverted",
      decidedAt: now,
      updatedAt: now,
      decision: { by: userId, byAdmin: context.admin || undefined, at: now, reason, message },
    },
  });
  if (!claimed) return fail("Cette proposition n'est plus publiée.");

  const skipped = await unwriteTarget(claimed);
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
async function unwriteTarget(proposal: ProposalDoc): Promise<string[]> {
  if (isProductKind(proposal.kind)) return unwriteProduct(proposal);
  if (proposal.kind === "errata") {
    const errataId = proposal.target.errataId;
    return errataId && (await deleteErrataById(errataId)) ? [] : ["*"];
  }
  const cardId = proposal.target.cardId;
  if (!cardId) return ["*"];
  const card = await getGameCard(proposal.gameId, cardId);
  if (!card) return Object.keys(proposal.changes);
  const current = proposal.kind === "card.edit" ? cardSnapshotOf(card) : translationSnapshotOf(card, proposal.target.lang ?? "");
  const { restored, skipped } = revertChanges(current, proposal.changes);
  if (restored.length === 0) return skipped;
  if (proposal.kind === "card.edit") {
    const result = await patchGameCardAs(proposal.authorId, proposal.gameId.toHexString(), cardId, cardPatchOf(proposal.changes, "before", restored), { revert: true });
    return result.success ? skipped : Object.keys(proposal.changes);
  }
  const reverted = { ...proposal, changes: Object.fromEntries(Object.entries(proposal.changes).filter(([path]) => restored.includes(path))) };
  const result = await writeTranslation(reverted, "before");
  return result.ok ? skipped : Object.keys(proposal.changes);
}

async function unwriteProduct(proposal: ProposalDoc): Promise<string[]> {
  const productId = proposal.target.productId;
  if (!productId) return [];
  const gameId = proposal.gameId.toHexString();
  if (proposal.kind === "product.create") {
    // L'auteur l'a peut-être mis dans sa collection à la publication : ses exemplaires partent avec la fiche.
    if (proposal.addToCollection) {
      await removeSoleOwnerProductEntries({ type: "user", id: proposal.authorId }, proposal.gameId, productId);
    }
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

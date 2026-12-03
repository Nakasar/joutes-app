"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ObjectId } from "mongodb";
import { auth } from "@/lib/auth.ts";
import { getGameBySlugOrId } from "@/lib/db/games.ts";
import { getGameProduct, getGameProductAttributeFields } from "@/lib/db/products.ts";
import { getProposal, openProposalsOn, openProposalsOnProduct } from "@/lib/db/contribution-proposals.ts";
import { getGameCard } from "@/lib/db/cards.ts";
import { locales } from "@/i18n/config.ts";
import { productProfileOf } from "@/lib/products/profile.ts";
import {
  cardSnapshotOf,
  getContributorContext,
  proposeCardEdit,
  proposeCardTranslation,
  proposeProduct,
  translationSnapshotOf,
  resubmitProposal,
  reviewProposal,
  revertProposal,
  snapshotOf,
  withdrawProposal,
  type ProposeOutcome,
  type ResubmitInput,
  type ReviewOutcome,
} from "@/lib/contributions/service.ts";
import {
  applyChanges,
  readErrataChanges,
  type ErrataKind,
  type ProductSnapshot,
  type ReviewVerdict,
} from "@/lib/contributions/proposals.ts";
import { proposalFieldsFor, type ProposalField } from "@/lib/contributions/product-fields.ts";
import type { ProductProfile } from "@/lib/products/profile.ts";

/*
 * Les actions des contributions côté joueur : proposer, corriger, retirer,
 * relire, annuler. Chacune lit la session puis passe la main au service, qui
 * vérifie les droits (rang, confiance, suspension) comme partout ailleurs.
 */

type ActionResult<T = undefined> = { success: true; value: T } | { success: false; error: string };

async function currentUserId(): Promise<string | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
}

function refresh() {
  revalidatePath("/account");
  revalidatePath("/contributions/relire");
  revalidatePath("/admin/contributions");
}

export type ProposalContext = {
  game: { id: string; name: string; slug: string; profile: ProductProfile };
  /** Absent pour une création. */
  product?: { id: string; name: string; snapshot: ProductSnapshot };
  fields: ProposalField[];
  /** Les champs qu'une autre proposition en attente change déjà. */
  lockedPaths: string[];
  /** L'auteur a déjà une proposition en attente sur cette fiche. */
  mineOpen: boolean;
  /** L'auteur publie directement (confiance ou admin). */
  direct: boolean;
  suspended: boolean;
};

/** Ce que le formulaire de proposition doit savoir de la fiche, du jeu et de son auteur. */
export async function getProposalContext(
  gameSlugOrId: string,
  productId?: string
): Promise<ActionResult<ProposalContext>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous pour proposer une modification." };

  const game = await getGameBySlugOrId(gameSlugOrId);
  if (!game) return { success: false, error: "Jeu introuvable." };
  const gameObjId = new ObjectId(game.id);
  const profile = productProfileOf(game.type);

  const [context, attributeFields, product] = await Promise.all([
    getContributorContext(userId),
    getGameProductAttributeFields(gameObjId),
    productId ? getGameProduct(gameObjId, productId) : Promise.resolve(null),
  ]);
  if (!context) return { success: false, error: "Compte introuvable." };
  if (productId && !product) return { success: false, error: "Cette fiche n'existe plus." };

  const open = product ? await openProposalsOnProduct(gameObjId, product.id) : [];
  const snapshot = product ? snapshotOf(product) : undefined;

  return {
    success: true,
    value: {
      game: { id: game.id, name: game.name, slug: game.slug ?? game.id, profile },
      product: product && snapshot ? { id: product.id, name: product.name, snapshot } : undefined,
      fields: proposalFieldsFor(profile, attributeFields, snapshot),
      lockedPaths: [...new Set(open.filter((p) => p.authorId !== userId).flatMap((p) => Object.keys(p.changes)))],
      mineOpen: open.some((p) => p.authorId === userId),
      direct: context.admin || (context.trust.trusted && Boolean(product)),
      suspended: context.suspended,
    },
  };
}

export async function submitProductProposal(input: {
  gameId: string;
  productId?: string;
  snapshot: ProductSnapshot;
  source: string;
  message?: string;
  addToCollection?: boolean;
}): Promise<ActionResult<ProposeOutcome>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous pour proposer une modification." };
  const result = await proposeProduct(userId, input);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

/** La proposition telle que l'auteur la corrige : la fiche proposée, sa source et son message. */
export async function getProposalForEdit(proposalId: string): Promise<
  ActionResult<{ context: ProposalContext; snapshot: ProductSnapshot; source: string; message?: string }>
> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous." };
  const proposal = await getProposal(proposalId);
  if (!proposal || proposal.authorId !== userId) return { success: false, error: "Proposition introuvable." };

  const isCreate = proposal.kind === "product.create";
  const context = await getProposalContext(proposal.gameId.toHexString(), isCreate ? undefined : proposal.target.productId);
  if (!context.success) return context;
  const base = context.value.product?.snapshot ?? null;
  return {
    success: true,
    value: {
      // La proposition elle-même ne bloque pas ses propres champs.
      context: { ...context.value, mineOpen: false, lockedPaths: context.value.lockedPaths },
      snapshot: applyChanges(base, proposal.changes),
      source: proposal.source,
      message: proposal.message,
    },
  };
}

export async function updateProductProposal(
  proposalId: string,
  input: { snapshot: ProductSnapshot; source: string; message?: string }
): Promise<ActionResult<{ id: string }>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous." };
  const result = await resubmitProposal(userId, proposalId, input);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

export async function withdrawMyProposal(proposalId: string): Promise<ActionResult> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous." };
  const result = await withdrawProposal(userId, proposalId);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: undefined };
}

export async function submitReview(
  proposalId: string,
  input: { verdict: ReviewVerdict; reason?: string; message?: string }
): Promise<ActionResult<ReviewOutcome>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous." };
  const result = await reviewProposal(userId, proposalId, input);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

export async function revertPublication(
  proposalId: string,
  input: { reason: string; message?: string }
): Promise<ActionResult<{ skipped: string[] }>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous." };
  const result = await revertProposal(userId, proposalId, input);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

/* ------------------------------------------------------------------ */
/* Cartes, traductions, errata                                         */
/* ------------------------------------------------------------------ */

export type CardProposalContext = {
  game: { id: string; name: string; slug: string };
  card: {
    id: string;
    name: string;
    lang: string;
    snapshot: ProductSnapshot;
    /** La traduction actuelle par langue, brouillon compris. */
    translations: Record<string, { name: string; text: string }>;
  };
  /** Les langues dans lesquelles la carte se traduit : toutes celles du site, sauf la sienne. */
  langs: string[];
  /** Les champs qu'une autre proposition en attente change déjà : `edit`, ou `translation.<langue>`. */
  locked: Record<string, string[]>;
  /** L'auteur a déjà une proposition en attente : `edit`, ou `translation.<langue>`. */
  mineOpen: Record<string, boolean>;
  direct: boolean;
  suspended: boolean;
};

/** Ce que les formulaires de correction et de traduction d'une carte doivent savoir. */
export async function getCardProposalContext(gameSlugOrId: string, cardId: string): Promise<ActionResult<CardProposalContext>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous pour proposer une modification." };
  const game = await getGameBySlugOrId(gameSlugOrId);
  if (!game) return { success: false, error: "Jeu introuvable." };
  const gameObjId = new ObjectId(game.id);
  const [context, card] = await Promise.all([getContributorContext(userId), getGameCard(gameObjId, cardId)]);
  if (!context) return { success: false, error: "Compte introuvable." };
  if (!card) return { success: false, error: "Cette carte n'existe plus." };

  const langs = locales.filter((lang) => lang !== card.lang);
  const open = await openProposalsOn(gameObjId, { cardId: card.id, kinds: ["card.edit", "card.translation"] });
  const keyOf = (p: (typeof open)[number]) => (p.kind === "card.edit" ? "edit" : `translation.${p.target.lang}`);
  const locked: Record<string, string[]> = {};
  const mineOpen: Record<string, boolean> = {};
  for (const proposal of open) {
    const key = keyOf(proposal);
    if (proposal.authorId === userId) mineOpen[key] = true;
    else locked[key] = [...new Set([...(locked[key] ?? []), ...Object.keys(proposal.changes)])];
  }
  const translations: CardProposalContext["card"]["translations"] = {};
  for (const lang of langs) {
    const snapshot = translationSnapshotOf(card, lang);
    translations[lang] = { name: snapshot.name, text: snapshot.text ?? "" };
  }
  return {
    success: true,
    value: {
      game: { id: game.id, name: game.name, slug: game.slug ?? game.id },
      card: { id: card.id, name: card.name, lang: card.lang ?? "en", snapshot: cardSnapshotOf(card), translations },
      langs,
      locked,
      mineOpen,
      direct: context.admin || context.trust.trusted,
      suspended: context.suspended,
    },
  };
}

export async function submitCardEdit(input: {
  gameId: string;
  cardId: string;
  snapshot: ProductSnapshot;
  source: string;
  message?: string;
}): Promise<ActionResult<ProposeOutcome>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous pour proposer une modification." };
  const result = await proposeCardEdit(userId, input);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

export async function submitCardTranslation(input: {
  gameId: string;
  cardId: string;
  lang: string;
  name?: string;
  text?: string;
  source: string;
  message?: string;
}): Promise<ActionResult<ProposeOutcome>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous pour proposer une traduction." };
  const result = await proposeCardTranslation(userId, input);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

export type CardProposalForEdit = {
  kind: "card.edit" | "card.translation" | "errata";
  context?: CardProposalContext;
  lang?: string;
  snapshot?: ProductSnapshot;
  translation?: { name: string; text: string };
  errata?: { cardIds: string[]; type: ErrataKind; details: string; originalLang: string; errataDate: string; source?: string };
  source: string;
  message?: string;
};

/** Une proposition de carte, de traduction ou d'errata, telle que son auteur la corrige. */
export async function getCardProposalForEdit(proposalId: string): Promise<ActionResult<CardProposalForEdit>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous." };
  const proposal = await getProposal(proposalId);
  if (!proposal || proposal.authorId !== userId) return { success: false, error: "Proposition introuvable." };
  const base = { source: proposal.source === "—" ? "" : proposal.source, message: proposal.message };

  if (proposal.kind === "errata") {
    const errata = readErrataChanges(proposal.changes);
    if (!errata) return { success: false, error: "Proposition illisible." };
    return {
      success: true,
      value: {
        kind: "errata",
        errata: { ...errata, errataDate: errata.errataDate.toISOString().slice(0, 10) },
        ...base,
      },
    };
  }
  if (proposal.kind !== "card.edit" && proposal.kind !== "card.translation") {
    return { success: false, error: "Ce n'est pas une proposition de carte." };
  }
  const context = await getCardProposalContext(proposal.gameId.toHexString(), proposal.target.cardId ?? "");
  if (!context.success) return context;
  const ctx = { ...context.value, mineOpen: {} };
  if (proposal.kind === "card.edit") {
    return { success: true, value: { kind: "card.edit", context: ctx, snapshot: applyChanges(ctx.card.snapshot, proposal.changes), ...base } };
  }
  const lang = proposal.target.lang ?? "";
  const current = ctx.card.translations[lang] ?? { name: "", text: "" };
  const proposed = applyChanges({ name: current.name, kind: "", text: current.text, attributes: {} }, proposal.changes);
  return {
    success: true,
    value: { kind: "card.translation", context: ctx, lang, translation: { name: proposed.name, text: proposed.text ?? "" }, ...base },
  };
}

export async function updateCardProposal(
  proposalId: string,
  input: Omit<ResubmitInput, "errata"> & {
    errata?: { cardIds: string[]; type: ErrataKind; details: string; originalLang: string; errataDate: string; source?: string };
  }
): Promise<ActionResult<{ id: string }>> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "Connectez-vous." };
  const result = await resubmitProposal(userId, proposalId, {
    ...input,
    errata: input.errata ? { ...input.errata, errataDate: new Date(`${input.errata.errataDate}T00:00:00.000Z`) } : undefined,
  });
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

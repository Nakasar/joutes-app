"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ObjectId } from "mongodb";
import { auth } from "@/lib/auth.ts";
import { getGameBySlugOrId } from "@/lib/db/games.ts";
import { getGameProduct, getGameProductAttributeFields } from "@/lib/db/products.ts";
import { getProposal, openProposalsOnProduct } from "@/lib/db/contribution-proposals.ts";
import { productProfileOf } from "@/lib/products/profile.ts";
import {
  getContributorContext,
  proposeProduct,
  resubmitProposal,
  reviewProposal,
  revertProposal,
  snapshotOf,
  withdrawProposal,
  type ProposeOutcome,
  type ReviewOutcome,
} from "@/lib/contributions/service.ts";
import { applyChanges, type ProductSnapshot, type ReviewVerdict } from "@/lib/contributions/proposals.ts";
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

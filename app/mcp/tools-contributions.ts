import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { ObjectId } from "mongodb";
import { z } from "zod";

import { locales } from "@/i18n/config";
import db from "@/lib/mongodb";
import { escapeRegex } from "@/lib/utils/regex";
import { PRODUCT_KIND_KEYS } from "@/lib/constants/product-kinds";
import { getGameProduct, searchGameProducts } from "@/lib/db/products";
import { getGameCard } from "@/lib/db/cards";
import { getGameSummariesByIds } from "@/lib/db/games";
import {
  contributorPosition,
  countAuthorProposalsByStatus,
  getProposal,
  listProposals,
  type ProposalDoc,
} from "@/lib/db/contribution-proposals";
import {
  cardSnapshotOf,
  expireOverdue,
  getContributorContext,
  proposeCardEdit,
  proposeCardTranslation,
  proposeProduct,
  reviewProposal,
  snapshotOf,
} from "@/lib/contributions/service";
import { getPeople } from "@/lib/contributions/view";
import {
  CHOSEN_REJECT_REASONS,
  PAGE_SIZES,
  PROPOSAL_GROUPS,
  PROPOSAL_STATUSES,
  decodeProposalCursor,
  encodeProposalCursor,
  isProposalGroup,
  type FieldValue,
  type ProductSnapshot,
} from "@/lib/contributions/proposals";
import { RANK_LABELS_FR, TRUST_MIN_ACCOUNT_DAYS, TRUST_MIN_RANK, TRUST_MIN_RATE, rankProgress } from "@/lib/contributions/reputation";
import { describeOutcome, describeProposal, describeProposalLine, describeStanding, type McpProposal } from "@/lib/mcp/contributions";
import { linkLine, mcpLinks } from "@/lib/mcp/links";
import { registerJoutesTool, userIdFrom, type ToolResult } from "./tool-policy";
import { errorResult, resolveGame, textResult, withToolLogging } from "./tools";

/*
 * Les contributions au catalogue depuis un assistant : proposer un produit, une
 * correction de produit ou de carte, une traduction ; suivre ses propositions
 * et sa Réputation ; relire celles des autres. Tout passe par
 * `lib/contributions/service.ts`, qui vérifie rang, confiance et suspension
 * comme sur le site.
 */

const attributeValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);

async function toMcpProposals(docs: ProposalDoc[], withAuthor = false): Promise<McpProposal[]> {
  const [games, people] = await Promise.all([
    getGameSummariesByIds([...new Set(docs.map((doc) => doc.gameId.toHexString()))]),
    withAuthor ? getPeople(docs.map((doc) => doc.authorId)) : Promise.resolve(new Map()),
  ]);
  const names = new Map(games.map((game) => [game.id, game.name]));
  return docs.map((doc) => {
    const author = people.get(doc.authorId);
    return {
      id: doc._id.toHexString(),
      kind: doc.kind,
      status: doc.status,
      gameName: names.get(doc.gameId.toHexString()) ?? "—",
      targetName: doc.target.name,
      lang: doc.target.lang,
      changes: doc.changes,
      source: doc.source,
      message: doc.message,
      score: doc.score,
      points: doc.points,
      createdAt: doc.createdAt,
      decision: doc.decision,
      author: author ? { name: author.tag, rank: author.rank } : undefined,
    };
  });
}

/** Une carte d'un jeu par identifiant, ou par nom exact. */
async function resolveCardId(gameId: ObjectId, cardId?: string, cardName?: string): Promise<{ id: string } | { error: ToolResult }> {
  if (cardId) return { id: cardId };
  if (!cardName?.trim()) return { error: errorResult("Indiquez la carte : cardId ou cardName.") };
  const card = await db
    .collection<{ id: string }>("cards")
    .findOne({ gameId, name: { $regex: `^${escapeRegex(cardName.trim())}$`, $options: "i" } }, { projection: { id: 1 }, sort: { setCode: 1, collectorNumber: 1 } });
  return card ? { id: card.id } : { error: errorResult(`Carte « ${cardName} » introuvable dans ce jeu.`) };
}

/** Un produit d'un jeu par identifiant, ou par nom (un seul résultat attendu). */
async function resolveProductId(gameId: ObjectId, productId?: string, productName?: string): Promise<{ id: string } | { error: ToolResult }> {
  if (productId) return { id: productId };
  if (!productName?.trim()) return { error: errorResult("Indiquez le produit : productId ou productName.") };
  const found = await searchGameProducts(gameId, productName, { limit: 6 });
  const exact = found.filter((product) => product.name.toLowerCase() === productName.trim().toLowerCase());
  if (exact.length === 1) return { id: exact[0].id };
  if (found.length === 1) return { id: found[0].id };
  if (found.length === 0) return { error: errorResult(`Produit « ${productName} » introuvable. Pour l'ajouter au catalogue : contribute_product_create.`) };
  return { error: errorResult(`Plusieurs produits correspondent : ${found.map((product) => `${product.name} (${product.id})`).join(" ; ")}. Précisez productId.`) };
}

/** Applique des changements partiels (`null` vide un attribut) à une fiche. */
function patchSnapshot(
  current: ProductSnapshot,
  patch: { name?: string; kind?: string; setCode?: string; image?: string; text?: string; attributes?: Record<string, FieldValue | null> }
): ProductSnapshot {
  const next: ProductSnapshot = { ...current, attributes: { ...current.attributes } };
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.kind !== undefined) next.kind = patch.kind;
  if (patch.setCode !== undefined) next.setCode = patch.setCode || undefined;
  if (patch.image !== undefined) next.image = patch.image || undefined;
  if (patch.text !== undefined) next.text = patch.text;
  for (const [key, value] of Object.entries(patch.attributes ?? {})) {
    if (value === null) delete next.attributes[key];
    else next.attributes[key] = value;
  }
  return next;
}

function outcomeResult(result: { ok: true; value: Parameters<typeof describeOutcome>[0] } | { ok: false; error: string }): ToolResult {
  if (!result.ok) return errorResult(result.error);
  return textResult(describeOutcome(result.value) + linkLine(mcpLinks.myContributions()));
}

async function handleProductCreate(
  args: {
    gameName: string;
    name: string;
    kind: string;
    setCode?: string;
    image?: string;
    attributes?: Record<string, FieldValue>;
    source: string;
    message?: string;
    addToCollection?: boolean;
  },
  extra: ServerContext
): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  const game = await resolveGame(args.gameName);
  if (!game) return errorResult(`Jeu « ${args.gameName} » introuvable.`);
  const result = await proposeProduct(userId, {
    gameId: game._id.toString(),
    snapshot: { name: args.name, kind: args.kind, setCode: args.setCode, image: args.image, attributes: args.attributes ?? {} },
    source: args.source,
    message: args.message,
    addToCollection: args.addToCollection,
  });
  return outcomeResult(result);
}

async function handleProductEdit(
  args: {
    gameName: string;
    productId?: string;
    productName?: string;
    name?: string;
    kind?: string;
    setCode?: string;
    image?: string;
    attributes?: Record<string, FieldValue | null>;
    source: string;
    message?: string;
  },
  extra: ServerContext
): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  const game = await resolveGame(args.gameName);
  if (!game) return errorResult(`Jeu « ${args.gameName} » introuvable.`);
  const resolved = await resolveProductId(game._id, args.productId, args.productName);
  if ("error" in resolved) return resolved.error;
  const product = await getGameProduct(game._id, resolved.id);
  if (!product) return errorResult("Cette fiche n'existe pas.");
  const result = await proposeProduct(userId, {
    gameId: game._id.toString(),
    productId: product.id,
    snapshot: patchSnapshot(snapshotOf(product), args),
    source: args.source,
    message: args.message,
  });
  return outcomeResult(result);
}

async function handleCardEdit(
  args: {
    gameName: string;
    cardId?: string;
    cardName?: string;
    name?: string;
    text?: string;
    attributes?: Record<string, FieldValue | null>;
    source: string;
    message?: string;
  },
  extra: ServerContext
): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  const game = await resolveGame(args.gameName);
  if (!game) return errorResult(`Jeu « ${args.gameName} » introuvable.`);
  const resolved = await resolveCardId(game._id, args.cardId, args.cardName);
  if ("error" in resolved) return resolved.error;
  const card = await getGameCard(game._id, resolved.id);
  if (!card) return errorResult("Cette carte n'existe pas.");
  const unknown = Object.keys(args.attributes ?? {}).filter((key) => !(key in card.attributes));
  if (unknown.length > 0) {
    return errorResult(`Propriétés inconnues sur cette carte : ${unknown.join(", ")}. Propriétés modifiables : ${Object.keys(cardSnapshotOf(card).attributes).join(", ") || "aucune"}.`);
  }
  const result = await proposeCardEdit(userId, {
    gameId: game._id.toString(),
    cardId: card.id,
    snapshot: patchSnapshot(cardSnapshotOf(card), args),
    source: args.source,
    message: args.message,
  });
  return outcomeResult(result);
}

async function handleCardTranslation(
  args: { gameName: string; cardId?: string; cardName?: string; lang: string; name?: string; text?: string; source: string; message?: string },
  extra: ServerContext
): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  const game = await resolveGame(args.gameName);
  if (!game) return errorResult(`Jeu « ${args.gameName} » introuvable.`);
  const resolved = await resolveCardId(game._id, args.cardId, args.cardName);
  if ("error" in resolved) return resolved.error;
  const result = await proposeCardTranslation(userId, {
    gameId: game._id.toString(),
    cardId: resolved.id,
    lang: args.lang,
    name: args.name,
    text: args.text,
    source: args.source,
    message: args.message,
  });
  return outcomeResult(result);
}

async function handleListMine(args: { status?: string; cursor?: string; limit: number }, extra: ServerContext): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  await expireOverdue();
  const statuses = args.status && (PROPOSAL_STATUSES as readonly string[]).includes(args.status) ? [args.status as (typeof PROPOSAL_STATUSES)[number]] : undefined;
  const page = await listProposals({ authorId: userId, statuses }, { limit: args.limit, after: decodeProposalCursor(args.cursor) });
  if (page.items.length === 0) {
    return textResult(args.cursor ? "Plus aucune proposition." : "Aucune proposition pour l'instant." + linkLine(mcpLinks.myContributions()));
  }
  const items = await toMcpProposals(page.items);
  return textResult(
    `Vos propositions, les plus récentes d'abord :\n\n${items.map(describeProposalLine).join("\n")}` +
      (page.next ? `\n\nSuite : cursor « ${encodeProposalCursor(page.next)} ».` : "") +
      linkLine(mcpLinks.myContributions())
  );
}

async function handleStanding(_args: Record<string, never>, extra: ServerContext): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  const context = await getContributorContext(userId);
  if (!context) return errorResult("Compte introuvable.");
  const progress = rankProgress(context.summary.reputation);
  const checks = context.trust.checks;
  const missing = [
    !checks.rank && `atteindre ${RANK_LABELS_FR[TRUST_MIN_RANK]}`,
    !checks.accountAge && `compte de ${TRUST_MIN_ACCOUNT_DAYS} jours`,
    !checks.rateOk && `${Math.round(TRUST_MIN_RATE * 100)} % de publications sur les 20 dernières décisions`,
    !checks.recentFailuresOk && "pas plus d'un refus ou d'une annulation en 30 jours",
    checks.revokedByAdmin && "confiance retirée par un admin",
  ].filter((item): item is string => Boolean(item));
  const [counts, position] = await Promise.all([
    countAuthorProposalsByStatus(userId),
    context.summary.reputation > 0 ? contributorPosition(context.summary.reputation) : Promise.resolve(null),
  ]);
  return textResult(
    describeStanding({
      reputation: context.summary.reputation,
      rank: context.rank,
      next: progress.next,
      toNext: progress.toNext,
      published: context.summary.published,
      reviews: context.summary.reviews,
      trusted: context.trust.trusted,
      trustMissing: missing,
      suspendedUntil: context.suspended ? context.summary.suspendedUntil : undefined,
      rights: context.rights,
      admin: context.admin,
      counts,
      position,
    }) + linkLine(mcpLinks.myContributions())
  );
}

async function handleListToReview(
  args: { gameName?: string; type?: string; cursor?: string; limit: number },
  extra: ServerContext
): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  const context = await getContributorContext(userId);
  if (!context) return errorResult("Compte introuvable.");
  if (!context.rights.review) return errorResult(`La relecture s'ouvre au rang Écuyer (50 Réputation) ; vous en avez ${context.summary.reputation}.`);
  await expireOverdue();
  let gameId: ObjectId | undefined;
  if (args.gameName) {
    const game = await resolveGame(args.gameName);
    if (!game) return errorResult(`Jeu « ${args.gameName} » introuvable.`);
    gameId = game._id;
  }
  const page = await listProposals(
    { reviewerId: userId, statuses: ["pending"], gameId, group: isProposalGroup(args.type) ? args.type : undefined },
    { limit: args.limit, order: "asc", after: decodeProposalCursor(args.cursor) }
  );
  if (page.items.length === 0) return textResult("Rien à relire pour le moment.");
  const items = await toMcpProposals(page.items, true);
  return textResult(
    `Propositions à relire, les plus anciennes d'abord :\n\n${items.map((item) => describeProposal(item)).join("\n\n---\n\n")}` +
      (page.next ? `\n\nSuite : cursor « ${encodeProposalCursor(page.next)} ».` : "") +
      "\n\nDonner un avis : review_contribution avec l'id."
  );
}

async function handleReview(
  args: { proposalId: string; verdict?: "approve" | "changes" | "reject"; reason?: string; message?: string },
  extra: ServerContext
): Promise<ToolResult> {
  const userId = userIdFrom(extra)!;
  if (!args.verdict) {
    const proposal = await getProposal(args.proposalId);
    if (!proposal) return errorResult("Proposition introuvable.");
    const [item] = await toMcpProposals([proposal], true);
    return textResult(describeProposal(item) + linkLine(mcpLinks.reviewProposal(args.proposalId)));
  }
  const result = await reviewProposal(userId, args.proposalId, { verdict: args.verdict, reason: args.reason, message: args.message });
  if (!result.ok) return errorResult(result.error);
  const { status, score } = result.value;
  const text =
    status === "published"
      ? "Avis enregistré : la proposition est publiée."
      : status === "rejected"
        ? "Avis enregistré : la proposition est refusée."
        : status === "changesRequested"
          ? "Proposition renvoyée à son auteur avec votre message."
          : `Avis enregistré : ${score.for} pour, ${score.against} contre (seuil 3).${result.value.disputed ? " Avis partagés : un admin tranchera." : ""}${result.value.waitingKnight ? " Il manque l'avis favorable d'un Chevalier." : ""}`;
  return textResult(text + linkLine(mcpLinks.reviewProposal(args.proposalId)));
}

const sourceShape = {
  source: z.string().describe("Votre source : livre ou carte en main, page de l'éditeur, boutique… (obligatoire)"),
  message: z.string().optional().describe("Message aux relecteurs"),
};

export function registerContributionTools(server: McpServer) {
  registerJoutesTool(server, "contribute_product_create", {
    title: "Propose a product",
    description:
      "Proposer un nouveau produit au catalogue d'un jeu (boîte, livre, figurine…). Toujours relu par la communauté avant publication ; +10 Réputation une fois publié.",
    inputSchema: {
      gameName: z.string().describe("Nom ou slug du jeu"),
      name: z.string(),
      kind: z.enum(PRODUCT_KIND_KEYS as [string, ...string[]]).describe("Type de produit"),
      setCode: z.string().optional().describe("Gamme ou extension"),
      image: z.string().optional().describe("URL https de la couverture"),
      attributes: z.record(z.string(), attributeValue).optional().describe("Attributs du produit : isbn, ean, language, publisher, releaseDate, pages, authors…"),
      ...sourceShape,
      addToCollection: z.boolean().optional().describe("L'ajouter à sa collection une fois publié"),
    },
  }, withToolLogging("contribute_product_create", handleProductCreate));

  registerJoutesTool(server, "contribute_product_edit", {
    title: "Propose a product correction",
    description:
      "Proposer une correction d'un produit du catalogue : seuls les champs fournis changent (null vide un attribut). Relue par la communauté, publiée tout de suite pour un contributeur en confiance. +3 Réputation (+2 pour une couverture ou un code-barres seuls).",
    inputSchema: {
      gameName: z.string().describe("Nom ou slug du jeu"),
      productId: z.string().optional(),
      productName: z.string().optional().describe("Nom du produit, si l'id n'est pas connu"),
      name: z.string().optional(),
      kind: z.enum(PRODUCT_KIND_KEYS as [string, ...string[]]).optional(),
      setCode: z.string().optional(),
      image: z.string().optional().describe("URL https de la couverture"),
      attributes: z.record(z.string(), attributeValue.nullable()).optional(),
      ...sourceShape,
    },
  }, withToolLogging("contribute_product_edit", handleProductEdit));

  registerJoutesTool(server, "contribute_card_edit", {
    title: "Propose a card correction",
    description:
      "Proposer une correction d'une carte : nom, texte, ou propriétés déjà présentes sur la fiche (null en vide une). Relue par la communauté, publiée tout de suite pour un contributeur en confiance. +3 Réputation.",
    inputSchema: {
      gameName: z.string().describe("Nom ou slug du jeu"),
      cardId: z.string().optional(),
      cardName: z.string().optional().describe("Nom exact de la carte, si l'id n'est pas connu"),
      name: z.string().optional(),
      text: z.string().optional().describe("Texte complet de la carte"),
      attributes: z.record(z.string(), attributeValue.nullable()).optional(),
      ...sourceShape,
    },
  }, withToolLogging("contribute_card_edit", handleCardEdit));

  registerJoutesTool(server, "contribute_card_translation", {
    title: "Propose a card translation",
    description:
      "Proposer la traduction du nom et du texte d'une carte dans une langue du site. Relue par la communauté, publiée tout de suite pour un contributeur en confiance. +2 Réputation.",
    inputSchema: {
      gameName: z.string().describe("Nom ou slug du jeu"),
      cardId: z.string().optional(),
      cardName: z.string().optional().describe("Nom exact de la carte, si l'id n'est pas connu"),
      lang: z.enum(locales),
      name: z.string().optional().describe("Nom traduit"),
      text: z.string().optional().describe("Texte traduit"),
      ...sourceShape,
    },
  }, withToolLogging("contribute_card_translation", handleCardTranslation));

  registerJoutesTool(server, "list_my_contributions", {
    title: "List my contributions",
    description: "Vos propositions au catalogue, les plus récentes d'abord : type, fiche, statut, points, et ce que demande un relecteur.",
    inputSchema: {
      status: z.enum(PROPOSAL_STATUSES).optional(),
      cursor: z.string().optional().describe("Curseur rendu par la page précédente"),
      limit: z.number().int().min(1).max(50).default(PAGE_SIZES.mine),
    },
  }, withToolLogging("list_my_contributions", handleListMine));

  registerJoutesTool(server, "my_contributor_standing", {
    title: "My contributor standing",
    description: "Votre situation de contributeur : rang, Réputation et rang suivant, place au classement, confiance (et ce qui manque), droits de relecture, propositions par statut.",
    inputSchema: {},
  }, withToolLogging("my_contributor_standing", handleStanding));

  registerJoutesTool(server, "list_contributions_to_review", {
    title: "List contributions to review",
    description: "Les propositions qui attendent votre avis (dès le rang Écuyer), les plus anciennes d'abord, avec chaque champ avant et après.",
    inputSchema: {
      gameName: z.string().optional(),
      type: z.enum(Object.keys(PROPOSAL_GROUPS) as [string, ...string[]]).optional().describe("create, edit, cover, code, card, translation, errata"),
      cursor: z.string().optional(),
      limit: z.number().int().min(1).max(20).default(5),
    },
  }, withToolLogging("list_contributions_to_review", handleListToReview));

  registerJoutesTool(server, "review_contribution", {
    title: "Review a contribution",
    description:
      "Relire une proposition : sans verdict, la montre en détail ; avec, donne votre avis (approve, changes dès Chevalier avec un message, reject avec un motif). +1 Réputation si la décision finale va dans votre sens.",
    inputSchema: {
      proposalId: z.string(),
      verdict: z.enum(["approve", "changes", "reject"]).optional(),
      reason: z.enum(CHOSEN_REJECT_REASONS as [string, ...string[]]).optional().describe("Motif d'un refus"),
      message: z.string().optional().describe("Message à l'auteur (obligatoire pour changes)"),
    },
  }, withToolLogging("review_contribution", handleReview));
}

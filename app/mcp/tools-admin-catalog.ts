import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { put } from "@vercel/blob";
import { ObjectId } from "mongodb";
import { z } from "zod";

import {
  createGameAs,
  setGameBoosterTypesAs,
  setGameDeckBuilderAs,
  setGameLanguagesAs,
  updateGameAs,
  updateGameFeaturesAs,
  updateGameLinksAs,
} from "@/lib/admin/games";
import { createGameProductAs, deleteGameProductAs, setCurrentProductEditionAs, updateGameProductAs } from "@/lib/admin/products";
import { addPrintingToGameCardsAs, createGameCardAs, reindexGameCardsAs, updateGameCardAs } from "@/lib/admin/cards";
import { getGameCard, type CardAttributeValue } from "@/lib/db/cards";
import { getGameProduct, getRecentGameProducts, searchGameProducts } from "@/lib/db/products";
import { GAME_FEATURE_KEYS, GAME_FEATURES } from "@/lib/constants/game-features";
import { GAME_LINK_KEYS } from "@/lib/constants/game-links";
import { GAME_TYPES } from "@/lib/constants/game-types";
import { PRODUCT_KIND_KEYS, PRODUCT_KINDS } from "@/lib/constants/product-kinds";
import { PRODUCT_EDITION_ATTRIBUTE } from "@/lib/constants/product-editions";
import { CARD_LANGUAGES } from "@/lib/constants/card-languages";
import { DECK_ZONE_KEYS } from "@/lib/decks/zones";
import { cardAttributeValueSchema } from "@/lib/schemas/card.schema";
import { currentProductEditionSchema, gameTypeSchema } from "@/lib/schemas/game.schema";
import { describeCurrentEdition, describeProduct, describeProductLine, keepOrClear, mergeAttributes, mergeFeatureFlags } from "@/lib/mcp/admin";
import { linkLine, mcpLinks } from "@/lib/mcp/links";
import { STILL_IMAGE_KINDS } from "@/lib/media/image-upload";
import { IMAGE_EXTENSIONS, readImageSource } from "@/lib/media/remote-image";
import type { Game } from "@/lib/types/Game";
import { registerJoutesTool, type ToolResult } from "./tool-policy";
import { errorResult, textResult, withToolLogging } from "./tools";
import { adminIdFrom, failure, invalidateGamesCache, resolveAdminGame } from "./admin-shared";

/*
 * Outils d'administration du catalogue : jeux, produits, cartes.
 *
 * Ils passent par les mêmes fonctions que les écrans `/admin/games`,
 * `/admin/products` et `/admin/cards` (`lib/admin/*.ts`) : mêmes contrôles,
 * mêmes messages, mêmes pages rafraîchies. Ce qu'ils ajoutent, c'est la
 * modification **partielle** : l'écran renvoie la fiche entière, l'assistant
 * ne donne que ce qui change, et le reste est relu en base.
 */

const gameRef = z.string().describe("Le jeu : son nom, son slug ou son identifiant.");

const featuresShape = z
  .object(Object.fromEntries(GAME_FEATURE_KEYS.map((key) => [key, z.boolean().optional()])))
  .describe(
    `Fonctionnalités à activer (true) ou couper (false) ; celles qu'on ne nomme pas restent telles quelles. Clés : ${GAME_FEATURE_KEYS.map((key) => `${key} (${GAME_FEATURES[key].label})`).join(", ")}.`,
  );

const attributesShape = z
  .record(z.string(), cardAttributeValueSchema)
  .describe("Attributs propres au jeu (texte, nombre, booléen ou liste de textes), par clé.");

const gameSlug = (game: Game) => game.slug ?? game.id;

// --- Jeux --------------------------------------------------------------------

async function handleCreateGame(args: {
  name: string;
  slug?: string;
  type: z.infer<typeof gameTypeSchema>;
  description: string;
  icon?: string;
  banner?: string;
  features?: Record<string, boolean | undefined>;
}): Promise<ToolResult> {
  const result = await createGameAs({ ...args, features: args.features as Game["features"] });
  if (!result.success || !("game" in result) || !result.game) {
    return errorResult(("error" in result && result.error) || "Le jeu n'a pas pu être créé.");
  }
  invalidateGamesCache();
  const game = result.game;
  return textResult(
    `Jeu « ${game.name} » créé (id \`${game.id}\`, slug \`${game.slug ?? "—"}\`, type ${GAME_TYPES[game.type]}).` +
      " Ses fonctionnalités, liens, langues et types de boosters se règlent avec admin_update_game." +
      linkLine(mcpLinks.adminGame(gameSlug(game))),
  );
}

async function handleUpdateGame(args: {
  game: string;
  name?: string;
  slug?: string;
  type?: z.infer<typeof gameTypeSchema>;
  description?: string;
  icon?: string;
  banner?: string;
  features?: Record<string, boolean | undefined>;
  links?: Record<string, string | undefined>;
  languages?: string[] | null;
  boosterTypes?: { key: string; label?: string }[] | null;
  deckBuilder?: unknown;
  currentProductEdition?: string | null;
}): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const done: string[] = [];

  const identity = { name: args.name, slug: args.slug, type: args.type, description: args.description, icon: args.icon, banner: args.banner };
  if (Object.values(identity).some((value) => value !== undefined)) {
    // L'écran envoie la fiche entière : ce qui n'est pas donné est relu.
    const result = await updateGameAs(game.id, {
      // `|| undefined` : un champ jamais rempli peut valoir `null` en base,
      // que le schéma de la fiche refuserait.
      name: args.name ?? game.name,
      slug: args.slug ?? (game.slug || undefined),
      type: args.type ?? game.type,
      description: args.description ?? game.description,
      icon: args.icon ?? (game.icon || undefined),
      banner: args.banner ?? (game.banner || game.images?.banner || undefined),
    });
    const error = failure(result, "La fiche du jeu n'a pas pu être modifiée.");
    if (error) return error;
    done.push("identité");
  }

  const steps: [string, unknown, () => Promise<{ success: boolean; error?: string }>][] = [
    // L'écran envoie toutes les cases : une clé absente y vaut « décochée ».
    ["fonctionnalités", args.features, () => updateGameFeaturesAs(game.id, mergeFeatureFlags(GAME_FEATURE_KEYS, game.features, args.features))],
    ["liens", args.links, () => updateGameLinksAs(game.id, args.links)],
    ["langues", args.languages, () => setGameLanguagesAs(game.id, args.languages)],
    ["types de boosters", args.boosterTypes, () => setGameBoosterTypesAs(game.id, args.boosterTypes)],
    ["deck builder", args.deckBuilder, () => setGameDeckBuilderAs(game.id, args.deckBuilder)],
    // `null` ou vide : le jeu n'a pas d'éditions, les catalogues montrent tout.
    ["édition en cours", args.currentProductEdition, () => setCurrentProductEditionAs(game.id, args.currentProductEdition ?? "")],
  ];
  for (const [label, value, run] of steps) {
    if (value === undefined) continue;
    const result = await run();
    if (!result.success) {
      if (done.length > 0) invalidateGamesCache();
      const already = done.length > 0 ? ` (déjà enregistré : ${done.join(", ")})` : "";
      return errorResult(`${label} : ${result.error ?? "échec de l'enregistrement"}${already}.`);
    }
    done.push(label);
  }

  if (done.length === 0) {
    return errorResult("Rien à modifier : donnez au moins un champ.");
  }
  invalidateGamesCache();
  const slug = args.slug ?? gameSlug(game);
  return textResult(`« ${args.name ?? game.name} » mis à jour : ${done.join(", ")}.` + linkLine(mcpLinks.adminGame(slug)));
}

// Le même plafond que le dépôt d'images de l'écran (`/api/upload`).
const GAME_IMAGE_MAX_MEGABYTES = 5;
const GAME_IMAGE_LABELS = { banner: "bannière", icon: "icône" } as const;

/**
 * Dépose une image dans le stockage de Joutes et l'attache au jeu, comme le
 * bouton « Déposer » du panneau « Configurer le jeu » suivi d'un
 * enregistrement. L'assistant n'a pas de fichier à envoyer : il donne une
 * adresse que le serveur télécharge, ou le contenu en base64.
 */
async function handleSetGameImage(args: {
  game: string;
  kind: keyof typeof GAME_IMAGE_LABELS;
  url?: string;
  data?: string;
}): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;

  const image = await readImageSource(
    { url: args.url, data: args.data },
    { kinds: STILL_IMAGE_KINDS, maxMegabytes: GAME_IMAGE_MAX_MEGABYTES },
  );
  if ("error" in image) return errorResult(image.error);

  const slug = gameSlug(game);
  let blobUrl: string;
  try {
    const blob = await put(`games/${slug}/${args.kind}.${IMAGE_EXTENSIONS[image.kind]}`, Buffer.from(image.bytes), {
      access: "public",
      addRandomSuffix: true,
      contentType: image.contentType,
    });
    blobUrl = blob.url;
  } catch (error) {
    console.error("Dépôt de l'image d'un jeu impossible :", error);
    return errorResult("L'image n'a pas pu être déposée dans le stockage.");
  }

  const result = await updateGameAs(game.id, {
    name: game.name,
    slug: game.slug || undefined,
    type: game.type,
    description: game.description,
    icon: args.kind === "icon" ? blobUrl : game.icon || undefined,
    banner: args.kind === "banner" ? blobUrl : game.banner || game.images?.banner || undefined,
  });
  const error = failure(result, "La fiche du jeu n'a pas pu être modifiée.");
  if (error) return error;
  invalidateGamesCache();

  const size = (image.bytes.length / (1024 * 1024)).toFixed(1).replace(".", ",");
  return textResult(
    `${GAME_IMAGE_LABELS[args.kind][0].toUpperCase()}${GAME_IMAGE_LABELS[args.kind].slice(1)} de « ${game.name} » déposée (${image.kind.toUpperCase()}, ${size} Mo) : ${blobUrl}` +
      linkLine(mcpLinks.game(slug)),
  );
}

// --- Produits ----------------------------------------------------------------

const kindLabel = (kind: string) => PRODUCT_KINDS[kind as keyof typeof PRODUCT_KINDS] ?? kind;

async function handleListProducts(args: { game: string; query?: string; productId?: string; limit: number }): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const gameObjId = new ObjectId(game.id);

  if (args.productId) {
    const product = await getGameProduct(gameObjId, args.productId);
    if (!product) return errorResult(`Aucun produit « ${args.productId} » dans ${game.name}.`);
    return textResult(
      describeProduct({ ...product, contentsCount: product.contents.length }, kindLabel(product.kind)) +
        linkLine(mcpLinks.adminProduct(game.id, product.id)),
    );
  }

  const query = args.query?.trim();
  const products = query
    ? await searchGameProducts(gameObjId, query, { limit: args.limit })
    : await getRecentGameProducts(gameObjId, args.limit);
  if (products.length === 0) {
    return textResult(query ? `Aucun produit de ${game.name} ne correspond à « ${query} ».` : `${game.name} n'a encore aucun produit.`);
  }
  return textResult(
    `${products.length} produit(s) de ${game.name}${query ? ` pour « ${query} »` : ", les derniers modifiés"} :\n\n` +
      products.map((product) => describeProductLine(product, kindLabel(product.kind))).join("\n") +
      "\n\nDétail d'un produit : admin_list_products avec productId." +
      `\n${describeCurrentEdition(game.currentProductEdition)}` +
      linkLine(mcpLinks.adminProduct(game.id)),
  );
}

const productContentsShape = z
  .array(z.object({ productId: z.string(), quantity: z.number().int().min(1).max(99) }))
  .describe("Ce que contient le produit (coffret, lot) : identifiants d'autres produits du même jeu et quantités. Un produit contenu ne peut pas lui-même en contenir.");

async function handleCreateProduct(
  args: {
    game: string;
    id: string;
    name: string;
    kind: string;
    image?: string;
    setCode?: string;
    contents?: { productId: string; quantity: number }[];
    attributes?: Record<string, CardAttributeValue>;
  },
  ctx: ServerContext,
): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const result = await createGameProductAs(adminIdFrom(ctx), game.id, {
    id: args.id,
    name: args.name,
    kind: args.kind,
    image: args.image,
    setCode: args.setCode,
    contents: args.contents,
    attributes: args.attributes,
  });
  const error = failure(result, "Le produit n'a pas pu être créé.");
  if (error) return error;
  return textResult(`Produit « ${args.name} » (\`${args.id}\`) ajouté au catalogue de ${game.name}.` + linkLine(mcpLinks.adminProduct(game.id, args.id)));
}

async function handleUpdateProduct(
  args: {
    game: string;
    productId: string;
    name?: string;
    kind?: string;
    image?: string | null;
    setCode?: string | null;
    contents?: { productId: string; quantity: number }[];
    attributes?: Record<string, CardAttributeValue>;
    removeAttributes?: string[];
  },
  ctx: ServerContext,
): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const existing = await getGameProduct(new ObjectId(game.id), args.productId);
  if (!existing) return errorResult(`Aucun produit « ${args.productId} » dans ${game.name}.`);

  const result = await updateGameProductAs(adminIdFrom(ctx), game.id, existing.id, {
    name: args.name ?? existing.name,
    kind: args.kind ?? existing.kind,
    image: keepOrClear(args.image, existing.image),
    setCode: keepOrClear(args.setCode, existing.setCode),
    contents: args.contents ?? existing.contents,
    attributes: mergeAttributes(existing.attributes, args.attributes, args.removeAttributes),
  });
  const error = failure(result, "Le produit n'a pas pu être modifié.");
  if (error) return error;
  return textResult(`Produit « ${args.name ?? existing.name} » (\`${existing.id}\`) modifié.` + linkLine(mcpLinks.adminProduct(game.id, existing.id)));
}

async function handleDeleteProduct(args: { game: string; productId: string }): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const result = await deleteGameProductAs(game.id, args.productId);
  const error = failure(result, "Le produit n'a pas pu être supprimé.");
  if (error) return error;
  return textResult(`Produit \`${args.productId}\` retiré du catalogue de ${game.name}.` + linkLine(mcpLinks.adminProduct(game.id)));
}

// --- Cartes ------------------------------------------------------------------

const printingShape = z.object({
  id: z.string().optional().describe("Identifiant de la variante (minuscules, chiffres, « - ») ; déduit du nom s'il manque."),
  name: z.string().describe("Nom de la variante : « Foil », « Alternate Art »…"),
  foil: z.boolean().optional(),
  image: z.string().optional(),
  setCode: z.string().optional().describe("Avec collectorNumber : l'impression a ses propres prix."),
  collectorNumber: z.string().optional(),
});

type CardArgs = {
  name?: string;
  setCode?: string;
  collectorNumber?: string;
  lang?: string;
  image?: string | null;
  text?: string | null;
  foil?: boolean;
  printings?: z.infer<typeof printingShape>[];
  attributes?: Record<string, CardAttributeValue>;
};

function cardWarning(result: { warning?: string }): string {
  return result.warning ? `\n\nAttention : ${result.warning}` : "";
}

async function handleCreateCard(args: CardArgs & { game: string; id: string; name: string; setCode: string; collectorNumber: string; lang: string }, ctx: ServerContext): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const result = await createGameCardAs(adminIdFrom(ctx), game.id, {
    id: args.id,
    name: args.name,
    setCode: args.setCode,
    collectorNumber: args.collectorNumber,
    lang: args.lang,
    image: args.image ?? undefined,
    text: args.text ?? undefined,
    foil: args.foil,
    printings: args.printings,
    attributes: args.attributes,
  });
  const error = failure(result, "La carte n'a pas pu être créée.");
  if (error) return error;
  return textResult(
    `Carte « ${args.name} » (\`${args.id}\`) ajoutée à ${game.name}.` + cardWarning(result) + linkLine(mcpLinks.card(gameSlug(game), args.id)),
  );
}

async function handleUpdateCard(args: CardArgs & { game: string; cardId: string; newId?: string; removeAttributes?: string[] }, ctx: ServerContext): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const existing = await getGameCard(new ObjectId(game.id), args.cardId);
  if (!existing) return errorResult(`La carte « ${args.cardId} » n'existe pas pour ${game.name}.`);

  const id = args.newId ?? existing.id;
  const result = await updateGameCardAs(adminIdFrom(ctx), game.id, existing.id, {
    id,
    name: args.name ?? existing.name,
    setCode: args.setCode ?? existing.setCode ?? "",
    collectorNumber: args.collectorNumber ?? existing.collectorNumber ?? "",
    lang: args.lang ?? existing.lang ?? "",
    image: keepOrClear(args.image, existing.image),
    text: keepOrClear(args.text, existing.text),
    foil: args.foil ?? existing.foil,
    printings: args.printings ?? existing.printings,
    attributes: mergeAttributes(existing.attributes, args.attributes, args.removeAttributes),
  });
  const error = failure(result, "La carte n'a pas pu être modifiée.");
  if (error) return error;
  return textResult(`Carte « ${args.name ?? existing.name} » (\`${id}\`) modifiée.` + cardWarning(result) + linkLine(mcpLinks.card(gameSlug(game), id)));
}

async function handleAddCardPrinting(
  args: { game: string; cardIds: string[]; printing: { name: string; foil?: boolean; image?: string }; replaceExisting: boolean },
  ctx: ServerContext,
): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const result = await addPrintingToGameCardsAs(adminIdFrom(ctx), game.id, {
    cardIds: args.cardIds.join("\n"),
    printing: args.printing,
    replaceExisting: args.replaceExisting,
  });
  const error = failure(result, "La variante n'a pas pu être ajoutée.");
  if (error) return error;
  const outcome = result.outcome!;
  const lines = [
    `Variante « ${args.printing.name} » sur ${game.name} :`,
    `- ajoutée à ${outcome.added.length} carte(s)`,
    `- remplacée sur ${outcome.replaced.length} carte(s)`,
  ];
  if (outcome.skipped.length) lines.push(`- déjà présente, laissée telle quelle : ${outcome.skipped.join(", ")}`);
  if (outcome.limitReached.length) lines.push(`- trop de variantes déjà, non ajoutée : ${outcome.limitReached.join(", ")}`);
  if (outcome.notFound.length) lines.push(`- identifiants inconnus : ${outcome.notFound.join(", ")}`);
  return textResult(lines.join("\n") + cardWarning(result) + linkLine(mcpLinks.adminCard(game.id)));
}

async function handleReindexCards(args: { game: string }): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const result = await reindexGameCardsAs(game.id);
  const error = failure(result, "La réindexation a échoué.");
  if (error) return error;
  return textResult(
    `${result.sent ?? 0} carte(s) de ${game.name} envoyées à l'index de recherche. Meilisearch les traite en arrière-plan : la recherche est à jour dans quelques instants.` +
      linkLine(mcpLinks.adminCard(game.id)),
  );
}

export function registerAdminCatalogTools(server: McpServer) {
  registerJoutesTool(server, "admin_create_game", {
    title: "Créer un jeu",
    description:
      "Ajouter un jeu à la plateforme (comme /admin/games). Les fonctionnalités, liens, langues, types de boosters et deck builder se règlent ensuite avec admin_update_game.",
    inputSchema: {
      name: z.string().describe("Nom du jeu."),
      slug: z.string().optional().describe("Slug d'adresse (/games/<slug>), 20 caractères au plus."),
      type: gameTypeSchema.describe(`Type de jeu : ${Object.entries(GAME_TYPES).map(([key, label]) => `${key} (${label})`).join(", ")}.`),
      description: z.string().describe("Description courte, 10 à 500 caractères."),
      icon: z.string().optional().describe("URL de l'icône."),
      banner: z.string().optional().describe("URL de la bannière."),
      features: featuresShape.optional(),
    },
  }, withToolLogging("admin_create_game", handleCreateGame));

  registerJoutesTool(server, "admin_update_game", {
    title: "Modifier un jeu",
    description:
      "Modifier la fiche d'un jeu : identité, fonctionnalités, liens de l'éditeur, langues des cartes, types de boosters, deck builder, édition en cours des produits. Seuls les champs donnés changent.",
    inputSchema: {
      game: gameRef,
      name: z.string().optional(),
      slug: z.string().optional(),
      type: gameTypeSchema.optional(),
      description: z.string().optional(),
      icon: z.string().optional().describe("URL de l'icône."),
      banner: z.string().optional().describe("URL de la bannière."),
      features: featuresShape.optional(),
      links: z
        .object(Object.fromEntries(GAME_LINK_KEYS.map((key) => [key, z.string().optional()])))
        .optional()
        .describe(`Site de l'éditeur et réseaux. Remplace tous les liens : une clé absente ou vide est retirée. Clés : ${GAME_LINK_KEYS.join(", ")}.`),
      languages: z
        .array(z.string())
        .nullable()
        .optional()
        .describe(`Langues d'impression des cartes, dans l'ordre (${CARD_LANGUAGES.join(", ")}). null = celles du catalogue.`),
      boosterTypes: z
        .array(z.object({ key: z.string().describe("Minuscules, chiffres et tirets ; pas « other »."), label: z.string().optional() }))
        .nullable()
        .optional()
        .describe("Types de boosters proposés à la saisie, dans l'ordre. null = la liste livrée avec la plateforme."),
      deckBuilder: z
        .object({
          zones: z.array(
            z.object({
              key: z.enum(DECK_ZONE_KEYS),
              label: z.string(),
              short: z.string(),
              min: z.number().int().optional(),
              max: z.number().int().optional(),
              curve: z.boolean().optional(),
              countsTowards: z.enum(DECK_ZONE_KEYS).optional(),
            }),
          ),
          maxCopies: z.number().int().optional(),
          totalMin: z.number().int().optional(),
          totalMax: z.number().int().optional(),
          unlimitedTypes: z.array(z.string()).optional(),
        })
        .optional()
        .describe("Sections d'un deck et leurs bornes. Une liste de zones vide rend le jeu aux zones livrées avec la plateforme."),
      currentProductEdition: currentProductEditionSchema
        .nullable()
        .optional()
        .describe(
          `Édition en cours : celle que les catalogues de produits montrent par défaut. Elle se compare à l'attribut « ${PRODUCT_EDITION_ATTRIBUTE} » des produits, écrire la valeur exacte (admin_list_products la montre). null ou vide : le jeu n'a pas d'éditions.`,
        ),
    },
  }, withToolLogging("admin_update_game", handleUpdateGame));

  registerJoutesTool(server, "admin_set_game_image", {
    title: "Déposer l'image d'un jeu",
    description:
      "Déposer la bannière ou l'icône d'un jeu dans le stockage de Joutes et l'attacher au jeu, comme le dépôt d'image du panneau « Configurer le jeu ». " +
      `Donner soit url (adresse https d'une image en ligne, que le serveur télécharge), soit data (contenu en base64, pour une petite image). PNG, JPG ou WebP, ${GAME_IMAGE_MAX_MEGABYTES} Mo au plus. ` +
      "La bannière sert de fond à la tuile verticale de /games et à l'en-tête large de la page du jeu (1920×1080 conseillé, sujet au centre) ; l'icône est carrée (512×512 conseillé). " +
      "Pour une image déjà hébergée qu'on ne veut pas recopier, admin_update_game prend directement son adresse.",
    inputSchema: {
      game: gameRef,
      kind: z.enum(["banner", "icon"]).describe("banner (bannière) ou icon (icône, le logo du jeu)."),
      url: z.string().optional().describe("Adresse https de l'image à télécharger."),
      data: z.string().optional().describe("Contenu de l'image en base64, avec ou sans préfixe data:image/…;base64,. Préférer url au-delà de quelques centaines de Ko."),
    },
  }, withToolLogging("admin_set_game_image", handleSetGameImage));

  registerJoutesTool(server, "admin_list_products", {
    title: "Lister les produits d'un jeu",
    description:
      "Chercher dans le catalogue de produits d'un jeu (boîtes, livres, figurines…), ou lire le détail d'un produit avec productId.",
    inputSchema: {
      game: gameRef,
      query: z.string().optional().describe("Texte cherché dans le nom ou l'identifiant. Vide : les derniers modifiés."),
      productId: z.string().optional().describe("Lire ce produit en détail (contenu, attributs)."),
      limit: z.number().int().min(1).max(50).default(20),
    },
  }, withToolLogging("admin_list_products", handleListProducts));

  const productKind = z.enum(PRODUCT_KIND_KEYS).describe(`Type : ${PRODUCT_KIND_KEYS.map((key) => `${key} (${PRODUCT_KINDS[key]})`).join(", ")}.`);

  registerJoutesTool(server, "admin_create_product", {
    title: "Créer un produit",
    description: "Ajouter un produit au catalogue d'un jeu (gamme de jeu de rôle, boîte de figurines…), comme /admin/products.",
    inputSchema: {
      game: gameRef,
      id: z.string().describe("Identifiant stable, unique dans le jeu, figé après création (lettres, chiffres, « - », « _ », « . »)."),
      name: z.string(),
      kind: productKind,
      image: z.string().optional().describe("URL de l'image."),
      setCode: z.string().optional().describe("Gamme, vague ou extension."),
      contents: productContentsShape.optional(),
      attributes: attributesShape.optional(),
    },
  }, withToolLogging("admin_create_product", handleCreateProduct));

  registerJoutesTool(server, "admin_update_product", {
    title: "Modifier un produit",
    description:
      "Modifier un produit du catalogue d'un jeu. Seuls les champs donnés changent ; `attributes` s'ajoute aux attributs existants, `removeAttributes` en retire. L'identifiant ne change pas.",
    inputSchema: {
      game: gameRef,
      productId: z.string(),
      name: z.string().optional(),
      kind: productKind.optional(),
      image: z.string().nullable().optional().describe("URL de l'image ; null la retire."),
      setCode: z.string().nullable().optional().describe("Gamme ; null la retire."),
      contents: productContentsShape.optional().describe("Remplace tout le contenu. Liste vide : le produit n'en contient plus."),
      attributes: attributesShape.optional(),
      removeAttributes: z.array(z.string()).optional().describe("Clés d'attributs à retirer."),
    },
  }, withToolLogging("admin_update_product", handleUpdateProduct));

  registerJoutesTool(server, "admin_delete_product", {
    title: "Supprimer un produit",
    description:
      "Retirer un produit du catalogue d'un jeu. Refusé s'il est dans une collection ou dans le contenu d'un autre produit.",
    inputSchema: { game: gameRef, productId: z.string() },
  }, withToolLogging("admin_delete_product", handleDeleteProduct));

  const cardFields = {
    name: z.string().optional(),
    setCode: z.string().optional().describe("Code d'extension."),
    collectorNumber: z.string().optional().describe("Numéro de collection."),
    lang: z.string().optional().describe("Langue de la fiche (en, fr…)."),
    image: z.string().nullable().optional().describe("URL de l'image ; null la retire (modification)."),
    text: z.string().nullable().optional().describe("Texte de règles ; null le retire (modification)."),
    foil: z.boolean().optional().describe("La carte n'existe qu'en foil."),
    printings: z.array(printingShape).optional().describe("Variantes d'impression. Remplace toute la liste."),
    attributes: attributesShape.optional(),
  };

  registerJoutesTool(server, "admin_create_card", {
    title: "Créer une carte",
    description: "Ajouter une carte au catalogue d'un jeu et l'indexer pour la recherche, comme /admin/cards.",
    inputSchema: {
      game: gameRef,
      id: z.string().describe("Identifiant unique dans le jeu, en général extension + numéro (SFD125)."),
      ...cardFields,
      name: z.string(),
      setCode: z.string().describe("Code d'extension."),
      collectorNumber: z.string().describe("Numéro de collection."),
      lang: z.string().describe("Langue de la fiche (en, fr…)."),
    },
  }, withToolLogging("admin_create_card", handleCreateCard));

  registerJoutesTool(server, "admin_update_card", {
    title: "Modifier une carte",
    description:
      "Modifier une carte du catalogue d'un jeu, puis la réindexer. Seuls les champs donnés changent ; `attributes` s'ajoute aux attributs existants, `removeAttributes` en retire.",
    inputSchema: {
      game: gameRef,
      cardId: z.string().describe("Identifiant actuel de la carte."),
      newId: z.string().optional().describe("Nouvel identifiant, pour le corriger."),
      ...cardFields,
      removeAttributes: z.array(z.string()).optional().describe("Clés d'attributs à retirer."),
    },
  }, withToolLogging("admin_update_card", handleUpdateCard));

  registerJoutesTool(server, "admin_add_card_printing", {
    title: "Ajouter une variante à des cartes",
    description: "Ajouter une même variante d'impression (« Foil », « Showcase »…) à une liste de cartes d'un jeu, jusqu'à 1 000 d'un coup.",
    inputSchema: {
      game: gameRef,
      cardIds: z.array(z.string()).min(1).describe("Identifiants des cartes."),
      printing: z.object({
        name: z.string(),
        foil: z.boolean().optional(),
        image: z.string().optional(),
      }),
      replaceExisting: z.boolean().default(false).describe("Remplacer une variante de même nom déjà présente."),
    },
  }, withToolLogging("admin_add_card_printing", handleAddCardPrinting));

  registerJoutesTool(server, "admin_reindex_cards", {
    title: "Réindexer les cartes d'un jeu",
    description: "Repousser toutes les cartes d'un jeu dans l'index de recherche, après une modification en masse ou si la recherche a divergé.",
    inputSchema: { game: gameRef },
  }, withToolLogging("admin_reindex_cards", handleReindexCards));
}

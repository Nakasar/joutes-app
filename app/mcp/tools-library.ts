import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { ObjectId } from "mongodb";
import { z } from "zod";

import {
    LibraryError,
    createResource,
    getMyReview,
    getResourceForViewer,
    isFavorite,
    listFavoriteResources,
    listMyResources,
    quotaState,
    searchResources,
    setFavorite,
    updateResource,
    upsertReview,
    viewerFor,
} from "@/lib/db/library-resources";
import {
    addCollectionItem,
    createCollection,
    getCollectionForViewer,
    listMyCollections,
} from "@/lib/db/library-collections";
import { getGameProduct, searchGameProducts } from "@/lib/db/products";
import {
    COLLECTION_VISIBILITIES,
    LIBRARY_REVIEW_TAGS,
    RESOURCE_KINDS,
    RESOURCE_LANGUAGES,
    RESOURCE_LICENSES,
    RESOURCE_VISIBILITIES,
    averageRating,
    formatBytes,
    publicBody,
    quotaFor,
    type LibraryResource,
} from "@/lib/library/model";
import {
    LENGTH_BUCKETS,
    LIBRARY_SORTS,
    PLAYER_BUCKETS,
    collectionInputSchema,
    resourceInputSchema,
    resourcePatchSchema,
    reviewInputSchema,
} from "@/lib/schemas/library.schema";
import { linkLine, mcpLinks } from "@/lib/mcp/links";
import { plansForUserId } from "@/lib/subscriptions/access";
import { registerJoutesTool, userIdFrom, type ToolResult } from "./tool-policy";
import { errorResult, resolveGame, textResult, withToolLogging } from "./tools";

/*
 * La librairie de ressources partagées : chercher et lire des scénarios
 * maison, aides de jeu, guides…, en publier, les noter, les ranger dans des
 * collections. Les fichiers (PDF, images, ZIP) se déposent sur le site : un
 * agent écrit le texte, les réglages et les liens.
 */

const KIND_LABELS: Record<LibraryResource["kind"], string> = {
    scenario: "Scénario",
    aid: "Aide de jeu",
    guide: "Guide",
    houseRules: "Règles maison",
    maps: "Plans et cartes",
    pregens: "Prétirés",
    sheetTemplate: "Modèle de fiche",
    mission: "Mission ou liste",
};

function invalid(issues: { path: PropertyKey[]; message: string }[]): ToolResult {
    return errorResult(`Données invalides : ${issues.map((issue) => `${issue.path.join(".") || "ressource"} — ${issue.message}`).join(" ; ")}`);
}

function failure(error: unknown): ToolResult {
    if (error instanceof LibraryError) return errorResult(error.message);
    throw error;
}

function playLine(resource: LibraryResource): string | null {
    const play = resource.play;
    if (!play) return null;
    const span = (min?: number, max?: number, unit = "") =>
        min && max && min !== max ? `${min} à ${max}${unit}` : min || max ? `${min ?? max}${unit}` : null;
    const parts = [
        span(play.playersMin, play.playersMax) ? `${span(play.playersMin, play.playersMax)} joueurs` : null,
        span(play.sessionsMin, play.sessionsMax) ? `${span(play.sessionsMin, play.sessionsMax)} séance(s)` : null,
        span(play.hoursMin, play.hoursMax, " h"),
        play.era ? `époque : ${play.era}` : null,
        play.level ? `niveau : ${play.level}` : null,
        play.themes?.length ? `thèmes : ${play.themes.join(", ")}` : null,
    ].filter(Boolean);
    return parts.length ? parts.join(" · ") : null;
}

function summaryLine(resource: LibraryResource): string {
    const rating = averageRating(resource.stats);
    return [
        `- ${resource.title} [${resource.id}] — ${KIND_LABELS[resource.kind]}${resource.game ? `, ${resource.game.name}` : ""}`,
        resource.author ? ` par ${resource.author.name}` : "",
        rating !== undefined ? ` · ${rating}/5 (${resource.stats.reviewCount} avis)` : "",
        ` · ${resource.stats.favorites} favori(s)`,
        resource.visibility !== "public" || resource.status !== "published" ? ` · ${resource.visibility}, ${resource.status}` : "",
    ].join("");
}

function describeResource(resource: LibraryResource, options: { withGm: boolean; favorite?: boolean; myRating?: number }): string {
    const body = resource.body ? (options.withGm ? resource.body : publicBody(resource.body)) : "";
    const hidden = resource.body && !options.withGm && body !== resource.body;
    const rating = averageRating(resource.stats);
    return [
        `${resource.title} [${resource.id}]`,
        `${KIND_LABELS[resource.kind]}${resource.game ? ` · ${resource.game.name}` : ""} · ${resource.language} · licence ${resource.license} · version ${resource.version}`,
        resource.author ? `Auteur : ${resource.author.name}` : null,
        `Visibilité : ${resource.visibility}${resource.status !== "published" ? ` (${resource.status})` : ""}`,
        resource.summary ? `Résumé : ${resource.summary}` : null,
        playLine(resource) ? `Table : ${playLine(resource)}` : null,
        `Avis : ${rating !== undefined ? `${rating}/5 sur ${resource.stats.reviewCount}` : "aucun"} · ${resource.stats.favorites} favori(s) · ${resource.stats.downloads} téléchargement(s)`,
        options.favorite !== undefined ? `Dans mes favoris : ${options.favorite ? "oui" : "non"}` : null,
        options.myRating ? `Ma note : ${options.myRating}/5` : null,
        resource.files.length
            ? `Fichiers : ${resource.files.map((file) => `${file.label ?? file.name}${file.gmOnly ? " (meneur)" : ""}`).join(", ")} (à télécharger sur le site)`
            : null,
        resource.links.length ? `Liens : ${resource.links.map((link) => `${link.label} <${link.url}>`).join(", ")}` : null,
        body ? `\n${body}` : null,
        hidden ? "\n(Des passages réservés au meneur sont masqués : includeGmContent pour les lire.)" : null,
        linkLine(mcpLinks.libraryResource(resource.id)),
    ]
        .filter(Boolean)
        .join("\n");
}

/** Les produits nommés d'un jeu : par identifiant, sinon par nom (exact, ou seul résultat). */
async function resolveProducts(gameId: string, names: string[]): Promise<{ ids: string[] } | { error: ToolResult }> {
    const game = new ObjectId(gameId);
    const ids: string[] = [];
    for (const name of names) {
        const direct = await getGameProduct(game, name.trim());
        if (direct) {
            ids.push(direct.id);
            continue;
        }
        const matches = await searchGameProducts(game, name, { limit: 8 });
        const exact = matches.filter((match) => match.name.toLowerCase() === name.trim().toLowerCase());
        const pick = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;
        if (!pick) {
            return {
                error: errorResult(
                    matches.length === 0
                        ? `Aucun produit « ${name} » dans ce jeu.`
                        : `Plusieurs produits correspondent à « ${name} » : ${matches.map((match) => `${match.name} [${match.id}]`).join(" ; ")}.`,
                ),
            };
        }
        ids.push(pick.id);
    }
    return { ids };
}

async function gameIdOf(gameName: string | undefined | null): Promise<{ id?: string | null } | { error: ToolResult }> {
    if (gameName === null) return { id: null };
    if (!gameName) return {};
    const game = await resolveGame(gameName);
    if (!game) return { error: errorResult(`Jeu « ${gameName} » introuvable.`) };
    return { id: game._id.toString() };
}

const playShape = {
    playersMin: z.number().int().optional(),
    playersMax: z.number().int().optional(),
    sessionsMin: z.number().int().optional(),
    sessionsMax: z.number().int().optional(),
    hoursMin: z.number().optional(),
    hoursMax: z.number().optional(),
    era: z.string().optional(),
    level: z.string().optional(),
    themes: z.array(z.string()).optional(),
};

const resourceShape = {
    kind: z.enum(RESOURCE_KINDS).describe("scenario, aid (aide de jeu), guide, houseRules, maps, pregens, sheetTemplate, mission"),
    title: z.string(),
    summary: z.string().optional().describe("Deux ou trois phrases, sans divulgâcher"),
    body: z
        .string()
        .optional()
        .describe("Texte en markdown. Un passage entre « :::meneur » et « ::: » est masqué aux joueurs."),
    gameName: z.string().optional().describe("Nom ou slug du jeu"),
    products: z.array(z.string()).optional().describe("Produits du catalogue que la ressource accompagne (identifiant ou nom), dans le jeu donné"),
    language: z.enum(RESOURCE_LANGUAGES).optional(),
    visibility: z.enum(RESOURCE_VISIBILITIES).optional().describe("private par défaut ; group exige playGroupId"),
    playGroupId: z.string().optional(),
    license: z.enum(RESOURCE_LICENSES).optional().describe("cc-by-nc par défaut"),
    rightsAttested: z
        .boolean()
        .optional()
        .describe("L'utilisateur a écrit ce contenu ou a le droit de le partager. Exigé pour toute visibilité autre que private : le demander à l'utilisateur, ne jamais le supposer."),
    play: z.object(playShape).optional().describe("Pour un scénario ou une mission : joueurs, séances, heures, époque, niveau, thèmes"),
    tags: z.array(z.string()).optional(),
    links: z.array(z.object({ url: z.string(), label: z.string() })).optional(),
};

async function handleSearch(
    args: {
        query?: string;
        gameName?: string;
        kind?: (typeof RESOURCE_KINDS)[number];
        language?: (typeof RESOURCE_LANGUAGES)[number];
        players?: (typeof PLAYER_BUCKETS)[number];
        length?: (typeof LENGTH_BUCKETS)[number];
        sort?: (typeof LIBRARY_SORTS)[number];
        page?: number;
    },
    extra: ServerContext,
): Promise<ToolResult> {
    const game = await gameIdOf(args.gameName);
    if ("error" in game) return game.error;
    const userId = userIdFrom(extra);
    if (args.sort === "favorites" && !userId) return errorResult("Le tri « favorites » demande un compte.");
    const page = await searchResources(
        {
            q: args.query,
            gameId: game.id ?? undefined,
            kind: args.kind,
            language: args.language,
            players: args.players,
            length: args.length,
            sort: args.sort ?? "popular",
            page: args.page ?? 1,
            limit: 20,
        },
        userId,
    );
    if (page.total === 0) return textResult("Aucune ressource ne correspond.");
    return textResult(
        [
            `${page.total} ressource(s), page ${page.page} sur ${page.totalPages} :`,
            ...page.resources.map(summaryLine),
        ].join("\n"),
    );
}

/** La clé d'un lien de partage (`?k=` d'une adresse « par lien »), si elle a la bonne forme. */
function shareKeyArg(value?: string): { shareKey?: string } {
    const key = value?.trim();
    return key && /^[a-f0-9]{32}$/.test(key) ? { shareKey: key } : {};
}

async function handleGet(args: { resourceId: string; includeGmContent?: boolean; shareKey?: string }, extra: ServerContext): Promise<ToolResult> {
    const userId = userIdFrom(extra);
    const resource = await getResourceForViewer(args.resourceId, { ...(await viewerFor(userId)), ...shareKeyArg(args.shareKey) });
    if (!resource) return errorResult("Ressource introuvable, ou pas visible pour ce compte.");
    const [favorite, mine] = userId
        ? await Promise.all([isFavorite(resource.id, userId), getMyReview(resource.id, userId)])
        : [undefined, null];
    return textResult(describeResource(resource, { withGm: Boolean(args.includeGmContent), favorite, myRating: mine?.rating }));
}

async function handleListMine(_args: Record<string, never>, extra: ServerContext): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    const [mine, favorites, collections, quota] = await Promise.all([
        listMyResources(userId),
        listFavoriteResources(userId, 30),
        listMyCollections(userId),
        plansForUserId(userId).then((plans) => quotaState(userId, quotaFor(plans))),
    ]);
    return textResult(
        [
            `Espace utilisé : ${formatBytes(quota.used)} sur ${formatBytes(quota.quota)}.`,
            `\nMes ressources (${mine.length}) :`,
            ...(mine.length ? mine.map(summaryLine) : ["(aucune)"]),
            `\nMes favoris (${favorites.length}) :`,
            ...(favorites.length ? favorites.map(summaryLine) : ["(aucun)"]),
            `\nMes collections (${collections.length}) :`,
            ...(collections.length
                ? collections.map((collection) => `- ${collection.title} [${collection.id}] · ${collection.itemCount} élément(s) · ${collection.visibility}`)
                : ["(aucune)"]),
        ].join("\n"),
    );
}

async function handleCreate(
    args: z.infer<z.ZodObject<typeof resourceShape>>,
    extra: ServerContext,
): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    const { gameName, products, ...rest } = args;
    const game = await gameIdOf(gameName);
    if ("error" in game) return game.error;
    let productIds: string[] | undefined;
    if (products?.length) {
        if (!game.id) return errorResult("Préciser gameName pour rattacher des produits.");
        const resolved = await resolveProducts(game.id, products);
        if ("error" in resolved) return resolved.error;
        productIds = resolved.ids;
    }
    const parsed = resourceInputSchema.safeParse({ ...rest, ...(game.id ? { gameId: game.id } : {}), ...(productIds ? { productIds } : {}) });
    if (!parsed.success) return invalid(parsed.error.issues);
    try {
        const resource = await createResource(userId, parsed.data);
        return textResult(
            `Ressource créée. Les fichiers (PDF, images, ZIP) se déposent depuis sa page.\n\n${describeResource(resource, { withGm: true })}`,
        );
    } catch (error) {
        return failure(error);
    }
}

async function handleUpdate(
    args: Omit<Partial<z.infer<z.ZodObject<typeof resourceShape>>>, "gameName"> & { resourceId: string; gameName?: string | null },
    extra: ServerContext,
): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    const { resourceId, gameName, products, ...rest } = args;
    const game = await gameIdOf(gameName);
    if ("error" in game) return game.error;
    let productIds: string[] | undefined;
    if (products) {
        let gameId = game.id;
        if (gameId === undefined) {
            const current = await getResourceForViewer(resourceId, await viewerFor(userId));
            gameId = current?.gameId;
        }
        if (!gameId) return errorResult("La ressource n'a pas de jeu : préciser gameName pour rattacher des produits.");
        const resolved = await resolveProducts(gameId, products);
        if ("error" in resolved) return resolved.error;
        productIds = resolved.ids;
    }
    const parsed = resourcePatchSchema.safeParse({
        ...rest,
        ...(game.id !== undefined ? { gameId: game.id } : {}),
        ...(productIds ? { productIds } : {}),
    });
    if (!parsed.success) return invalid(parsed.error.issues);
    try {
        const resource = await updateResource(resourceId, userId, parsed.data);
        return textResult(`Ressource mise à jour.\n\n${describeResource(resource, { withGm: true })}`);
    } catch (error) {
        return failure(error);
    }
}

async function handleFavorite(args: { resourceId: string; favorite: boolean }, extra: ServerContext): Promise<ToolResult> {
    try {
        const result = await setFavorite(args.resourceId, userIdFrom(extra)!, args.favorite);
        return textResult(
            `${result.favorite ? "Ajoutée aux favoris" : "Retirée des favoris"} (${result.count} favori(s)).${linkLine(mcpLinks.libraryResource(args.resourceId))}`,
        );
    } catch (error) {
        return failure(error);
    }
}

async function handleReview(
    args: { resourceId: string; rating: number; tags?: string[]; text?: string; role?: "gm" | "player" | "reader" },
    extra: ServerContext,
): Promise<ToolResult> {
    const { resourceId, ...input } = args;
    const parsed = reviewInputSchema.safeParse(input);
    if (!parsed.success) return invalid(parsed.error.issues);
    try {
        const review = await upsertReview(resourceId, userIdFrom(extra)!, parsed.data);
        return textResult(`Avis enregistré : ${review.rating}/5.${linkLine(mcpLinks.libraryResource(resourceId))}`);
    } catch (error) {
        return failure(error);
    }
}

async function handleGetCollection(args: { collectionId: string; shareKey?: string }, extra: ServerContext): Promise<ToolResult> {
    const collection = await getCollectionForViewer(args.collectionId, {
        ...(await viewerFor(userIdFrom(extra))),
        ...shareKeyArg(args.shareKey),
    });
    if (!collection) return errorResult("Collection introuvable, ou pas visible pour ce compte.");
    const lines = (collection.entries ?? []).map((entry, index) =>
        entry.type === "resource"
            ? `${index + 1}. ${summaryLine(entry.resource).slice(2)}${entry.note ? `\n   Note : ${entry.note}` : ""}`
            : `${index + 1}. Produit : ${entry.product.name} [${entry.product.id}]${entry.product.gameName ? `, ${entry.product.gameName}` : ""}${entry.note ? `\n   Note : ${entry.note}` : ""}`,
    );
    return textResult(
        [
            `${collection.title} [${collection.id}]${collection.owner ? ` par ${collection.owner.name}` : ""} · ${collection.followers} abonné(s) · ${collection.visibility}`,
            collection.description ?? null,
            "",
            ...(lines.length ? lines : ["(vide)"]),
            collection.hiddenCount ? `(${collection.hiddenCount} élément(s) non visibles pour ce compte)` : null,
            linkLine(mcpLinks.libraryCollection(collection.id)),
        ]
            .filter((line) => line !== null)
            .join("\n"),
    );
}

async function handleCreateCollection(
    args: { title: string; description?: string; gameName?: string; visibility?: (typeof COLLECTION_VISIBILITIES)[number] },
    extra: ServerContext,
): Promise<ToolResult> {
    const game = await gameIdOf(args.gameName);
    if ("error" in game) return game.error;
    const parsed = collectionInputSchema.safeParse({
        title: args.title,
        description: args.description,
        visibility: args.visibility,
        ...(game.id ? { gameId: game.id } : {}),
    });
    if (!parsed.success) return invalid(parsed.error.issues);
    try {
        const collection = await createCollection(userIdFrom(extra)!, parsed.data);
        return textResult(`Collection créée : ${collection.title} [${collection.id}].${linkLine(mcpLinks.libraryCollection(collection.id))}`);
    } catch (error) {
        return failure(error);
    }
}

async function handleAddToCollection(
    args: { collectionId: string; resourceId?: string; product?: string; gameName?: string; note?: string },
    extra: ServerContext,
): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    let item;
    if (args.resourceId) {
        item = { type: "resource" as const, id: args.resourceId, ...(args.note ? { note: args.note } : {}) };
    } else if (args.product && args.gameName) {
        const game = await gameIdOf(args.gameName);
        if ("error" in game) return game.error;
        const resolved = await resolveProducts(game.id!, [args.product]);
        if ("error" in resolved) return resolved.error;
        item = { type: "product" as const, id: resolved.ids[0]!, gameId: game.id!, ...(args.note ? { note: args.note } : {}) };
    } else {
        return errorResult("Donner resourceId, ou product avec gameName.");
    }
    try {
        const collection = await addCollectionItem(args.collectionId, userId, item);
        return textResult(
            `Ajouté à « ${collection.title} » (${collection.itemCount} élément(s)).${linkLine(mcpLinks.libraryCollection(collection.id))}`,
        );
    } catch (error) {
        return failure(error);
    }
}

export function registerLibraryTools(server: McpServer) {
    registerJoutesTool(server, "search_library", {
        title: "Search the library",
        description:
            "Cherche dans la librairie publique de Joutes : scénarios maison, aides de jeu, guides, règles maison, plans, prétirés, modèles de fiche, missions. " +
            "Filtres : texte, jeu, type, langue, nombre de joueurs, durée ; tri par popularité, date, note ou mes favoris.",
        inputSchema: {
            query: z.string().optional(),
            gameName: z.string().optional().describe("Nom ou slug du jeu"),
            kind: z.enum(RESOURCE_KINDS).optional(),
            language: z.enum(RESOURCE_LANGUAGES).optional(),
            players: z.enum(PLAYER_BUCKETS).optional(),
            length: z.enum(LENGTH_BUCKETS).optional().describe("oneShot (une séance), short (2 à 4), campaign"),
            sort: z.enum(LIBRARY_SORTS).optional(),
            page: z.number().int().min(1).optional(),
        },
    }, withToolLogging("search_library", handleSearch));

    registerJoutesTool(server, "get_library_resource", {
        title: "Get a library resource",
        description:
            "Lit une ressource de la librairie : type, jeu, table (joueurs, séances, durée), avis, fichiers et texte. " +
            "Les passages réservés au meneur sont masqués sauf avec includeGmContent.",
        inputSchema: {
            resourceId: z.string(),
            includeGmContent: z.boolean().optional().describe("Lire aussi les passages réservés au meneur, qui révèlent l'intrigue"),
            shareKey: z.string().optional().describe("Pour une ressource « par lien » d'un autre membre : la valeur k= de son adresse de partage"),
        },
    }, withToolLogging("get_library_resource", handleGet));

    registerJoutesTool(server, "list_my_library", {
        title: "List my library",
        description: "Mes ressources (brouillons compris), mes favoris, mes collections et l'espace de stockage utilisé.",
        inputSchema: {},
    }, withToolLogging("list_my_library", handleListMine));

    registerJoutesTool(server, "create_library_resource", {
        title: "Create a library resource",
        description:
            "Publie une ressource dans la librairie (texte markdown, réglages, liens). Privée par défaut. " +
            "Toute autre visibilité exige que l'utilisateur atteste avoir le droit de la partager (rightsAttested).",
        inputSchema: resourceShape,
    }, withToolLogging("create_library_resource", handleCreate));

    registerJoutesTool(server, "update_library_resource", {
        title: "Update a library resource",
        description: "Modifie une de mes ressources ; seuls les champs donnés changent. gameName à null retire le jeu.",
        inputSchema: {
            ...resourceShape,
            resourceId: z.string(),
            kind: resourceShape.kind.optional(),
            title: z.string().optional(),
            gameName: z.string().nullable().optional().describe("Nom ou slug du jeu ; null retire le jeu"),
        },
    }, withToolLogging("update_library_resource", handleUpdate));

    registerJoutesTool(server, "favorite_library_resource", {
        title: "Favorite a library resource",
        description: "Ajoute une ressource à mes favoris, ou l'en retire. Les favoris sont prévenus des nouvelles versions.",
        inputSchema: { resourceId: z.string(), favorite: z.boolean() },
    }, withToolLogging("favorite_library_resource", handleFavorite));

    registerJoutesTool(server, "review_library_resource", {
        title: "Review a library resource",
        description: "Donne ou remplace mon avis sur une ressource (une par membre) : note de 1 à 5, étiquettes, commentaire, rôle (mené, joué, lu).",
        inputSchema: {
            resourceId: z.string(),
            rating: z.number().int().min(1).max(5),
            tags: z.array(z.enum(LIBRARY_REVIEW_TAGS)).optional(),
            text: z.string().optional(),
            role: z.enum(["gm", "player", "reader"]).optional(),
        },
    }, withToolLogging("review_library_resource", handleReview));

    registerJoutesTool(server, "get_library_collection", {
        title: "Get a library collection",
        description: "Lit une collection thématique : ressources et produits du catalogue, dans l'ordre, avec leurs notes.",
        inputSchema: {
            collectionId: z.string(),
            shareKey: z.string().optional().describe("Pour une collection « par lien » d'un autre membre : la valeur k= de son adresse de partage"),
        },
    }, withToolLogging("get_library_collection", handleGetCollection));

    registerJoutesTool(server, "create_library_collection", {
        title: "Create a library collection",
        description: "Crée une collection thématique (publique par défaut, ou unlisted, private).",
        inputSchema: {
            title: z.string(),
            description: z.string().optional(),
            gameName: z.string().optional(),
            visibility: z.enum(COLLECTION_VISIBILITIES).optional(),
        },
    }, withToolLogging("create_library_collection", handleCreateCollection));

    registerJoutesTool(server, "add_to_library_collection", {
        title: "Add to a library collection",
        description: "Ajoute à une de mes collections une ressource (resourceId) ou un produit du catalogue (product + gameName), avec une note facultative.",
        inputSchema: {
            collectionId: z.string(),
            resourceId: z.string().optional(),
            product: z.string().optional().describe("Identifiant ou nom du produit"),
            gameName: z.string().optional(),
            note: z.string().optional(),
        },
    }, withToolLogging("add_to_library_collection", handleAddToCollection));
}

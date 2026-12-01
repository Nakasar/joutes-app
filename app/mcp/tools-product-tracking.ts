import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import type { ObjectId } from "mongodb";
import { z } from "zod";

import { getGameProduct, searchGameProducts } from "@/lib/db/products";
import { getProductDetail } from "@/lib/db/products-collection";
import { addPlay, getTrackingTarget, patchTracking, TrackingError } from "@/lib/db/product-tracking";
import { readEditorInfo } from "@/lib/products/editor-info";
import { PLAY_OUTCOMES, PLAY_ROLES, REVIEW_TAGS, TRACKING_STATUSES } from "@/lib/products/tracking";
import { playInputSchema, trackingPatchSchema } from "@/lib/schemas/product-tracking.schema";
import { describeCommunity, describeEditorInfo, describeTracking } from "@/lib/mcp/product-tracking";
import { linkLine, mcpLinks } from "@/lib/mcp/links";
import { registerJoutesTool, userIdFrom, type ToolResult } from "./tool-policy";
import { errorResult, resolveGame, textResult, withToolLogging } from "./tools";

/*
 * Le suivi des livres de jeu de rôle (issues #457 et #460) : lire une fiche
 * (ce que dit l'éditeur, « Sur Joutes », mon suivi), changer son statut, ses
 * notes ou ses scénarios cochés, noter une partie jouée ou menée.
 */

type Target = {
    game: { id: string; slug: string; name: string };
    product: { id: string; name: string };
    gameId: ObjectId;
    key: string;
    scenarios: string[];
};

/** Le jeu et le produit nommés : par identifiant, sinon par nom (exact d'abord). */
async function resolveTarget(gameName: string, product: string): Promise<{ target: Target } | { error: ToolResult }> {
    const game = await resolveGame(gameName);
    if (!game || !game.features?.products) return { error: errorResult(`Jeu « ${gameName} » introuvable, ou sans catalogue de produits.`) };
    const gameRef = { id: game._id.toString(), slug: game.slug ?? game._id.toString(), name: game.name };

    let found = await getGameProduct(game._id, product.trim());
    if (!found) {
        const matches = await searchGameProducts(game._id, product, { limit: 8 });
        const exact = matches.filter((match) => match.name.toLowerCase() === product.trim().toLowerCase());
        const pick = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;
        if (!pick) {
            return {
                error: errorResult(
                    matches.length === 0
                        ? `Aucun produit « ${product} » dans ${game.name}.`
                        : `Plusieurs produits correspondent : ${matches.map((match) => `${match.name} [${match.id}]`).join(" ; ")}. Préciser l'identifiant.`,
                ),
            };
        }
        found = await getGameProduct(game._id, pick.id);
    }
    if (!found) return { error: errorResult(`Aucun produit « ${product} » dans ${game.name}.`) };

    const tracking = await getTrackingTarget({ id: gameRef.id, type: game.type }, found.id);
    if (!tracking) return { error: errorResult(`${game.name} n'est pas une gamme de jeu de rôle : pas de suivi de lecture ni de partie.`) };
    return { target: { game: gameRef, product: { id: found.id, name: found.name }, ...tracking } };
}

function invalid(issues: { path: PropertyKey[]; message: string }[]): ToolResult {
    return errorResult(`Données invalides : ${issues.map((issue) => `${issue.path.join(".") || "suivi"} — ${issue.message}`).join(" ; ")}`);
}

async function describeSheet(userId: string, target: Target, withGmSummary = false): Promise<string> {
    const detail = await getProductDetail({ type: "user", id: userId }, target.game.id, target.product.id);
    if (!detail) return `${target.product.name} : fiche introuvable.`;
    const info = readEditorInfo(detail.attributes);
    return [
        `${detail.name} [${detail.id}] — ${target.game.name}`,
        ...describeEditorInfo(info, { withGmSummary }),
        describeCommunity(detail.community, detail.adventure),
        describeTracking(detail.tracking ?? null, { adventure: detail.adventure, scenarios: info.scenarios }),
        linkLine(mcpLinks.product(target.game.slug, target.product.id)),
    ]
        .filter(Boolean)
        .join("\n");
}

async function handleGet(
    args: { gameName: string; product: string; includeGmSummary?: boolean },
    extra: ServerContext,
): Promise<ToolResult> {
    const resolved = await resolveTarget(args.gameName, args.product);
    if ("error" in resolved) return resolved.error;
    return textResult(await describeSheet(userIdFrom(extra)!, resolved.target, args.includeGmSummary));
}

async function handleUpdate(
    args: { gameName: string; product: string; status?: string | null; notes?: string | null; parts?: string[] },
    extra: ServerContext,
): Promise<ToolResult> {
    const { gameName, product, ...patch } = args;
    const parsed = trackingPatchSchema.safeParse(patch);
    if (!parsed.success) return invalid(parsed.error.issues);
    const resolved = await resolveTarget(gameName, product);
    if ("error" in resolved) return resolved.error;
    const { target } = resolved;
    const userId = userIdFrom(extra)!;
    await patchTracking(userId, target.gameId, target.key, parsed.data, target.scenarios);
    return textResult(`Suivi mis à jour.\n\n${await describeSheet(userId, target)}`);
}

async function handleLogPlay(
    args: Record<string, unknown> & { gameName: string; product: string },
    extra: ServerContext,
): Promise<ToolResult> {
    const { gameName, product, ...play } = args;
    const parsed = playInputSchema.safeParse(play);
    if (!parsed.success) return invalid(parsed.error.issues);
    const resolved = await resolveTarget(gameName, product);
    if ("error" in resolved) return resolved.error;
    const { target } = resolved;
    const userId = userIdFrom(extra)!;
    try {
        await addPlay(userId, target.gameId, target.key, parsed.data, target.scenarios);
    } catch (error) {
        if (error instanceof TrackingError) return errorResult(error.message);
        throw error;
    }
    return textResult(`Partie notée.\n\n${await describeSheet(userId, target)}`);
}

const targetShape = {
    gameName: z.string().describe("Nom ou slug du jeu (une gamme de jeu de rôle, ex. « L'Appel de Cthulhu »)"),
    product: z.string().describe("Identifiant du produit (référence) ou son nom"),
};

export function registerProductTrackingTools(server: McpServer) {
    registerJoutesTool(server, "get_product_tracking", {
        title: "Get product tracking",
        description:
            "La fiche d'un livre de jeu de rôle : ce que dit l'éditeur (accroche, durée en séances et en heures, joueurs, niveau, thèmes, scénarios d'un recueil), " +
            "« Sur Joutes » (membres qui l'ont joué, durée constatée, avis moyen, anonymes) et mon suivi (statut, scénarios cochés, parties, notes). " +
            "La VF et la VO d'un même titre partagent le suivi.",
        inputSchema: {
            ...targetShape,
            includeGmSummary: z.boolean().optional().describe("Lire aussi le résumé pour le MJ, qui révèle l'intrigue"),
        },
    }, withToolLogging("get_product_tracking", handleGet));

    registerJoutesTool(server, "update_product_tracking", {
        title: "Update product tracking",
        description:
            "Changer mon suivi d'un livre de jeu de rôle : statut (toPlay, inProgress, done = joué ou lu, abandoned ; null efface), " +
            "notes privées (null efface), scénarios cochés d'un recueil (la liste remplace la précédente ; le statut suit). Seuls les champs fournis changent.",
        inputSchema: {
            ...targetShape,
            status: z.enum(TRACKING_STATUSES).nullable().optional(),
            notes: z.string().nullable().optional(),
            parts: z.array(z.string()).optional().describe("Noms des scénarios joués, tels que la fiche les liste"),
        },
    }, withToolLogging("update_product_tracking", handleUpdate));

    registerJoutesTool(server, "log_product_play", {
        title: "Log product play",
        description:
            "Noter une partie d'un scénario ou d'un recueil, jouée (player) ou menée (gm) : avec qui, dates, séances, durée réelle en minutes, joueurs, issue, " +
            "et un avis rapide (note 1 à 5, étiquettes) une fois la partie terminée ou abandonnée. Le statut du titre suit ; une partie terminée sur un scénario " +
            "d'un recueil le coche. La durée et l'avis nourrissent « Sur Joutes », sans nom ; la note de la partie reste privée.",
        inputSchema: {
            ...targetShape,
            role: z.enum(PLAY_ROLES),
            outcome: z.enum(PLAY_OUTCOMES),
            playGroupId: z.string().optional().describe("Un de mes groupes de jeu (list_play_groups)"),
            with: z.string().optional().describe("Avec qui, en texte libre, sans groupe"),
            startedAt: z.string().optional().describe("AAAA-MM-JJ"),
            endedAt: z.string().optional().describe("AAAA-MM-JJ"),
            sessions: z.number().int().optional(),
            minutes: z.number().int().optional().describe("Durée réelle totale, toutes séances comprises"),
            players: z.number().int().optional(),
            rating: z.number().int().optional().describe("1 à 5, pas pour une partie en cours"),
            tags: z.array(z.enum(REVIEW_TAGS)).optional(),
            scenario: z.string().optional().describe("Le scénario du recueil joué"),
            note: z.string().optional().describe("Note privée de la partie"),
        },
    }, withToolLogging("log_product_play", handleLogPlay));
}

import type { ServerContext } from "@modelcontextprotocol/server";
import { ObjectId } from "mongodb";
import { revalidateTag } from "next/cache";
import { getGameById } from "@/lib/db/games";
import { GAMES_CACHE_TAG } from "@/lib/db/games-cached";
import type { Game } from "@/lib/types/Game";
import { errorResult, resolveGame } from "./tools";
import { userIdFrom, type ToolResult } from "./tool-policy";

/*
 * Ce que partagent les outils d'administration (`tools-admin-*.ts`).
 *
 * `registerJoutesTool` a déjà refusé tout appel qui ne vient pas d'un
 * administrateur : ici, l'identifiant de l'appelant est donc toujours là.
 */

/** L'administrateur qui appelle, pour les champs `createdBy` / `editedBy`. */
export function adminIdFrom(ctx: ServerContext): string {
  return userIdFrom(ctx)!;
}

/** Un jeu désigné par son identifiant, son slug ou son nom. */
export async function resolveAdminGame(ref: string): Promise<{ game: Game } | { error: ToolResult }> {
  const trimmed = ref.trim();
  const game = ObjectId.isValid(trimmed) && trimmed.length === 24
    ? await getGameById(trimmed)
    : await resolveGame(trimmed).then((doc) => (doc ? getGameById(doc._id.toString()) : null));
  if (!game) {
    return { error: errorResult(`Jeu « ${ref} » introuvable. Donnez son nom, son slug ou son identifiant (list_games).`) };
  }
  return { game };
}

/**
 * Les pages publiques lisent le catalogue de jeux en cache. Une action serveur
 * l'invalide par `updateTag` ; un gestionnaire de route n'y a pas droit, et
 * passe par `revalidateTag` avec une expiration immédiate.
 */
export function invalidateGamesCache(): void {
  revalidateTag(GAMES_CACHE_TAG, { expire: 0 });
}

/** Le résultat d'une écriture, ou son erreur telle que l'écran l'afficherait. */
export function failure(result: { success: boolean; error?: string }, fallback: string): ToolResult | null {
  return result.success ? null : errorResult(result.error ?? fallback);
}

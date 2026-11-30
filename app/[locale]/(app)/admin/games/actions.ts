"use server";

import { requireAdmin } from "@/lib/middleware/admin.ts";
import { Game } from "@/lib/types/Game.ts";
import { revalidatePath, updateTag } from "next/cache";
import { gameIdSchema } from "@/lib/schemas/game.schema.ts";
import { z } from "zod";
import * as gamesDb from "@/lib/db/games.ts";
import { GAMES_CACHE_TAG } from "@/lib/db/games-cached.ts";
import type { GameFeatureKey } from "@/lib/constants/game-features.ts";
import {
  createGameAs,
  setGameBoosterTypesAs,
  setGameDeckBuilderAs,
  setGameLanguagesAs,
  updateGameAs,
  updateGameFeaturesAs,
  updateGameLinksAs,
  type GameFormData,
} from "@/lib/admin/games.ts";

export async function getGames(): Promise<Game[]> {
  try {
    await requireAdmin();
    return await gamesDb.getAllGames();
  } catch (error) {
    throw new Error("Non autorisé");
  }
}

export async function deleteGame(id: string) {
  try {
    await requireAdmin();
    
    // Valider l'ID
    const validatedId = gameIdSchema.parse(id);

    const game = await gamesDb.getGameById(id);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }
    
    const deleted = await gamesDb.deleteGame(validatedId);
    
    if (!deleted) {
      return { success: false, error: "Jeu non trouvé" };
    }
    
    // Les pages publiques lisent le catalogue en cache : sans cette invalidation,
    // une édition n'y apparaîtrait qu'à l'expiration de `cacheLife`.
    updateTag(GAMES_CACHE_TAG);
    revalidatePath("/admin/games");
    revalidatePath("/admin/lairs");
    revalidatePath(`/games`);
    revalidatePath(`/games/${game.slug ?? game.id}`);
    
    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "ID invalide" 
      };
    }
    console.error("Erreur lors de la suppression du jeu:", error);
    return { success: false, error: "Erreur lors de la suppression du jeu" };
  }
}

export async function updateGameFeaturedLairs(
  id: string,
  featuredLairs: string[]
) {
  try {
    await requireAdmin();

    // Valider l'ID
    const validatedId = gameIdSchema.parse(id);

    const game = await gamesDb.getGameById(id);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    // Valider les IDs des lairs
    const validatedLairIds = z.array(z.string().regex(/^[0-9a-fA-F]{24}$/)).parse(featuredLairs);

    const updated = await gamesDb.updateGame(validatedId, { featuredLairs: validatedLairIds });

    if (!updated) {
      return { success: false, error: "Jeu non trouvé" };
    }

    // Les pages publiques lisent le catalogue en cache : sans cette invalidation,
    // une édition n'y apparaîtrait qu'à l'expiration de `cacheLife`.
    updateTag(GAMES_CACHE_TAG);
    revalidatePath("/admin/games");
    revalidatePath(`/games/${game.slug ?? game.id}`);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return {
        success: false,
        error: error.issues[0]?.message || "Données invalides"
      };
    }
    console.error("Erreur lors de la mise à jour des lieux mis en avant:", error);
    return { success: false, error: "Erreur lors de la mise à jour des lieux mis en avant" };
  }
}

/** Vrai si la session est celle d'un administrateur. */
async function isAdminSession(): Promise<boolean> {
  try {
    await requireAdmin();
    return true;
  } catch {
    return false;
  }
}

const FORBIDDEN = { success: false, error: "Accès non autorisé" } as const;

/**
 * Les pages publiques lisent le catalogue en cache : sans cette invalidation,
 * une édition n'y apparaîtrait qu'à l'expiration de `cacheLife`.
 */
function afterWrite<T extends { success: boolean }>(result: T): T {
  if (result.success) updateTag(GAMES_CACHE_TAG);
  return result;
}

export async function createGame(data: GameFormData) {
  if (!(await isAdminSession())) return FORBIDDEN;
  return afterWrite(await createGameAs(data));
}

export async function updateGame(id: string, data: GameFormData) {
  if (!(await isAdminSession())) return FORBIDDEN;
  return afterWrite(await updateGameAs(id, data));
}

/** Voir `updateGameFeaturesAs` (`lib/admin/games.ts`). */
export async function updateGameFeatures(id: string, features: Partial<Record<GameFeatureKey, boolean>>) {
  if (!(await isAdminSession())) return FORBIDDEN;
  return afterWrite(await updateGameFeaturesAs(id, features));
}

/** Voir `setGameDeckBuilderAs` (`lib/admin/games.ts`). */
export async function setGameDeckBuilder(id: string, deckBuilder: unknown) {
  if (!(await isAdminSession())) return FORBIDDEN;
  return afterWrite(await setGameDeckBuilderAs(id, deckBuilder));
}

/** Voir `updateGameLinksAs` (`lib/admin/games.ts`). */
export async function updateGameLinks(id: string, links: unknown) {
  if (!(await isAdminSession())) return FORBIDDEN;
  return afterWrite(await updateGameLinksAs(id, links));
}

/** Voir `setGameBoosterTypesAs` (`lib/admin/games.ts`). */
export async function setGameBoosterTypes(id: string, boosterTypes: unknown) {
  if (!(await isAdminSession())) return FORBIDDEN;
  return afterWrite(await setGameBoosterTypesAs(id, boosterTypes));
}

/** Voir `setGameLanguagesAs` (`lib/admin/games.ts`). */
export async function setGameLanguages(id: string, languages: unknown) {
  if (!(await isAdminSession())) return FORBIDDEN;
  return afterWrite(await setGameLanguagesAs(id, languages));
}

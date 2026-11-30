"use server";

import { ObjectId } from "mongodb";
import { z } from "zod";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import {
  countGameProducts,
  getGameProduct,
  productIdExists,
  searchGameProducts,
  type GameProductDetail,
  type GameProductSummary,
} from "@/lib/db/products.ts";
import { getGameById, setCurrentProductEdition } from "@/lib/db/games.ts";
import { currentProductEditionSchema, gameIdSchema } from "@/lib/schemas/game.schema.ts";
import {
  createGameProductAs,
  deleteGameProductAs,
  revalidateProduct,
  updateGameProductAs,
  type SaveProductResult,
} from "@/lib/admin/products.ts";

export type { SaveProductResult };

export async function checkProductIdAvailability(
  gameId: string,
  productId: string
): Promise<{ available: boolean }> {
  try {
    await requireAdmin();
    const validatedGameId = gameIdSchema.parse(gameId);
    const trimmed = productId.trim();
    if (!trimmed) {
      return { available: false };
    }

    const exists = await productIdExists(new ObjectId(validatedGameId), trimmed);
    return { available: !exists };
  } catch {
    return { available: false };
  }
}

export async function searchProducts(
  gameId: string,
  query: string,
  options?: { leavesOnly?: boolean }
): Promise<GameProductSummary[]> {
  try {
    await requireAdmin();
    const validatedGameId = gameIdSchema.parse(gameId);
    return await searchGameProducts(new ObjectId(validatedGameId), query, {
      leavesOnly: options?.leavesOnly,
    });
  } catch (error) {
    console.error("Erreur lors de la recherche de produits:", error);
    return [];
  }
}

/** Un produit complet, pour en saisir une variante (« Variante de »). */
export async function getProductForVariant(gameId: string, productId: string): Promise<GameProductDetail | null> {
  try {
    await requireAdmin();
    const validatedGameId = gameIdSchema.parse(gameId);
    return await getGameProduct(new ObjectId(validatedGameId), productId);
  } catch (error) {
    console.error("Erreur lors de la lecture du produit:", error);
    return null;
  }
}

/** L'identifiant de l'administrateur connecté, ou `null`. */
async function adminId(): Promise<string | null> {
  try {
    return (await requireAdmin()).user.id;
  } catch {
    return null;
  }
}

const FORBIDDEN: SaveProductResult = { success: false, error: "Accès non autorisé" };

export async function createGameProduct(gameId: string, input: unknown): Promise<SaveProductResult> {
  const actorId = await adminId();
  return actorId ? createGameProductAs(actorId, gameId, input) : FORBIDDEN;
}

export async function updateGameProduct(
  gameId: string,
  currentId: string,
  input: unknown
): Promise<SaveProductResult> {
  const actorId = await adminId();
  return actorId ? updateGameProductAs(actorId, gameId, currentId, input) : FORBIDDEN;
}

export async function deleteGameProduct(gameId: string, productId: string): Promise<SaveProductResult> {
  return (await adminId()) ? deleteGameProductAs(gameId, productId) : FORBIDDEN;
}

export async function countProducts(gameId: string): Promise<number> {
  try {
    await requireAdmin();
    const validatedGameId = gameIdSchema.parse(gameId);
    return await countGameProducts(new ObjectId(validatedGameId));
  } catch {
    return 0;
  }
}

/**
 * Édition en cours d'un jeu : celle que les catalogues montrent par défaut.
 *
 * Elle se règle ici, au-dessus du catalogue qu'elle gouverne, et non dans la
 * fiche du jeu : c'est en voyant combien de produits portent quelle édition —
 * et combien n'en portent aucune — qu'on sait ce qu'on est en train de cacher.
 *
 * La chaîne vide vaut « ce jeu n'a pas d'éditions » et retire le champ. La
 * valeur n'est pas contrainte à celles du catalogue : on peut désigner l'édition
 * à venir avant d'avoir étiqueté le moindre produit.
 */
export async function saveCurrentProductEdition(gameId: string, edition: string): Promise<SaveProductResult> {
  try {
    await requireAdmin();
    const validatedGameId = gameIdSchema.parse(gameId);
    const validated = currentProductEditionSchema.parse(edition);

    const game = await getGameById(validatedGameId);
    if (!game) {
      return { success: false, error: "Jeu introuvable" };
    }

    await setCurrentProductEdition(validatedGameId, validated || null);

    revalidateProduct(game.slug);
    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de l'enregistrement de l'édition en cours:", error);
    return { success: false, error: "Erreur lors de l'enregistrement de l'édition en cours" };
  }
}

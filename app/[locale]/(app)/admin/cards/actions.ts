"use server";

import { ObjectId } from "mongodb";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import { cardIdExists, searchGameCards, type GameCardSummary } from "@/lib/db/cards.ts";
import { gameIdSchema } from "@/lib/schemas/game.schema.ts";
import {
  addPrintingToGameCardsAs,
  createGameCardAs,
  reindexGameCardsAs,
  updateGameCardAs,
  type BulkPrintingResult,
  type CardPayload,
  type ReindexResult,
  type SaveCardResult,
} from "@/lib/admin/cards.ts";

export type { BulkPrintingResult, ReindexResult, SaveCardResult };

export async function checkCardIdAvailability(
  gameId: string,
  cardId: string,
  /** Identifiant actuel en édition : il ne doit pas se signaler lui-même comme pris. */
  currentCardId?: string
): Promise<{ available: boolean }> {
  await requireAdmin();

  const validatedGameId = gameIdSchema.parse(gameId);
  const trimmed = cardId.trim();
  if (!trimmed) {
    return { available: false };
  }
  if (currentCardId && trimmed === currentCardId) {
    return { available: true };
  }

  return { available: !(await cardIdExists(new ObjectId(validatedGameId), trimmed)) };
}

export async function searchCards(gameId: string, query: string): Promise<GameCardSummary[]> {
  await requireAdmin();

  const validatedGameId = gameIdSchema.parse(gameId);
  return searchGameCards(new ObjectId(validatedGameId), query);
}

/** L'identifiant de l'administrateur connecté, ou `null`. */
async function adminId(): Promise<string | null> {
  try {
    return (await requireAdmin()).user.id;
  } catch {
    return null;
  }
}

const FORBIDDEN = { success: false, error: "Accès non autorisé" } as const;

/** Voir `reindexGameCardsAs` (`lib/admin/cards.ts`). */
export async function reindexGameCards(gameId: string): Promise<ReindexResult> {
  return (await adminId()) ? reindexGameCardsAs(gameId) : FORBIDDEN;
}

export async function createGameCard(gameId: string, data: CardPayload): Promise<SaveCardResult> {
  const actorId = await adminId();
  return actorId ? createGameCardAs(actorId, gameId, data) : FORBIDDEN;
}

export async function updateGameCard(
  gameId: string,
  currentCardId: string,
  data: CardPayload
): Promise<SaveCardResult> {
  const actorId = await adminId();
  return actorId ? updateGameCardAs(actorId, gameId, currentCardId, data) : FORBIDDEN;
}

/** Voir `addPrintingToGameCardsAs` (`lib/admin/cards.ts`). */
export async function addPrintingToGameCards(
  gameId: string,
  input: { cardIds: string; printing: { name: string; foil?: boolean; image?: string }; replaceExisting: boolean }
): Promise<BulkPrintingResult> {
  const actorId = await adminId();
  return actorId ? addPrintingToGameCardsAs(actorId, gameId, input) : FORBIDDEN;
}

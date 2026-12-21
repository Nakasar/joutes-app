"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { canAnalyzeDeckListImages } from "@/lib/games/deck-image-access";
import type { DeckCheckResult, DeckCheckSeenCard } from "@/lib/deck-check/compare";
import { DECK_CHECK_MAX_PHOTOS } from "@/lib/deck-check/games";
import {
  readDeckCheckListPhoto,
  readDeckCheckSpreadPhoto,
  requireDeckCheckGame,
  runDeckCheckComparison,
} from "@/lib/deck-check/service";
import type { SpreadReading } from "@/lib/deck-check/vision";
import { insertDeckCheck, type DeckCheckRecord } from "@/lib/db/deck-checks";
import { getPlayerById, requireTournament, updateDecklist } from "@/lib/db/tournaments";

/**
 * Le deck check lit des photos avec un modèle facturé à l'appel : il est
 * réservé aux mêmes personnes que la lecture d'une liste par photo.
 */
async function requireDeckChecker(): Promise<string> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user || !canAnalyzeDeckListImages(session.user.email)) {
    throw new Error("Réservé aux administrateurs");
  }
  return session.user.id;
}

export async function readDeckCheckListPhotoAction(gameSlug: string, image: string): Promise<{ text: string }> {
  await requireDeckChecker();
  return readDeckCheckListPhoto(gameSlug, image);
}

export async function readDeckCheckSpreadPhotoAction(gameSlug: string, image: string): Promise<SpreadReading> {
  await requireDeckChecker();
  return readDeckCheckSpreadPhoto(gameSlug, image);
}

/** Compare la liste aux cartes vues. Rejouée à chaque correction de l'arbitre : rien n'est enregistré. */
export async function compareDeckCheckAction(
  gameSlug: string,
  listText: string,
  seen: DeckCheckSeenCard[]
): Promise<DeckCheckResult> {
  await requireDeckChecker();
  return runDeckCheckComparison(gameSlug, listText, seen);
}

/**
 * Enregistre un contrôle sur la fiche du joueur. Le résultat est recalculé ici
 * plutôt que repris du navigateur. Marquer la liste vérifiée n'est permis
 * qu'à un contrôle conforme.
 */
export async function saveDeckCheckAction(input: {
  gameSlug: string;
  tournamentId: string;
  playerId: string;
  listText: string;
  seen: DeckCheckSeenCard[];
  photoCount: number;
  markChecked: boolean;
}): Promise<DeckCheckRecord> {
  const userId = await requireDeckChecker();
  const tournament = await requireTournament(input.tournamentId);
  const player = await getPlayerById(tournament.id, input.playerId);
  if (!player) throw new Error("Joueur introuvable");

  const game = await requireDeckCheckGame(input.gameSlug);
  if (tournament.gameId && tournament.gameId !== game.id) throw new Error("Ce tournoi ne se joue pas à ce jeu");

  const result = await runDeckCheckComparison(input.gameSlug, input.listText, input.seen);
  const record = await insertDeckCheck({
    tournamentId: tournament.id,
    playerId: player.id,
    gameSlug: input.gameSlug,
    createdBy: userId,
    mode: "server",
    photoCount: Math.max(0, Math.min(DECK_CHECK_MAX_PHOTOS, Math.trunc(input.photoCount) || 0)),
    listedTotal: result.listedTotal,
    seenTotal: result.seenTotal,
    missing: result.missing,
    extra: result.extra,
    doubts: result.doubts.length,
    conform: result.conform,
    discrepancies: result.rows
      .filter((row) => row.status !== "ok")
      .map(({ name, listed, seen, status }) => ({ name, listed, seen, status })),
    corrections: input.seen.filter((card) => card.forcedKey).length,
  });

  if (input.markChecked && result.conform) {
    await updateDecklist(tournament.id, player.id, { checked: true }, userId);
  }

  return record;
}

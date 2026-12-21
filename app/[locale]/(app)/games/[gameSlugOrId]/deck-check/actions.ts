"use server";

import { headers } from "next/headers";
import { del } from "@vercel/blob";
import { auth } from "@/lib/auth";
import { canAnalyzeDeckListImages } from "@/lib/games/deck-image-access";
import { DECK_IMAGE_PATH_PREFIX } from "@/lib/games/deck-images";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { loadDeckCheckIdentities } from "@/lib/deck-check/catalog";
import { compareDeckCheck, type DeckCheckResult, type DeckCheckSeenCard } from "@/lib/deck-check/compare";
import { DECK_CHECK_MAX_PHOTOS, isDeckCheckGame } from "@/lib/deck-check/games";
import { parseDeckCheckList, stringifyDeckCheckList, type DeckCheckListLine } from "@/lib/deck-check/list";
import { readListPhoto, readSpreadPhoto, type SpreadReading } from "@/lib/deck-check/vision";
import { insertDeckCheck, type DeckCheckRecord } from "@/lib/db/deck-checks";
import { getPlayerById, requireTournament, updateDecklist } from "@/lib/db/tournaments";
import {
  getDeckFromPiltover,
  getDeckFromPiltoverCode,
  type DeckList,
} from "@/app/[locale]/(app)/games/riftbound/deck-checker/action";

const BLOB_PREFIX = `https://uiez8a3cxaj4q4wl.public.blob.vercel-storage.com/${DECK_IMAGE_PATH_PREFIX}`;
// Une photo réduite par le navigateur tient largement là-dedans ; au-delà, elle
// passe par le magasin de blobs.
const MAX_DATA_URL_LENGTH = 4_000_000;
const MAX_SEEN_CARDS = 400;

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

async function requireGame(gameSlug: string) {
  if (!isDeckCheckGame(gameSlug)) throw new Error("Ce jeu n'a pas de deck check");
  const game = await readGameBySlugOrId(gameSlug);
  if (!game) throw new Error("Jeu introuvable");
  return game;
}

function checkImage(image: string): void {
  if (image.startsWith("data:image/")) {
    if (image.length > MAX_DATA_URL_LENGTH) throw new Error("Photo trop lourde");
    return;
  }
  if (!image.startsWith(BLOB_PREFIX)) throw new Error("Photo refusée");
}

/** Une photo déposée n'est gardée que le temps de sa lecture. */
async function forget(image: string) {
  if (!image.startsWith(BLOB_PREFIX)) return;
  try {
    await del(image);
  } catch (error) {
    console.warn("Photo de deck check non effacée", error);
  }
}

export async function readDeckCheckListPhotoAction(gameSlug: string, image: string): Promise<{ text: string }> {
  await requireDeckChecker();
  const game = await requireGame(gameSlug);
  checkImage(image);
  try {
    const lines = await readListPhoto(image, game.name);
    return { text: stringifyDeckCheckList(lines) };
  } finally {
    await forget(image);
  }
}

export async function readDeckCheckSpreadPhotoAction(gameSlug: string, image: string): Promise<SpreadReading> {
  await requireDeckChecker();
  const game = await requireGame(gameSlug);
  checkImage(image);
  try {
    return await readSpreadPhoto(image, game.name);
  } finally {
    await forget(image);
  }
}

function linesFromDeckList(deck: DeckList): DeckCheckListLine[] {
  return (Object.keys(deck) as (keyof DeckList)[]).flatMap((section) =>
    deck[section].map((card) => ({ name: card.name, quantity: card.quantity, section }))
  );
}

/**
 * La liste déclarée. Riftbound accepte aussi, comme son vérificateur, un lien
 * Piltover Archive ou un code de deck.
 */
async function listLines(gameSlug: string, text: string): Promise<DeckCheckListLine[]> {
  const input = text.trim();
  if (gameSlug === "riftbound") {
    if (input.startsWith("https://piltoverarchive.com/decks/view/")) {
      return linesFromDeckList(await getDeckFromPiltover(input.split("/").at(-1)!));
    }
    if (input && !/\s/.test(input)) {
      return linesFromDeckList(await getDeckFromPiltoverCode(input));
    }
  }
  return parseDeckCheckList(input);
}

function sanitizeSeen(seen: DeckCheckSeenCard[]): DeckCheckSeenCard[] {
  if (!Array.isArray(seen) || seen.length > MAX_SEEN_CARDS) throw new Error("Trop de cartes");
  return seen.map((card) => ({
    title: String(card.title ?? "").slice(0, 120),
    subtitle: card.subtitle ? String(card.subtitle).slice(0, 120) : null,
    photo: Number(card.photo) || 1,
    column: typeof card.column === "number" ? card.column : null,
    legible: Boolean(card.legible),
    forcedKey: card.forcedKey ? String(card.forcedKey).slice(0, 200) : null,
  }));
}

async function runComparison(gameSlug: string, listText: string, seen: DeckCheckSeenCard[]) {
  const game = await requireGame(gameSlug);
  const [identities, lines] = await Promise.all([loadDeckCheckIdentities(game.id), listLines(gameSlug, listText)]);
  if (!lines.length) throw new Error("La liste est vide");
  return compareDeckCheck(identities, lines, sanitizeSeen(seen));
}

/** Compare la liste aux cartes vues. Rejouée à chaque correction de l'arbitre : rien n'est enregistré. */
export async function compareDeckCheckAction(
  gameSlug: string,
  listText: string,
  seen: DeckCheckSeenCard[]
): Promise<DeckCheckResult> {
  await requireDeckChecker();
  return runComparison(gameSlug, listText, seen);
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

  const game = await requireGame(input.gameSlug);
  if (tournament.gameId && tournament.gameId !== game.id) throw new Error("Ce tournoi ne se joue pas à ce jeu");

  const result = await runComparison(input.gameSlug, input.listText, input.seen);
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

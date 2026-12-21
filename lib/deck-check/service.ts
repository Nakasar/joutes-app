import "server-only";

import { del } from "@vercel/blob";
import { DECK_IMAGE_PATH_PREFIX } from "@/lib/games/deck-images";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { loadDeckCheckIdentities } from "@/lib/deck-check/catalog";
import { compareDeckCheck, type DeckCheckResult, type DeckCheckSeenCard } from "@/lib/deck-check/compare";
import { isDeckCheckGame } from "@/lib/deck-check/games";
import { parseDeckCheckList, stringifyDeckCheckList, type DeckCheckListLine } from "@/lib/deck-check/list";
import { readListPhoto, readSpreadPhoto, type SpreadReading } from "@/lib/deck-check/vision";
import {
  getDeckFromPiltover,
  getDeckFromPiltoverCode,
  type DeckList,
} from "@/app/[locale]/(app)/games/riftbound/deck-checker/action";

/**
 * Ce que font les actions du site et les routes de l'app mobile, une fois
 * l'appelant reconnu : lire une photo, comparer. Chacune vérifie l'accès à sa
 * façon (session du navigateur ou cookie de l'app), puis passe ici.
 */

/** Refus que l'appelant peut montrer tel quel. */
export class DeckCheckError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "DeckCheckError";
  }
}

const BLOB_PREFIX = `https://uiez8a3cxaj4q4wl.public.blob.vercel-storage.com/${DECK_IMAGE_PATH_PREFIX}`;
// Une photo réduite par le navigateur tient largement là-dedans ; au-delà, elle
// passe par le magasin de blobs.
const MAX_DATA_URL_LENGTH = 4_000_000;
const MAX_SEEN_CARDS = 400;

/** Le jeu, par son slug ou son id, s'il a un deck check. */
export async function requireDeckCheckGame(gameSlugOrId: string) {
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game) throw new DeckCheckError("Jeu introuvable", 404);
  if (!isDeckCheckGame(game.slug)) throw new DeckCheckError("Ce jeu n'a pas de deck check", 404);
  return game;
}

export function checkDeckCheckImage(image: unknown): asserts image is string {
  if (typeof image !== "string") throw new DeckCheckError("Photo manquante");
  if (image.startsWith("data:image/")) {
    if (image.length > MAX_DATA_URL_LENGTH) throw new DeckCheckError("Photo trop lourde");
    return;
  }
  if (!image.startsWith(BLOB_PREFIX)) throw new DeckCheckError("Photo refusée");
}

/** Une photo déposée n'est gardée que le temps de sa lecture. */
export async function forgetDeckCheckImage(image: string) {
  if (!image.startsWith(BLOB_PREFIX)) return;
  try {
    await del(image);
  } catch (error) {
    console.warn("Photo de deck check non effacée", error);
  }
}

export async function readDeckCheckListPhoto(gameSlug: string, image: unknown): Promise<{ text: string }> {
  const game = await requireDeckCheckGame(gameSlug);
  checkDeckCheckImage(image);
  try {
    const lines = await readListPhoto(image, game.name);
    return { text: stringifyDeckCheckList(lines) };
  } finally {
    await forgetDeckCheckImage(image);
  }
}

export async function readDeckCheckSpreadPhoto(gameSlug: string, image: unknown): Promise<SpreadReading> {
  const game = await requireDeckCheckGame(gameSlug);
  checkDeckCheckImage(image);
  try {
    return await readSpreadPhoto(image, game.name);
  } finally {
    await forgetDeckCheckImage(image);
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

function sanitizeSeen(seen: unknown): DeckCheckSeenCard[] {
  if (!Array.isArray(seen) || seen.length > MAX_SEEN_CARDS) throw new DeckCheckError("Trop de cartes");
  return (seen as (Partial<DeckCheckSeenCard> | null)[]).map((raw) => raw ?? {}).map((card) => ({
    title: String(card.title ?? "").slice(0, 120),
    subtitle: card.subtitle ? String(card.subtitle).slice(0, 120) : null,
    photo: Number(card.photo) || 1,
    column: typeof card.column === "number" ? card.column : null,
    legible: Boolean(card.legible),
    forcedKey: card.forcedKey ? String(card.forcedKey).slice(0, 200) : null,
  }));
}

export async function runDeckCheckComparison(
  gameSlug: string,
  listText: unknown,
  seen: unknown
): Promise<DeckCheckResult> {
  if (typeof listText !== "string" || listText.length > 20_000) throw new DeckCheckError("Liste invalide");
  const game = await requireDeckCheckGame(gameSlug);
  const [identities, lines] = await Promise.all([loadDeckCheckIdentities(game.id), listLines(game.slug ?? "", listText)]);
  if (!lines.length) throw new DeckCheckError("La liste est vide");
  return compareDeckCheck(identities, lines, sanitizeSeen(seen));
}


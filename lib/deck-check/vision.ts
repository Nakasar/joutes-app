import "server-only";

import { generateObject } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { readDeckImageModel } from "@/lib/games/deck-image-model";
import type { DeckCheckListLine } from "./list";

/**
 * Ce que le modèle rend d'une photo des cartes étalées. Une entrée par carte
 * physique : deux exemplaires sont deux entrées, c'est le décompte qui compte.
 * Le total à part sert de garde-fou : un écart entre les deux dit que le
 * modèle a sauté ou doublé des cartes.
 */
const spreadSchema = z.object({
  cards: z.array(
    z.object({
      title: z.string(),
      subtitle: z.string().nullable(),
      column: z.number().int().nullable(),
      legible: z.boolean(),
    })
  ),
  total: z.number().int(),
});

const listSchema = z.object({
  cards: z.array(
    z.object({
      quantity: z.number().int(),
      name: z.string(),
      section: z.string().nullable(),
    })
  ),
});

export type SpreadReading = {
  cards: { title: string; subtitle: string | null; column: number | null; legible: boolean }[];
  total: number;
};

function spreadPrompt(gameName: string): string {
  return `This photo was taken by a judge during a deck check of the trading card game "${gameName}". The player's cards are laid out on a table, usually in overlapping columns where only the top band of each card (its title) is visible, except for the last card of each column.

List EVERY card you can see, one entry per physical card, column by column from left to right, and from top to bottom inside a column.
- title: the card's title exactly as printed, in the language printed on the card. Never translate it, never correct it to a name you know.
- subtitle: the smaller line printed right under or next to the title (unique characters, leaders, champions…), if you can read it; otherwise null.
- column: the column number, starting at 1 on the left; null if the cards are not in columns.
- legible: true only if you can read the whole title with confidence. If it is partly hidden, cut or blurry, give what you can read and set legible to false. Do not guess.
Two copies of the same card are two entries: never merge them, never skip a duplicate. Ignore anything that is not a card (sleeves boxes, dice, tokens, playmat).
total: how many cards you can see in the photo, counted independently.`;
}

function listPrompt(gameName: string): string {
  return `This photo shows a decklist for the trading card game "${gameName}" (handwritten, printed, or a screenshot).
Return every card of the list with its quantity, exactly as written (keep the language, do not translate or correct names). When a card is written without quantity, its quantity is 1.
section: the heading the card is listed under (Leader, Base, Deck, Sideboard, Legend, Champion, Runes, Battlefields…), or null.`;
}

/** Les titres lus sur une photo des cartes étalées. `image` : URL ou data URL. */
export async function readSpreadPhoto(image: string, gameName: string): Promise<SpreadReading> {
  const { object } = await generateObject({
    model: openai(await readDeckImageModel()),
    schema: spreadSchema,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: spreadPrompt(gameName) },
          { type: "image", image },
        ],
      },
    ],
  });

  return {
    cards: object.cards
      .map((card) => ({
        title: card.title.trim(),
        subtitle: card.subtitle?.trim() || null,
        column: card.column ?? null,
        legible: card.legible,
      }))
      .filter((card) => card.title.length > 0),
    total: object.total,
  };
}

/** La liste déclarée, lue sur une photo. */
export async function readListPhoto(image: string, gameName: string): Promise<DeckCheckListLine[]> {
  const { object } = await generateObject({
    model: openai(await readDeckImageModel()),
    schema: listSchema,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: listPrompt(gameName) },
          { type: "image", image },
        ],
      },
    ],
  });

  return object.cards
    .filter((card) => card.name.trim() && card.quantity > 0)
    .map((card) => ({
      name: card.name.trim(),
      quantity: card.quantity,
      ...(card.section?.trim() ? { section: card.section.trim().toLowerCase() } : {}),
    }));
}

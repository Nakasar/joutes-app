import type { DeckCards, DeckCardEntry } from "@/lib/decks/contents";
import type { DnpClass, DnpDeckList } from "@/lib/engine/dnp/types";

/** Ce qui empêche de traduire un deck Joutes en liste pour le moteur. */
export type DnpDeckProblem = "unknownCard" | "noEsbroufe";

export type DnpDeckOutcome = { list: DnpDeckList | null; problems: DnpDeckProblem[] };

/**
 * Traduit le contenu d'un deck Donjon & Procrastination en liste pour le
 * moteur. L'Esbroufe se reconnaît à sa classe, où qu'elle soit rangée ; la
 * réserve (`sideboard`) ne se joue pas. Le deck n'est pas jugé ici : taille et
 * exemplaires sont vérifiés par le moteur (`dnp_validate_deck`).
 */
export function toDnpDeck(cards: DeckCards | undefined, classOf: (code: string) => DnpClass | undefined): DnpDeckOutcome {
  const problems: DnpDeckProblem[] = [];
  const main: string[] = [];
  let esbroufe: string | null = null;

  for (const [zone, entries] of Object.entries(cards ?? {}) as [string, DeckCardEntry[] | undefined][]) {
    if (zone === "sideboard") continue;
    for (const entry of entries ?? []) {
      const code = entry.cardId.trim();
      const cls = classOf(code);
      if (!cls) {
        if (!problems.includes("unknownCard")) problems.push("unknownCard");
        continue;
      }
      if (cls === "esbroufe") {
        esbroufe ??= code;
        continue;
      }
      for (let i = 0; i < Math.max(0, Math.floor(entry.quantity)); i++) main.push(code);
    }
  }

  if (!esbroufe) return { list: null, problems: [...problems, "noEsbroufe"] };
  return { list: { cards: main, esbroufe }, problems };
}

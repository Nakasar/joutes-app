import type { DeckCards, DeckCardEntry } from "@/lib/decks/contents";
import type { NeuroDeckList, NeuroKind } from "@/lib/engine/neuro/types";

/** Ce qui empêche de traduire un deck Joutes en liste pour le moteur. */
export type NeuroDeckProblem = "unknownCard" | "noMainframe";

export type NeuroDeckOutcome = { list: NeuroDeckList | null; problems: NeuroDeckProblem[] };

/**
 * Traduit le contenu d'un deck NeuroScape en liste pour le moteur. Le
 * Mainframe se reconnaît à son type, où qu'il soit rangé ; la réserve
 * (`sideboard`) ne se joue pas. Les RAM ne sont pas des cartes du deck : le
 * moteur en donne 25 à chacun. Taille et exemplaires sont vérifiés par le
 * moteur (`neuro_validate_deck`).
 */
export function toNeuroDeck(cards: DeckCards | undefined, kindOf: (code: string) => NeuroKind | undefined): NeuroDeckOutcome {
  const problems: NeuroDeckProblem[] = [];
  const main: string[] = [];
  let mainframe: string | null = null;

  for (const [zone, entries] of Object.entries(cards ?? {}) as [string, DeckCardEntry[] | undefined][]) {
    if (zone === "sideboard") continue;
    for (const entry of entries ?? []) {
      const code = entry.cardId.trim();
      const kind = kindOf(code);
      if (!kind) {
        if (!problems.includes("unknownCard")) problems.push("unknownCard");
        continue;
      }
      if (kind === "Ram") continue;
      if (kind === "Mainframe") {
        mainframe ??= code;
        continue;
      }
      for (let i = 0; i < Math.max(0, Math.floor(entry.quantity)); i++) main.push(code);
    }
  }

  if (!mainframe) return { list: null, problems: [...problems, "noMainframe"] };
  return { list: { mainframe, cards: main }, problems };
}

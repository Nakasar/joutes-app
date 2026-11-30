import type { CardOrientation } from "@/lib/types/card";

/**
 * Les autres impressions d'une carte : les documents du catalogue qui sont la
 * même carte sous une autre illustration ou dans une autre extension.
 *
 * Deux façons de décrire les variantes coexistent sur le site :
 *
 * - **dans la carte** (`printings`) : Flesh and Blood, Cyberpunk, et les
 *   variantes saisies dans l'administration. Une seule fiche, ses variantes
 *   dessous ;
 * - **une carte par impression** : la source de Star Wars: Unlimited publie
 *   l'hyperespace, le showcase ou la promo d'une carte comme autant de cartes,
 *   chacune avec son propre numéro (SHD-318, SHD-42, IC27-225…), et celle de
 *   Riftbound fait de même pour ses illustrations alternatives (OGN-066a) et
 *   ses signées (SFD-227*). Rien ne les relie dans la source.
 *
 * Pour ces jeux-là, une même carte se reconnaît à son nom complet (titre et
 * sous-titre) et à son type : un nom n'y désigne jamais deux cartes
 * différentes. Ce n'est pas vrai partout — en Flesh and Blood, les trois
 * couleurs de « Snatch » portent le même nom —, d'où la liste des jeux.
 */
export const SAME_NAME_PRINTING_GAMES: readonly string[] = ["swu", "riftbound"];

export function hasSameNamePrintings(gameSlug: string | undefined): boolean {
  return gameSlug !== undefined && SAME_NAME_PRINTING_GAMES.includes(gameSlug);
}

/** Ce qu'il faut d'une carte pour retrouver ses autres impressions. */
export type PrintedCardKey = {
  id: string;
  name: string;
  type?: string;
  lang?: string;
};

/**
 * Le filtre Mongo des autres impressions, hors `gameId`. Même langue : une
 * traduction n'est pas une variante, et le catalogue en a sa propre fiche.
 */
export function otherPrintingsFilter(card: PrintedCardKey): Record<string, unknown> {
  return {
    name: card.name,
    id: { $ne: card.id },
    ...(card.type ? { type: card.type } : {}),
    ...(card.lang ? { lang: card.lang } : {}),
  };
}

export type OtherPrinting = {
  id: string;
  name: string;
  image: string;
  setCode: string;
  collectorNumber: string;
  rarity?: string;
  /** Type de variante de la source, quand elle le donne (`Hyperspace`, `Showcase`…). */
  variant?: string;
  foil?: boolean;
  orientation?: CardOrientation;
};

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Par extension, puis par numéro de collection lu comme un nombre (`42` avant `318`). */
export function sortPrintings<T extends { setCode: string; collectorNumber: string }>(printings: T[]): T[] {
  return [...printings].sort(
    (a, b) => collator.compare(a.setCode ?? "", b.setCode ?? "") || collator.compare(a.collectorNumber ?? "", b.collectorNumber ?? "")
  );
}

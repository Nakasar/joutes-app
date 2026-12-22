/** Un deck forgé, tel que le moteur le livre (`forged_decks`, `swu_forged_decks`…). */
export type ForgedDeck<L> = { name: string; deck: L };

/**
 * Un deck optimisé tiré au sort parmi ceux que les robots du moteur ont mis au
 * point en les jouant. `json` : la liste rendue par le moteur.
 */
export function drawForgedDeck<L>(json: string, random: () => number = Math.random): L | null {
  const decks = JSON.parse(json) as ForgedDeck<L>[];
  return decks[Math.floor(random() * decks.length)]?.deck ?? null;
}

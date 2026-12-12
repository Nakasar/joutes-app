/**
 * Les cartes de NeuroScape telles que la table les affiche. Le moteur reprend
 * les identifiants du catalogue Joutes (« GEN12 »).
 */

import type { NeuroDmg, NeuroKind } from "@/lib/engine/neuro/types";

export type NeuroTableCard = {
  code: string;
  /** Le rang de la carte dans le moteur : son numéro dans les questions qui montrent des cartes. */
  def: number;
  name: string;
  kind: NeuroKind;
  /** Script, Virus, Cyberware, Tarot… ; « None » pour un personnage. */
  class: string;
  cost: number | null;
  atk: number | null;
  def_value: number | null;
  dmg: NeuroDmg | null;
  factions: string[];
  swift: boolean;
  image?: string;
  text?: string;
  token: boolean;
  playable: boolean;
};

export type NeuroTableCards = Record<string, NeuroTableCard>;

/** La couleur de chaque faction, pour les pastilles. */
export const NEURO_FACTION_HEX: Record<string, string> = {
  hacker: "#3df5a7",
  cybernetic: "#4cc9f0",
  corpo: "#f6f740",
  dustrunner: "#ff9f1c",
  mystic: "#c77dff",
  thrasher: "#ff5c8a",
  nanobot: "#b8c4c2",
  wonderland: "#ff8fe0",
  anarchist: "#ff6b35",
};

/** Ce que la liste des decks lit d'un Mainframe : nom, vignette, factions. */
export function neuroPickerCards(cards: NeuroTableCards): Record<string, { name: string; image?: string; domains: string[] }> {
  return Object.fromEntries(
    Object.values(cards).map((card) => [
      card.code,
      { name: card.name, image: card.image, domains: card.factions.map((faction) => faction.toLowerCase()) },
    ]),
  );
}

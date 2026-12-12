/**
 * Les cartes de Donjon & Procrastination telles que la table les affiche. Le
 * moteur reprend les identifiants du catalogue Joutes (« S1-15 »).
 */

import type { DnpClass } from "@/lib/engine/dnp/types";

export type DnpTableCard = {
  code: string;
  /** Son numéro dans le catalogue du moteur : c'est lui que les évènements citent. */
  def: number;
  name: string;
  class: DnpClass;
  /** La valeur imprimée ; négative pour un Soutien, absente pour une Esbroufe. */
  value: number | null;
  image?: string;
  text?: string;
  rarity?: string;
  /** Faux pour une carte que le moteur ne sait pas jouer. */
  playable: boolean;
};

export type DnpTableCards = Record<string, DnpTableCard>;

/** Le nom de chaque classe, tel que les cartes l'impriment. */
export const DNP_CLASS_NAME: Record<DnpClass, string> = {
  force: "Force",
  agilite: "Agilité",
  magie: "Magie",
  soutien: "Soutien",
  epique: "Épique",
  esbroufe: "Esbroufe",
};

/** La couleur de chaque classe, pour les pastilles. */
export const DNP_CLASS_HEX: Record<string, string> = {
  force: "#f0668a",
  agilite: "#4aa8e8",
  magie: "#a77bf0",
  soutien: "#f2b632",
  epique: "#f08a3c",
  esbroufe: "#8c7ab8",
};

/** La roue de dominance (livret p. 4) : chaque classe bat la suivante. */
export const DNP_WHEEL: DnpClass[] = ["force", "agilite", "magie"];

/** Ce que la liste des decks lit d'une Esbroufe : nom et vignette. */
export function dnpPickerCards(cards: DnpTableCards): Record<string, { name: string; image?: string; domains: string[] }> {
  return Object.fromEntries(
    Object.values(cards).map((card) => [card.code, { name: card.name, image: card.image, domains: [card.class] }]),
  );
}

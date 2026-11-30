/**
 * Exemplaire d'un livre de jeu de rôle.
 *
 * C'est le pendant, pour une gamme de jeu de rôle, de l'état de peinture d'une
 * figurine (`paint-states.ts`) : ce qu'un rôliste veut savoir d'un exemplaire,
 * ce n'est pas s'il est peint, mais **sous quelle forme** il l'a et **dans quel
 * état** il est. Les deux axes sont indépendants — un PDF n'a pas d'état, d'où
 * l'état facultatif.
 */
export const BOOK_FORMATS = {
  print: "Papier",
  pdf: "PDF",
  printAndPdf: "Papier + PDF",
} as const;

export type BookFormatKey = keyof typeof BOOK_FORMATS;

export const BOOK_FORMAT_KEYS = Object.keys(BOOK_FORMATS) as BookFormatKey[];

/** Format d'un exemplaire qui vient d'être ajouté : un livre posé sur l'étagère. */
export const DEFAULT_BOOK_FORMAT: BookFormatKey = "print";

/** Vrai si l'exemplaire a une version papier, la seule qui ait un état. */
export function hasPrint(format: BookFormatKey | undefined): boolean {
  return format === undefined || format === "print" || format === "printAndPdf";
}

/**
 * État d'un livre papier, du meilleur au moins bon : l'ordre de déclaration
 * fait foi. Les termes sont ceux des petites annonces d'occasion, que tout
 * rôliste qui revend ou rachète une gamme connaît.
 */
export const BOOK_CONDITIONS = {
  new: "Neuf",
  veryGood: "Très bon",
  good: "Bon",
  worn: "Abîmé",
} as const;

export type BookConditionKey = keyof typeof BOOK_CONDITIONS;

export const BOOK_CONDITION_KEYS = Object.keys(BOOK_CONDITIONS) as BookConditionKey[];

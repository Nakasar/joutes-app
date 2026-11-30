/**
 * Attributs d'un produit de gamme de jeu de rôle.
 *
 * Ce sont des **attributs** de produit, pas des champs : ils héritent ainsi de
 * la saisie, du relevé des facettes et de la syntaxe de recherche du catalogue
 * (`lang:FR`, `category:"Livre de base"`), et une correction manuelle survit
 * aux imports, qui n'écrivent que les attributs qu'ils connaissent.
 *
 * Les clés respectent `cardAttributeKeySchema` (ASCII, sans accent).
 */
export const RPG_ATTRIBUTES = {
  /** Langue de l'impression, en majuscules : `FR`, `EN`. */
  lang: "lang",
  /** Catégorie lisible, l'une de `RPG_CATEGORIES`. */
  category: "category",
  /**
   * Identifiant du **titre**, commun à la version originale et à ses
   * traductions (`eote-core-rulebook`). C'est lui qui permet de compter un
   * livre une seule fois, qu'on l'ait en VF, en VO ou dans les deux.
   */
  work: "work",
  isbn: "isbn",
  /** Date de sortie, `AAAA-MM-JJ` ou `AAAA-MM` selon ce que la source donne. */
  releaseDate: "releaseDate",
  pages: "pages",
  publisher: "publisher",
  /** Référence de l'éditeur (`ESSWE07FR`), quand la source en donne une. */
  sku: "sku",
} as const;

/**
 * Attributs qui **identifient** un produit plutôt qu'ils ne le classent : chacun
 * a presque autant de valeurs que de produits, et une pastille « ESSWE07FR »
 * dans la colonne de filtres ne servirait à personne. Ils restent cherchables
 * dans la barre de recherche (`isbn:…`), mais ne deviennent pas des facettes.
 */
export const IDENTITY_ATTRIBUTES: readonly string[] = [
  RPG_ATTRIBUTES.work,
  RPG_ATTRIBUTES.isbn,
  RPG_ATTRIBUTES.sku,
  RPG_ATTRIBUTES.releaseDate,
  RPG_ATTRIBUTES.pages,
];

/**
 * Intitulés des attributs de jeu de rôle dans la colonne de filtres. Les clés
 * sont ASCII et anglaises (`category`) ; sans cette table, la colonne
 * afficherait « Category » au-dessus de « Livre de base ».
 */
export const PRODUCT_ATTRIBUTE_LABELS: Readonly<Record<string, string>> = {
  [RPG_ATTRIBUTES.lang]: "Langue",
  [RPG_ATTRIBUTES.category]: "Catégorie",
};

/**
 * Catégories d'un produit de jeu de rôle, écrites telles quelles en attribut :
 * ce sont elles que la colonne de filtres affiche.
 */
export const RPG_CATEGORIES = {
  core: "Livre de base",
  supplement: "Supplément",
  adventure: "Aventure",
  screen: "Écran",
  starter: "Boîte d'initiation",
  dice: "Dés",
  cards: "Cartes",
  accessory: "Accessoire",
} as const;

export type RpgCategoryKey = keyof typeof RPG_CATEGORIES;

/** La valeur d'attribut qui désigne un livre de base. */
export const RPG_CORE_CATEGORY = RPG_CATEGORIES.core;

/** Libellé court d'une langue, pour la tuile : la VF et la VO se distinguent d'un coup d'œil. */
export function langBadge(lang: unknown): string | undefined {
  return typeof lang === "string" && lang.length > 0 ? lang.toUpperCase() : undefined;
}

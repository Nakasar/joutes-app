/**
 * Attributs d'un produit de gamme de jeu de rôle.
 *
 * Ce sont des **attributs** de produit, pas des champs : ils héritent ainsi de
 * la saisie, du relevé des facettes et de la syntaxe de recherche du catalogue
 * (`language:FR`, `category:"Livre de base"`), et une correction manuelle survit
 * aux imports, qui n'écrivent que les attributs qu'ils connaissent.
 *
 * Les clés respectent `cardAttributeKeySchema` (ASCII, sans accent).
 */
export const RPG_ATTRIBUTES = {
  /** Langue de l'impression, en majuscules : `FR`, `EN`. */
  lang: "language",
  /** Catégorie lisible, l'une de `RPG_CATEGORIES`. */
  category: "category",
  /**
   * Identifiant du **titre**, commun à la version originale et à ses
   * traductions (`eote-core-rulebook`). C'est lui qui permet de compter un
   * livre une seule fois, qu'on l'ait en VF, en VO ou dans les deux.
   */
  work: "work",
  isbn: "isbn",
  /**
   * Code-barres EAN-13 d'un produit qui n'a pas d'ISBN : Edge imprime sur ses
   * livres un EAN maison (`3558380…`, `8435407…`). Un code `978`/`979` est un
   * ISBN et va dans `isbn`.
   */
  ean: "ean",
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
 * dans la colonne de filtres ne servirait à personne. Ils restent des champs
 * de la recherche (`isbn:…`), relevés comme facettes cachées (`hidden`), mais
 * n'apparaissent pas dans la colonne de filtres.
 */
export const IDENTITY_ATTRIBUTES: readonly string[] = [
  RPG_ATTRIBUTES.work,
  RPG_ATTRIBUTES.isbn,
  RPG_ATTRIBUTES.ean,
  RPG_ATTRIBUTES.sku,
  RPG_ATTRIBUTES.releaseDate,
  RPG_ATTRIBUTES.pages,
];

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

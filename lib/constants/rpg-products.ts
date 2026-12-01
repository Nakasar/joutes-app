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
  /**
   * Variante d'impression d'un ouvrage : « Collector », « Édition limitée »…
   * Une variante est un produit à part qui partage le `work` de l'impression
   * standard : elle se possède et se scanne à part (son propre code-barres),
   * mais compte pour le même titre dans la complétion. Un produit sans
   * variante est l'impression standard.
   *
   * Ce n'est pas l'**édition** (`edition`), qui dit à quelle version des règles
   * un produit appartient et règle l'« édition en cours » du jeu.
   */
  variant: "variant",
  /**
   * Infos de l'éditeur sur un scénario ou un livre (issue #457), affichées en
   * tête de la fiche. Les nombres deviennent d'eux-mêmes des curseurs de la
   * colonne de filtres (`hoursMax<=4`).
   */
  /** Accroche sans révélation : ce que dit le dos du livre. */
  summary: "summary",
  /** Résumé pour le MJ : masqué sur la fiche derrière « Afficher ». */
  gmSummary: "gmSummary",
  /** Durée annoncée en séances, fourchette (`sessionsMin` seul = durée fixe). */
  sessionsMin: "sessionsMin",
  sessionsMax: "sessionsMax",
  /** Durée annoncée au total, en heures, fourchette. */
  hoursMin: "hoursMin",
  hoursMax: "hoursMax",
  /** Nombre de joueurs conseillé, fourchette. */
  playersMin: "playersMin",
  playersMax: "playersMax",
  /** Niveau conseillé, l'une de `RPG_LEVELS`. */
  level: "level",
  /** Époque ou cadre (« Années 1920 », « Gaslight »). */
  era: "era",
  /** Thèmes, en liste (« Enquête », « Huis clos »). */
  themes: "themes",
  /** Auteurs, en liste. */
  authors: "authors",
  /**
   * Titres des scénarios d'un recueil, en liste. Ce ne sont pas des produits :
   * on ne les achète ni ne les scanne à part, mais le suivi (#460) les coche
   * un par un.
   */
  scenarios: "scenarios",
} as const;

/** Niveaux conseillés d'un scénario, écrits tels quels en attribut. */
export const RPG_LEVELS = ["Initiation", "Tous niveaux", "Confirmé"] as const;

/**
 * Infos de l'éditeur, dans l'ordre du formulaire d'administration : elles ont
 * leur propre section et ne se mêlent pas aux attributs du jeu.
 */
export const EDITOR_INFO_ATTRIBUTES: readonly string[] = [
  RPG_ATTRIBUTES.summary,
  RPG_ATTRIBUTES.gmSummary,
  RPG_ATTRIBUTES.sessionsMin,
  RPG_ATTRIBUTES.sessionsMax,
  RPG_ATTRIBUTES.hoursMin,
  RPG_ATTRIBUTES.hoursMax,
  RPG_ATTRIBUTES.playersMin,
  RPG_ATTRIBUTES.playersMax,
  RPG_ATTRIBUTES.level,
  RPG_ATTRIBUTES.era,
  RPG_ATTRIBUTES.themes,
  RPG_ATTRIBUTES.authors,
  RPG_ATTRIBUTES.scenarios,
];

/**
 * Attributs de texte long : ni filtre ni champ de recherche. Un résumé de
 * deux mille caractères n'est pas une valeur qu'on tape après `summary:`.
 */
export const TEXT_ATTRIBUTES: readonly string[] = [RPG_ATTRIBUTES.summary, RPG_ATTRIBUTES.gmSummary];

/**
 * Valeur de filtre qui désigne l'impression standard, c'est-à-dire les produits
 * **sans** attribut `variant` : la colonne de filtres la propose à côté des
 * variantes relevées, et `productFacetMatch` la traduit en absence d'attribut.
 */
export const RPG_STANDARD_VARIANT = "Standard";

/** Variantes proposées à la saisie dans l'admin ; toute autre valeur reste permise. */
export const RPG_VARIANT_SUGGESTIONS = [
  "Collector",
  "Édition limitée",
  "Couverture alternative",
  "Deluxe",
  "Kickstarter",
] as const;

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
  // Une liste de titres ou d'auteurs nomme plus qu'elle ne classe : on la
  // cherche (`authors:"Sandy Petersen"`), on ne la coche pas.
  RPG_ATTRIBUTES.authors,
  RPG_ATTRIBUTES.scenarios,
  // Une fourchette annoncée se filtre par sa borne haute (« au plus 3
  // séances », « jusqu'à 5 joueurs ») : six curseurs min/max noieraient la
  // colonne. La borne basse reste cherchable (`playersMin<=2`).
  RPG_ATTRIBUTES.sessionsMin,
  RPG_ATTRIBUTES.hoursMin,
  RPG_ATTRIBUTES.playersMin,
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

/**
 * D'une liste de fiches Edge aux produits d'une gamme de jeu de rôle.
 *
 * Ce que ce module décide, et qui vaut pour toutes les gammes Edge :
 *
 *  - **l'identifiant est la référence Edge** (`ESSWE07FR`), figée par
 *    l'éditeur : elle ne bouge pas d'une exécution à l'autre ;
 *  - **le titre commun (`work`) est la référence sans sa langue** (`SWE07`) :
 *    c'est lui qui fait compter une fois un livre possédé en VF et en VO ;
 *  - **la catégorie vient de la VO** quand elle existe, Edge France rangeant
 *    ses aventures parmi les suppléments ;
 *  - **les noms génériques prennent le nom de leur ligne.** Trois livres
 *    s'appellent « Livre de Règles » sur le site français : sans leur ligne, la
 *    grille afficherait trois tuiles identiques.
 *
 * Rien d'autre n'est réécrit : un titre est repris tel qu'Edge l'imprime.
 */
import type { ImportedProduct } from "../product-import.ts";
import type { ProductKindKey } from "../../../lib/constants/product-kinds.ts";
import { RPG_ATTRIBUTES, RPG_CATEGORIES } from "../../../lib/constants/rpg-products.ts";
import { edgeCategory, splitEdgeSku, type EdgeCategory, type EdgeLang, type EdgeSheet } from "./edge-catalog.ts";

export type EdgeLine = {
  /** Ligne du produit, écrite en `setCode` : la même pour la VF et la VO. */
  setCode: string;
  /** Nom de la ligne dans chaque langue, pour préfixer les titres génériques. */
  names: Record<EdgeLang, string>;
};

export type EdgeRange = {
  /**
   * Préfixes de référence de la gamme, sans le `ES` d'Edge (`SW`, `L5R`). Une
   * référence en est quand son préfixe est suivi d'une lettre de ligne ou d'un
   * chiffre : `SW` prend `SWE07`, `OR` prend `OR202` sans prendre une gamme
   * `ORX` qui viendrait à paraître.
   */
  skuPrefixes: string[];
  /** Lettres de ligne admises après le préfixe (`E`, `A`, `F`, `R` pour Star Wars). Aucune par défaut. */
  lineLetters?: string;
  /** Ligne d'une référence, d'après son préfixe (`SWE` → Aux confins de l'Empire). */
  lineOf: (work: string) => EdgeLine;
  /** Dossier des images sur le Blob. */
  blobPrefix: string;
};

const KIND_BY_CATEGORY: Record<EdgeCategory, ProductKindKey> = {
  core: "book",
  supplement: "book",
  adventure: "book",
  starter: "starter",
  screen: "accessory",
  dice: "accessory",
};

/**
 * Titres qu'Edge donne sans nom de ligne, dans les deux langues. Ils sont
 * remplacés par une forme canonique — « Livre de régles » (sic) sur la fiche de
 * L'Ère de la Rébellion devient « Livre de règles » — précédée de la ligne.
 */
const GENERIC_TITLES: { pattern: RegExp; title: Record<EdgeLang, string> }[] = [
  {
    pattern: /^(le )?livre de r[eéè]gles$|^core ?rulebook$/i,
    title: { FR: "Livre de règles", EN: "Core Rulebook" },
  },
  {
    pattern: /^(la )?bo[iî]te d.initiation$/i,
    title: { FR: "Boîte d'initiation", EN: "Starter Set" },
  },
  {
    pattern: /^(la )?bo[iî]te de base$/i,
    title: { FR: "Boîte de base", EN: "Starter Set" },
  },
  {
    pattern: /^(le )?kit d.initiation$|^beginner game$/i,
    title: { FR: "Kit d'initiation", EN: "Beginner Game" },
  },
  {
    pattern: /^(le )?kit du ma[iî]tre d[eu] jeu$|^([a-z]+ )?game master.s kit$/i,
    title: { FR: "Kit du Maître de Jeu", EN: "Game Master's Kit" },
  },
];

function displayName(sheet: EdgeSheet, lang: EdgeLang, line: EdgeLine, category: EdgeCategory): string {
  const name = sheet.name.replace(/[’]/g, "'");
  // Edge France intitule le livre de base de L5A du seul nom du jeu : il
  // rejoint la forme de ses homologues.
  const generic =
    category === "core" && name === line.names[lang]
      ? GENERIC_TITLES[0]
      : GENERIC_TITLES.find((entry) => entry.pattern.test(name));
  return generic ? `${line.names[lang]} – ${generic.title[lang]}` : name;
}

export type EdgeBuild = {
  products: ImportedProduct[];
  /** Fiches de la gamme dont le type n'a pas pu être lu : à saisir à la main. */
  untyped: string[];
  /** Titres présents dans une seule langue, pour le bilan. */
  frOnly: string[];
  enOnly: string[];
};

function inRange(work: string, range: EdgeRange): boolean {
  return range.skuPrefixes.some((prefix) => {
    if (!work.startsWith(prefix)) return false;
    const rest = work.slice(prefix.length);
    const body = range.lineLetters?.includes(rest[0]) ? rest.slice(1) : rest;
    return /^\d/.test(body);
  });
}

export function buildEdgeProducts(sheets: EdgeSheet[], range: EdgeRange): EdgeBuild {
  const parsed = sheets.flatMap((sheet) => {
    const split = splitEdgeSku(sheet.sku);
    return split && inRange(split.work, range) ? [{ sheet, ...split }] : [];
  });

  // Une fiche du site français peut décrire un produit anglais (des dés sans
  // texte, vendus sous la référence `…EN`) : c'est le même produit que celui
  // du site anglais, il n'en fait pas un second.
  const byWork = new Map<string, { FR?: EdgeSheet; EN?: EdgeSheet; neutral?: EdgeSheet }>();
  for (const { sheet, work, lang } of parsed) {
    const entry = byWork.get(work) ?? {};
    if (lang) {
      entry[lang] ??= sheet;
    } else {
      entry.neutral ??= sheet;
    }
    byWork.set(work, entry);
  }

  const products: ImportedProduct[] = [];
  const untyped: string[] = [];
  const frOnly: string[] = [];
  const enOnly: string[] = [];

  for (const [work, entry] of [...byWork].sort(([a], [b]) => a.localeCompare(b))) {
    const line = range.lineOf(work);
    const reference = entry.EN ?? entry.neutral ?? entry.FR;
    const category = (reference && edgeCategory(reference)) ?? (entry.FR && edgeCategory(entry.FR));

    if (!category) {
      untyped.push([entry.EN, entry.FR, entry.neutral].find(Boolean)?.sku ?? work);
      continue;
    }

    if (entry.FR && !entry.EN && !entry.neutral) frOnly.push(entry.FR.sku);
    if (entry.EN && !entry.FR && category !== "dice") enOnly.push(entry.EN.sku);

    const printings: [EdgeSheet, EdgeLang | undefined][] = [
      ...(entry.EN ? [[entry.EN, "EN"] as [EdgeSheet, EdgeLang]] : []),
      ...(entry.FR ? [[entry.FR, "FR"] as [EdgeSheet, EdgeLang]] : []),
      ...(entry.neutral ? [[entry.neutral, undefined] as [EdgeSheet, undefined]] : []),
    ];

    for (const [sheet, printed] of printings) {
      // Une référence sans langue est un produit sans texte (des dés)… sauf
      // quand Edge a oublié la langue d'un livre (`ESOR204`) : il est alors
      // dans la langue du site qui le vend.
      const lang = printed ?? (category === "dice" ? undefined : sheet.site);
      const pages = sheet.pages && /^\d+$/.test(sheet.pages) ? Number(sheet.pages) : undefined;
      products.push({
        id: sheet.sku,
        name: displayName(sheet, lang ?? sheet.site, line, category),
        kind: KIND_BY_CATEGORY[category],
        setCode: line.setCode,
        contents: [],
        attributes: {
          [RPG_ATTRIBUTES.work]: work,
          [RPG_ATTRIBUTES.category]: RPG_CATEGORIES[category],
          [RPG_ATTRIBUTES.sku]: sheet.sku,
          [RPG_ATTRIBUTES.publisher]: "Edge Studio",
          ...(lang ? { [RPG_ATTRIBUTES.lang]: lang } : {}),
          ...(pages ? { [RPG_ATTRIBUTES.pages]: pages } : {}),
          ...(sheet.summary ? { [RPG_ATTRIBUTES.summary]: sheet.summary } : {}),
        },
        sourceImage: sheet.image ?? "",
        // `-cover` : les premières exécutions avaient recopié sous `<sku>.webp`
        // la bannière de la gamme. Un nouveau chemin donne une nouvelle URL,
        // que ni le cache du Blob ni celui de next/image ne confondent avec
        // l'ancienne.
        imagePath: `${range.blobPrefix}/${sheet.sku}-cover.webp`,
      });
    }
  }

  return { products, untyped, frOnly, enOnly };
}

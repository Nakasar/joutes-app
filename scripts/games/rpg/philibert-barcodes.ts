/**
 * Les codes-barres des livres de jeu de rôle, lus dans le plan du site de
 * Philibert (`www.philibertnet.com/sitemaps/`).
 *
 * Ni Edge ni AideDD ne publient d'ISBN, et la BnF ne catalogue pas ces livres.
 * Philibert vend la plupart d'entre eux, en VF comme en VO, et termine
 * l'adresse de chaque fiche par le code-barres imprimé :
 *
 *   /fr/appel-de-cthulhu/84605-l-appel-de-cthulhu-manuel-du-gardien-3558380105565.html
 *       └─ rayon ───────┘ └id─┘ └─ titre ─────────────────────────┘ └─ EAN-13 ──┘
 *
 * Le plan du site est la seule lecture : pas une page produit n'est ouverte,
 * et `robots.txt` l'autorise.
 *
 * **L'appariement se fait par titre, au sein des rayons de la gamme** : une
 * gamme nomme ses rayons et la langue de chacun (`call-of-cthulhu` pour la
 * VO, `appel-de-cthulhu` pour la VF). Un produit reçoit le code de la fiche
 * dont le titre lui ressemble le plus, à condition que la ressemblance soit
 * franche et qu'aucune autre fiche n'en soit aussi proche. Sinon, il n'en
 * reçoit pas : il est nommé dans le bilan, et son code se saisit à la main.
 */
import type { ImportedProduct } from "../product-import.ts";
import { fetchText } from "../product-import.ts";
import { RPG_ATTRIBUTES, RPG_CATEGORIES } from "../../../lib/constants/rpg-products.ts";
import { variantDraft, variantProductId } from "../../../lib/products/variants.ts";

const SITEMAP_INDEX = "https://www.philibertnet.com/sitemaps/sitemap_1.xml";

export type PhilibertEntry = {
  /** Rayon : premier segment de l'adresse après la langue du site. */
  shelf: string;
  /** Numéro de la fiche. */
  id: number;
  /** Mots du titre, tels que Philibert les écrit dans l'adresse. */
  words: string[];
  barcode: string;
};

export type PhilibertRange = {
  /**
   * Rayons de la gamme et langue de leurs livres ; `both` pour un rayon qui
   * mêle VF et VO (celui de L5A).
   */
  shelves: Record<string, "FR" | "EN" | "both">;
  /**
   * Mots qui ne font que nommer la gamme (`l appel de cthulhu`, `star wars`) :
   * ils ne comptent pas dans la ressemblance des titres.
   */
  rangeWords: string[];
  /**
   * Noms de la ligne d'un produit (par `setCode`), dans les deux langues.
   * Philibert les met dans tous ses titres (« star wars l ere de la rebellion
   * bastions de la resistance »), Edge seulement dans ses titres génériques :
   * ils sont retirés des deux côtés avant de comparer. Une ligne n'est retirée
   * que pour ses propres produits, si bien que le « Kit d'initiation »
   * d'Aux confins de l'Empire ne ressemble pas à celui de Force et Destinée.
   */
  lineNames?: Record<string, string[]>;
  /**
   * Variantes que Philibert vend sous leur propre fiche : les mots qui les
   * annoncent dans l'adresse (`limited edition`) et la variante qu'elles
   * deviennent (« Édition limitée »), et ce qui suit le nom du livre dans le
   * nom de la variante (« Limited Edition », dans la langue du livre). Ces fiches ne donnent pas leur code à
   * l'impression standard : elles deviennent des produits à part (`addVariants`).
   */
  variants?: { phrase: string; label: string; suffix: string }[];
};

/** La variante qu'une fiche annonce, et les mots de son titre sans elle. */
function variantOf(
  entry: PhilibertEntry,
  range: PhilibertRange
): { label: string; suffix: string; words: string[] } | null {
  for (const { phrase, label, suffix } of range.variants ?? []) {
    const marker = words(phrase);
    for (let start = 0; start + marker.length <= entry.words.length; start++) {
      if (marker.every((word, offset) => entry.words[start + offset] === word)) {
        return { label, suffix, words: [...entry.words.slice(0, start), ...entry.words.slice(start + marker.length)] };
      }
    }
  }
  return null;
}

/** Minuscules, sans accent, apostrophes et ponctuation retirées : des mots comme ceux d'une adresse. */
export function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 0);
}

/** `appel-de-cthulhu/84605-l-appel-de-cthulhu-manuel-du-gardien-3558380105565.html` → une entrée. */
export function parsePhilibertPath(path: string): PhilibertEntry | null {
  const match = path.match(/^([a-z0-9-]+)\/(\d+)-([a-z0-9-]+?)-(\d{12,13})\.html$/);
  if (!match) return null;
  return { shelf: match[1], id: Number(match[2]), words: match[3].split("-"), barcode: match[4].padStart(13, "0") };
}

/** Les fiches produit du site français, lues dans tous les plans produit. */
export async function readPhilibertIndex(): Promise<PhilibertEntry[]> {
  const index = await fetchText(SITEMAP_INDEX);
  const sitemaps = [...index.matchAll(/<loc>([^<]+\/product_[^<]+\.xml)<\/loc>/g)].map((match) => match[1]);

  const entries: PhilibertEntry[] = [];
  // Un plan après l'autre : une dizaine de fichiers de 10 Mo.
  for (const sitemap of sitemaps) {
    const xml = await fetchText(sitemap);
    for (const match of xml.matchAll(/<loc>https:\/\/www\.philibertnet\.com\/fr\/([^<]+)<\/loc>/g)) {
      const entry = parsePhilibertPath(match[1]);
      if (entry) entries.push(entry);
    }
  }
  return entries;
}

/** Mots qui ne disent rien du titre. */
const NOISE = new Set([
  "le", "la", "les", "l", "de", "des", "du", "d", "un", "une", "et", "a", "au", "aux", "en",
  "the", "of", "and", "s", "vf", "vo", "fr", "en", "edition", "ed",
]);

/**
 * Mots qui disent la même chose d'un titre à l'autre : « Livre de base » et
 * « Livre de règles », « Kit du MJ » et « Kit du Maître de Jeu ».
 */
const SYNONYMS: Record<string, string[]> = {
  base: ["regles"],
  mj: ["maitre", "jeu"],
  rulebook: ["rules"],
  gm: ["game", "master"],
  lere: ["ere"],
  lascension: ["ascension"],
};

function titleWords(raw: string[], rangeWords: Set<string>): string[] {
  return raw
    .flatMap((word) => SYNONYMS[word] ?? [word])
    .filter((word) => !NOISE.has(word) && !rangeWords.has(word));
}

/** Distance d'édition (Levenshtein) de deux mots courts. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * Deux mots se valent s'ils sont égaux, ou presque quand ils sont longs : une
 * faute au-delà de quatre lettres (« pertersen », « choas »), deux au-delà de
 * sept (« verouille » pour « verrouillée »).
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const length = Math.min(a.length, b.length);
  const allowed = length >= 8 ? 2 : length >= 5 ? 1 : 0;
  return allowed > 0 && Math.abs(a.length - b.length) <= allowed && editDistance(a, b) <= allowed;
}

/** Ressemblance de deux titres : la part de mots communs (coefficient de Dice), de 0 à 1. */
export function similarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const left = [...b];
  let common = 0;
  for (const word of a) {
    const index = left.findIndex((other) => sameWord(word, other));
    if (index >= 0) {
      common++;
      left.splice(index, 1);
    }
  }
  return (2 * common) / (a.length + b.length);
}

/** Ressemblance minimale, et écart minimal avec la deuxième fiche la plus proche. */
const THRESHOLD = 0.75;
const MARGIN = 0.15;

export type BarcodeReport = {
  /** Produits qui ont reçu un code, avec la fiche d'où il vient. */
  matched: { id: string; barcode: string; title: string; score: number }[];
  /** Livres et boîtes sans fiche assez proche : leur code se saisit à la main. */
  unmatched: string[];
};

/**
 * Pose `isbn` (code `978`/`979`) ou `ean` (les autres) sur les produits dont
 * le titre trouve une fiche Philibert. Un produit qui a déjà l'un des deux,
 * donné par sa source, le garde. Les dés sont laissés de côté : leurs titres
 * se ressemblent trop d'une couleur à l'autre.
 */
export function addBarcodes(products: ImportedProduct[], entries: PhilibertEntry[], range: PhilibertRange): BarcodeReport {
  const rangeWords = new Set(range.rangeWords.flatMap(words));
  const candidates = entries
    .filter((entry) => entry.shelf in range.shelves)
    .filter((entry) => !entry.words.includes("pdf"))
    .filter((entry) => !variantOf(entry, range))
    .map((entry) => ({ ...entry, lang: range.shelves[entry.shelf], title: titleWords(entry.words, rangeWords) }));

  const report: BarcodeReport = { matched: [], unmatched: [] };
  const taken = new Set<string>();

  for (const product of products) {
    const attributes = (product.attributes ??= {});
    if (attributes[RPG_ATTRIBUTES.isbn] || attributes[RPG_ATTRIBUTES.ean]) continue;
    if (attributes[RPG_ATTRIBUTES.category] === RPG_CATEGORIES.dice) continue;

    const lang = attributes[RPG_ATTRIBUTES.lang];
    const lineWords = new Set((range.lineNames?.[product.setCode ?? ""] ?? []).flatMap(words));
    const withoutLine = (list: string[]) => list.filter((word) => !lineWords.has(word));
    const title = withoutLine(titleWords(words(product.name), rangeWords));
    const scored = candidates
      .filter((candidate) => (candidate.lang === lang || candidate.lang === "both") && !taken.has(candidate.barcode))
      .map((candidate) => ({ candidate, score: similarity(title, withoutLine(candidate.title)) }))
      .sort((a, b) => b.score - a.score);

    const [best, second] = scored;
    if (!best || best.score < THRESHOLD || (second && best.score - second.score < MARGIN && second.candidate.barcode !== best.candidate.barcode)) {
      report.unmatched.push(`${product.id} (${product.name})`);
      continue;
    }

    const barcode = best.candidate.barcode;
    attributes[/^97[89]/.test(barcode) ? RPG_ATTRIBUTES.isbn : RPG_ATTRIBUTES.ean] = barcode;
    taken.add(barcode);
    report.matched.push({ id: product.id, barcode, title: best.candidate.words.join(" "), score: best.score });
  }

  return report;
}

export type VariantReport = {
  /** Variantes créées, avec l'impression standard dont elles dérivent. */
  added: { id: string; base: string; barcode: string; score: number }[];
  /** Fiches de variante sans impression standard assez proche dans l'import. */
  orphans: string[];
};

/**
 * Crée les variantes que Philibert vend sous leur propre fiche (« Limited
 * Edition » de D&D) : chacune devient un produit à part, qui partage l'ouvrage
 * de l'impression standard dont le titre lui ressemble (même règle que pour
 * les codes-barres), avec le code de sa fiche. Une variante sans standard dans
 * l'import (un livre 2014 pour un import 2024) est laissée de côté et nommée.
 *
 * Une variante vendue sous deux fiches garde celle qui porte un ISBN : l'autre
 * est un code maison de Philibert.
 */
export function addVariants(products: ImportedProduct[], entries: PhilibertEntry[], range: PhilibertRange): VariantReport {
  const rangeWords = new Set(range.rangeWords.flatMap(words));
  const report: VariantReport = { added: [], orphans: [] };
  const bases = products.filter(
    (product) =>
      !product.attributes?.[RPG_ATTRIBUTES.variant] &&
      product.attributes?.[RPG_ATTRIBUTES.category] !== RPG_CATEGORIES.dice
  );
  const byId = new Map<string, ImportedProduct>();

  for (const entry of entries) {
    if (!(entry.shelf in range.shelves) || entry.words.includes("pdf")) continue;
    const variant = variantOf(entry, range);
    if (!variant) continue;

    const title = titleWords(variant.words, rangeWords);
    const lang = range.shelves[entry.shelf];
    const scored = bases
      .filter((base) => lang === "both" || base.attributes?.[RPG_ATTRIBUTES.lang] === lang)
      .map((base) => ({ base, score: similarity(title, titleWords(words(base.name), rangeWords)) }))
      .sort((a, b) => b.score - a.score);
    const [best, second] = scored;
    if (!best || best.score < THRESHOLD || (second && best.score - second.score < MARGIN)) {
      report.orphans.push(`${entry.words.join(" ")} (${entry.barcode})`);
      continue;
    }

    const id = variantProductId(best.base.id, variant.label);
    const isbn = /^97[89]/.test(entry.barcode);
    const existing = byId.get(id);
    if (existing && (existing.attributes?.[RPG_ATTRIBUTES.isbn] || !isbn)) continue;

    const draft = variantDraft({
      id: best.base.id,
      name: best.base.name,
      kind: best.base.kind,
      setCode: best.base.setCode,
      attributes: best.base.attributes ?? {},
    });
    byId.set(id, {
      id,
      name: `${best.base.name} – ${variant.suffix}`,
      kind: best.base.kind,
      setCode: best.base.setCode,
      contents: [],
      attributes: {
        ...draft.attributes,
        [RPG_ATTRIBUTES.variant]: variant.label,
        [isbn ? RPG_ATTRIBUTES.isbn : RPG_ATTRIBUTES.ean]: entry.barcode,
      },
      // Pas de couverture : celle du standard n'est pas celle de la variante,
      // et les fiches de Philibert ne sont pas lues.
      sourceImage: "",
      imagePath: "",
    });
    report.added = report.added.filter((added) => added.id !== id);
    report.added.push({ id, base: best.base.id, barcode: entry.barcode, score: best.score });
  }

  products.push(...byId.values());
  return report;
}

export function reportVariants(report: VariantReport): void {
  console.info(`Variantes (Philibert) : ${report.added.length} créées, ${report.orphans.length} sans standard.`);
  for (const added of report.added) {
    console.info(`    ${added.id.padEnd(40)} ${added.barcode}  ← ${added.base} (${added.score.toFixed(2)})`);
  }
  if (report.orphans.length > 0) {
    console.info(`  sans standard dans l'import : ${report.orphans.join(", ")}`);
  }
}

export function reportBarcodes(report: BarcodeReport): void {
  console.info(`Codes-barres (Philibert) : ${report.matched.length} trouvés, ${report.unmatched.length} sans fiche.`);
  for (const match of report.matched) {
    console.info(`    ${match.id.padEnd(14)} ${match.barcode}  ← ${match.title} (${match.score.toFixed(2)})`);
  }
  if (report.unmatched.length > 0) {
    console.info(`  sans code (à saisir dans /admin/products) : ${report.unmatched.join(", ")}`);
  }
}

/**
 * L'étape commune aux imports : lit le plan de Philibert et pose les codes,
 * sauf avec `--skip-barcodes` (le plan pèse une centaine de mégaoctets).
 */
export async function addPhilibertBarcodes(products: ImportedProduct[], range: PhilibertRange, args: string[]): Promise<void> {
  if (args.includes("--skip-barcodes")) {
    console.info("Codes-barres : ignorés (--skip-barcodes).");
    return;
  }
  console.info("Lecture du plan du site de Philibert, pour les codes-barres...");
  const entries = await readPhilibertIndex();
  reportBarcodes(addBarcodes(products, entries, range));
  if (range.variants) {
    reportVariants(addVariants(products, entries, range));
  }
}

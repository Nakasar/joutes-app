/**
 * Lecture d'une gamme d'Arkhane Asylum (`www.arkhane-asylum.fr/shop/<Gamme>/`).
 *
 * La page de gamme de la boutique liste ses produits ; chaque fiche donne le
 * titre, des étiquettes (« Livre de base », « Suppléments », « Ecran », « Set
 * de dés »…), le nombre de pages, l'ISBN et la couverture. Les fiches « PDF »
 * sont la version numérique d'un livre déjà listé : elles ne font pas un
 * produit de plus, le format se note sur l'exemplaire.
 *
 * Arkhane ne publie que des VF. L'identifiant d'un produit est le numéro de sa
 * fiche (`…-177.html` → `arkhane-177`), qui ne change pas quand Arkhane
 * réécrit son titre.
 */
import type { ImportedProduct } from "../product-import.ts";
import type { ProductKindKey } from "../../../lib/constants/product-kinds.ts";
import { fetchText, mapWithConcurrency } from "../product-import.ts";
import { RPG_ATTRIBUTES, RPG_CATEGORIES, type RpgCategoryKey } from "../../../lib/constants/rpg-products.ts";

const ORIGIN = "https://www.arkhane-asylum.fr";

export type ArkhaneSheet = {
  url: string;
  /** Numéro de la fiche, à la fin de son adresse. */
  number: string;
  name: string;
  tags: string[];
  pages?: number;
  isbn?: string;
  image?: string;
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function textLines(html: string): string[] {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, "\n"))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
}

/** Les fiches de la page de gamme, sans les versions PDF. */
export function parseArkhaneRange(page: string): string[] {
  const urls = [...page.matchAll(/href="(\/shop\/[^"]+-\d+\.html)"/g)].map((match) => `${ORIGIN}${match[1]}`);
  return [...new Set(urls)].filter((url) => !/-PDF-\d+\.html$/i.test(url));
}

/** Étiquettes connues d'une fiche : ce qui suit le titre, avant le choix de version. */
const KNOWN_TAGS = /^(livre de base|suppl[ée]ments?|aventures?|campagnes?|[ée]crans?|set de d[ée]s|d[ée]s|accessoires?|kit d.initiation|bo[iî]te d.initiation)$/i;

export function parseArkhaneSheet(page: string, url: string): ArkhaneSheet | null {
  const number = url.match(/-(\d+)\.html$/)?.[1];
  const heading = page.match(/<h1>([^<]+)<\/h1>/);
  const h1 = heading?.[1];
  if (!number || !heading || !h1) return null;

  // La fiche va du titre aux « Autres produits de la gamme » : leurs ISBN et
  // leurs images ne sont pas les siens.
  const start = heading.index ?? 0;
  const end = page.indexOf("Autres produits de la gamme", start);
  const block = page.slice(start, end > start ? end : undefined);
  const lines = textLines(block);

  // L'ISBN n'est que dans les données structurées de la page (`gtin13`).
  const isbn = page.match(/"gtin13"\s*:\s*"(97[89]\d{10})"/)?.[1];
  const pages = block.match(/(\d+)\s*pages/)?.[1];
  const image = block.match(/<img[^>]+src="(\/medias\/[^"]+)"/)?.[1];

  return {
    url,
    number,
    name: decodeEntities(h1).replace(/\s+/g, " ").trim(),
    tags: lines.slice(1, 8).filter((line) => KNOWN_TAGS.test(line)),
    pages: pages ? Number(pages) : undefined,
    isbn,
    image: image ? `${ORIGIN}${image}` : undefined,
  };
}

/** Catégorie d'une fiche d'après ses étiquettes ; l'écran prime (« Seigneurs & Fiefs » est un écran et son livret). */
export function arkhaneCategory(sheet: ArkhaneSheet): RpgCategoryKey | null {
  const tags = sheet.tags.join(" | ");
  if (/[ée]cran/i.test(tags)) return "screen";
  if (/d[ée]s/i.test(tags)) return "dice";
  if (/livre de base/i.test(tags)) return "core";
  if (/initiation/i.test(tags)) return "starter";
  if (/aventure|campagne/i.test(tags)) return "adventure";
  if (/suppl[ée]ment/i.test(tags)) return "supplement";
  if (/accessoire/i.test(tags)) return "accessory";
  return null;
}

/** Les fiches d'une gamme, lues deux par deux. */
export async function readArkhaneRange(range: string): Promise<{ sheets: ArkhaneSheet[]; failed: string[] }> {
  const urls = parseArkhaneRange(await fetchText(`${ORIGIN}/shop/${range}/`));
  const failed: string[] = [];
  const sheets = await mapWithConcurrency(urls, 2, async (url) => {
    try {
      return parseArkhaneSheet(await fetchText(url), url);
    } catch {
      failed.push(url);
      return null;
    }
  });
  return { sheets: sheets.filter((sheet): sheet is ArkhaneSheet => sheet !== null), failed };
}

const KIND_BY_CATEGORY: Record<RpgCategoryKey, ProductKindKey> = {
  core: "book",
  supplement: "book",
  adventure: "book",
  starter: "starter",
  screen: "accessory",
  dice: "accessory",
  cards: "accessory",
  accessory: "accessory",
};

export function buildArkhaneProducts(
  sheets: ArkhaneSheet[],
  options: { setCode: string; blobPrefix: string }
): { products: ImportedProduct[]; untyped: string[]; frOnly: string[] } {
  const products: ImportedProduct[] = [];
  const untyped: string[] = [];

  for (const sheet of [...sheets].sort((a, b) => Number(a.number) - Number(b.number))) {
    const category = arkhaneCategory(sheet);
    if (!category) {
      untyped.push(sheet.url);
      continue;
    }
    const id = `arkhane-${sheet.number}`;
    products.push({
      id,
      name: sheet.name,
      kind: KIND_BY_CATEGORY[category],
      setCode: options.setCode,
      contents: [],
      attributes: {
        [RPG_ATTRIBUTES.work]: id,
        [RPG_ATTRIBUTES.category]: RPG_CATEGORIES[category],
        [RPG_ATTRIBUTES.lang]: "FR",
        [RPG_ATTRIBUTES.publisher]: "Arkhane Asylum",
        // Un ISBN est celui d'un livre : Arkhane donne à un set de dés celui
        // du Journal du Sorceleur.
        ...(sheet.isbn && category !== "dice" ? { [RPG_ATTRIBUTES.isbn]: sheet.isbn } : {}),
        ...(sheet.pages && category !== "dice" ? { [RPG_ATTRIBUTES.pages]: sheet.pages } : {}),
      },
      sourceImage: sheet.image ?? "",
      imagePath: `${options.blobPrefix}/${id}.webp`,
    });
  }

  // Arkhane ne publie que des VF : tout est « en VF seulement ».
  return { products, untyped, frOnly: products.map((product) => product.id) };
}

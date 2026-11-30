/**
 * Lecture des livres de Dungeons & Dragons, révision 2024, sur AideDD
 * (`www.aidedd.org/dnd-5/livres/`).
 *
 * Wizards of the Coast ne publie pas de catalogue lisible, et ses traductions
 * françaises n'ont pas de référence commune avec la VO. AideDD tient, pour
 * chaque livre de la cinquième édition, une fiche qui donne la sortie VO, la
 * sortie VF quand il y en a une, le titre français entre crochets et le
 * nombre de pages : c'est la seule source qui relie les deux langues.
 *
 * **La révision 2024 se lit à la date** : est retenu un livre sorti en VO le
 * 17 septembre 2024 (le Player's Handbook 2024) ou après. *Vecna: Eve of Ruin*
 * (mai 2024) et *Quests from the Infinite Staircase* (juillet 2024) restent
 * dehors. Un livre annoncé mais pas encore sorti n'est pas importé : il est
 * nommé dans le bilan, et entrera à l'exécution qui suivra sa sortie.
 */
import type { ImportedProduct } from "../product-import.ts";
import { fetchText, mapWithConcurrency } from "../product-import.ts";
import { RPG_ATTRIBUTES, RPG_CATEGORIES, type RpgCategoryKey } from "../../../lib/constants/rpg-products.ts";

const ORIGIN = "https://www.aidedd.org";
const LIST_URL = `${ORIGIN}/dnd-5/livres/`;

/** Sortie VO du Player's Handbook 2024 : le premier livre de la révision. */
export const REVISION_2024_START = "2024-09-17";

/** Rubrique de la page des livres → catégorie. Les autres rubriques sont ignorées. */
const SECTION_CATEGORY: Record<string, RpgCategoryKey> = {
  SS: "starter",
  Core: "core",
  Sup: "supplement",
  Set: "supplement",
  Campagnes: "adventure",
  Recueils: "adventure",
};

export type AideddEntry = { slug: string; category: RpgCategoryKey; year: number; thumbnail?: string };

export type AideddBook = AideddEntry & {
  url: string;
  name: string;
  nameFr?: string;
  /** `AAAA-MM-JJ`, ou `undefined` si la date n'est pas lisible (« 2027 », « été 2026 »). */
  releaseEn?: string;
  releaseFr?: string;
  pages?: number;
  image?: string;
};

const MONTHS: Record<string, string> = {
  janvier: "01",
  février: "02",
  fevrier: "02",
  mars: "03",
  avril: "04",
  mai: "05",
  juin: "06",
  juillet: "07",
  août: "08",
  aout: "08",
  septembre: "09",
  octobre: "10",
  novembre: "11",
  décembre: "12",
  decembre: "12",
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function plainText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** « 8 mai 2025 » → `2025-05-08` ; une date sans jour ni mois n'est pas une date de sortie. */
export function parseFrenchDate(text: string): string | undefined {
  const match = text.match(/(\d{1,2})(?:er)?\s+([a-zéèûô]+)\s+(\d{4})/i);
  const month = match && MONTHS[match[2].toLowerCase()];
  return match && month ? `${match[3]}-${month}-${match[1].padStart(2, "0")}` : undefined;
}

/** Les livres de la page de liste, avec leur rubrique et l'année de leur légende. */
export function parseAideddList(page: string): AideddEntry[] {
  const entries = new Map<string, AideddEntry>();
  const sections = page.split(/<h3 id="/).slice(1);

  for (const section of sections) {
    const category = SECTION_CATEGORY[section.slice(0, section.indexOf('"'))];
    if (!category) continue;

    for (const block of section.split(/<div class="captionImage/).slice(1)) {
      const slug = block.match(/href="\/dnd-5\/livres\/([^"/]+)\/"/)?.[1];
      const caption = block.match(/<p class="caption[\s\S]*?<\/p>/)?.[0] ?? "";
      const year = plainText(caption).match(/\b(20\d\d)\s*-\s*VO/)?.[1];
      if (!slug || !year || entries.has(slug)) continue;

      const thumbnail = block.match(/<img[^>]+src="([^"]+)"/)?.[1];
      entries.set(slug, {
        slug,
        category,
        year: Number(year),
        thumbnail: thumbnail ? new URL(thumbnail, ORIGIN).href : undefined,
      });
    }
  }

  return [...entries.values()];
}

/** La fiche d'un livre : titres, sorties VO et VF, pages, couverture. */
export function parseAideddBook(page: string, entry: AideddEntry): AideddBook {
  const url = `${LIST_URL}${entry.slug}/`;
  const h1 = page.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1];
  const content = page.slice(page.indexOf('<div class="content">'));
  const text = plainText(content.slice(0, content.indexOf("Avis") > 0 ? content.indexOf("Avis") : 4000));

  const nameFr = content.match(/^<div class="content">\s*<h3>\[\s*([\s\S]*?)\s*\]<\/h3>/)?.[1];
  const releaseEn = text.match(/Sortie VO\s*:\s*([^(]*)/)?.[1];
  const releaseFr = text.match(/Sortie VF\s*:\s*([^(]*)/)?.[1];
  const pages = text.match(/Nbre de pages\s*:\s*(\d+)/)?.[1];
  const big = content.match(/<a href="(\/assets\/[^"]+-big\.jpg)"/)?.[1];

  return {
    ...entry,
    url,
    // Le titre de la fiche porte l'année de la révision (« Player's Handbook
    // 2024 ») : c'est elle qui le distingue de son homonyme de 2014.
    name: h1 ? plainText(h1) : entry.slug,
    nameFr: nameFr ? plainText(nameFr) : undefined,
    releaseEn: releaseEn ? parseFrenchDate(releaseEn) : undefined,
    releaseFr: releaseFr ? parseFrenchDate(releaseFr) : undefined,
    pages: pages ? Number(pages) : undefined,
    image: big ? new URL(big, ORIGIN).href : entry.thumbnail,
  };
}

/** Les livres de la révision 2024 annoncés ou parus, lus sur leur fiche. */
export async function readAideddCatalog(): Promise<{ books: AideddBook[]; failed: string[] }> {
  const entries = parseAideddList(await fetchText(LIST_URL)).filter((entry) => entry.year >= 2024);

  const failed: string[] = [];
  const books = await mapWithConcurrency(entries, 3, async (entry) => {
    try {
      return parseAideddBook(await fetchText(`${LIST_URL}${entry.slug}/`), entry);
    } catch {
      failed.push(entry.slug);
      return null;
    }
  });

  return { books: books.filter((book): book is AideddBook => book !== null), failed };
}

export type DndBuild = {
  products: ImportedProduct[];
  frOnly: string[];
  enOnly: string[];
  /** Livres de la révision dont la VO n'est pas encore sortie, ou sans date lisible. */
  upcoming: string[];
};

/**
 * Un produit par impression parue : la VO toujours, la VF quand sa date de
 * sortie est passée. Les deux partagent le `work` (le nom de la fiche AideDD)
 * et la même couverture, AideDD ne publiant que celle de la VO.
 */
export function buildDndProducts(
  books: AideddBook[],
  options: { setCode: string; blobPrefix: string; today: string }
): DndBuild {
  const products: ImportedProduct[] = [];
  const enOnly: string[] = [];
  const upcoming: string[] = [];

  for (const book of [...books].sort((a, b) => a.slug.localeCompare(b.slug))) {
    if (book.releaseEn && book.releaseEn < REVISION_2024_START) continue;
    if (!book.releaseEn || book.releaseEn > options.today) {
      upcoming.push(`${book.name} (${book.releaseEn ?? book.year})`);
      continue;
    }

    const printings: { lang: "EN" | "FR"; name: string; release: string }[] = [
      { lang: "EN", name: book.name, release: book.releaseEn },
    ];
    if (book.releaseFr && book.releaseFr <= options.today) {
      printings.push({ lang: "FR", name: book.nameFr ?? book.name, release: book.releaseFr });
    } else {
      enOnly.push(book.slug);
    }

    for (const printing of printings) {
      const id = `${book.slug}-${printing.lang.toLowerCase()}`;
      products.push({
        id,
        name: printing.name,
        kind: book.category === "starter" ? "starter" : "book",
        setCode: options.setCode,
        contents: [],
        attributes: {
          [RPG_ATTRIBUTES.work]: book.slug,
          [RPG_ATTRIBUTES.category]: RPG_CATEGORIES[book.category],
          [RPG_ATTRIBUTES.lang]: printing.lang,
          [RPG_ATTRIBUTES.releaseDate]: printing.release,
          [RPG_ATTRIBUTES.publisher]: "Wizards of the Coast",
          ...(book.pages ? { [RPG_ATTRIBUTES.pages]: book.pages } : {}),
        },
        sourceImage: book.image ?? "",
        imagePath: `${options.blobPrefix}/${book.slug}.webp`,
      });
    }
  }

  return { products, frOnly: [], enOnly, upcoming };
}

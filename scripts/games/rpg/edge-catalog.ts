/**
 * Lecture du catalogue d'Edge Studio, éditeur actuel des gammes Star Wars (FFG)
 * et de La Légende des Cinq Anneaux.
 *
 * Edge tient deux sites WordPress, l'un en anglais (`www.edge-studio.net`),
 * l'autre en français (`fr.edge-studio.net`). Aucun n'expose ses fiches de jeu
 * par l'API REST, mais chacun publie un plan de site (`games-sitemap.xml`) qui
 * les liste toutes, et chaque fiche porte une « Product Sheet » rendue côté
 * serveur : type commercial, référence (SKU), format, pages.
 *
 * **La référence est la clé de tout.** Edge numérote chaque livre une fois et
 * ne change que le suffixe de langue : `ESSWE07EN` est *Dangerous Covenants*,
 * `ESSWE07FR` sa traduction *Périlleuses Alliances*. C'est elle qui relie une
 * VF à sa VO — ce n'est pas une lecture des titres, c'est la donnée de
 * l'éditeur.
 *
 * Ce module ne fait que lire ; chaque gamme filtre ses références et bâtit ses
 * produits dans son propre script.
 */
import { fetchText, mapWithConcurrency } from "../product-import.ts";

export type EdgeLang = "FR" | "EN";

export type EdgeSheet = {
  url: string;
  /** Langue du site qui publie la fiche, pas forcément celle du produit (des dés sans texte). */
  site: EdgeLang;
  name: string;
  /** Type commercial tel qu'il est écrit sous le titre (`SUPPLEMENT`, `COREBOOK`…). */
  type?: string;
  sku: string;
  pages?: string;
  image?: string;
  /** L'accroche du livre (`<p class="p-game">`), en texte brut (issue #457). */
  summary?: string;
};

/** La limite d'un attribut texte : l'accroche est coupée au mot près au-delà. */
const SUMMARY_MAX = 2000;

const SITES: Record<EdgeLang, string> = {
  EN: "https://www.edge-studio.net",
  FR: "https://fr.edge-studio.net",
};

/** Les fiches Edge sont lues trois par trois : le site est petit, rien ne presse. */
const EDGE_CONCURRENCY = 3;

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/&hellip;/g, "…")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Le texte visible de la page, une ligne par bloc : la fiche produit s'y lit « libellé, puis valeur ». */
function textLines(page: string): string[] {
  const body = page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "");
  return decodeEntities(body.replace(/<[^>]+>/g, "\n"))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * L'accroche d'une fiche Edge : le ou les paragraphes `p-game` sous le titre,
 * sans balises, les sauts de ligne gardés.
 */
export function edgeSummary(page: string): string | undefined {
  const paragraphs = [...page.matchAll(/<p[^>]*class="[^"]*\bp-game\b[^"]*"[^>]*>([\s\S]*?)<\/p>/g)]
    .map((match) =>
      decodeEntities(match[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join("\n")
    )
    .filter(Boolean);
  if (paragraphs.length === 0) return undefined;
  const text = paragraphs.join("\n\n");
  if (text.length <= SUMMARY_MAX) return text;
  const cut = text.slice(0, SUMMARY_MAX - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length)}…`;
}

export function parseEdgeSheet(page: string, url: string, site: EdgeLang): EdgeSheet | null {
  const lines = textLines(page);
  const after = (label: string) => {
    const index = lines.indexOf(label);
    return index >= 0 ? lines[index + 1] : undefined;
  };

  const sku = after("SKU");
  const h1 = page.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const name = h1 ? decodeEntities(h1[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() : undefined;
  if (!sku || !name) {
    return null;
  }

  const nameIndex = lines.indexOf(name);
  // La couverture est l'image du bloc `img-game`, à côté de la fiche. L'image
  // de partage (`og:image`) est la bannière de la gamme, la même pour tous les
  // livres d'une ligne : elle ne sert que si la fiche n'a pas de couverture.
  const cover = page.match(/class="[^"]*\bimg-game\b[^"]*"[^>]*>\s*<img[^>]*\bsrc="([^"]+)"/)?.[1];
  const image = cover ?? page.match(/property="og:image" content="([^"]+)"/)?.[1];

  return {
    url,
    site,
    name,
    type: nameIndex >= 0 ? lines[nameIndex + 1] : undefined,
    sku: sku.trim().toUpperCase(),
    pages: after("Pages"),
    image,
    summary: edgeSummary(page),
  };
}

/** Toutes les fiches de jeu des deux sites, sans doublon de référence. */
export async function readEdgeCatalog(): Promise<{ sheets: EdgeSheet[]; failed: string[] }> {
  const urls = (
    await Promise.all(
      (Object.entries(SITES) as [EdgeLang, string][]).map(async ([site, origin]) => {
        const sitemap = await fetchText(`${origin}/games-sitemap.xml`);
        return [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => ({ site, url: match[1] }));
      })
    )
  ).flat();

  const failed: string[] = [];
  const sheets = await mapWithConcurrency(urls, EDGE_CONCURRENCY, async ({ site, url }) => {
    try {
      return parseEdgeSheet(await fetchText(url), url, site);
    } catch {
      failed.push(url);
      return null;
    }
  });

  // Une même fiche est parfois publiée deux fois (deux adresses, même SKU) :
  // la première rencontrée fait foi.
  const bySku = new Map<string, EdgeSheet>();
  for (const sheet of sheets) {
    if (sheet && !bySku.has(sheet.sku)) {
      bySku.set(sheet.sku, sheet);
    }
  }

  return { sheets: [...bySku.values()], failed };
}

/**
 * `ESSWE07FR` → `{ work: "SWE07", lang: "FR" }`.
 *
 * Edge écrit parfois un tiret avant la langue (`ESCTH20-FR`), et marque `ML`
 * un produit sans langue (`ESOR200ML`, des dés) : le tiret est ignoré, `ML`
 * vaut une référence sans langue.
 */
export function splitEdgeSku(sku: string): { work: string; lang?: EdgeLang } | null {
  const match = sku.replace(/-/g, "").match(/^ES([A-Z0-9]+?\d+)(FR|EN|ML)?$/);
  if (!match) {
    return null;
  }

  return { work: match[1], lang: match[2] === "ML" ? undefined : (match[2] as EdgeLang | undefined) };
}

/** Type commercial ramené à une forme comparable : majuscules, sans accent ni pluriel. */
function normalizeType(type: string | undefined): string {
  return (type ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[’']/g, "'")
    .replace(/S\b/g, "")
    .trim();
}

export type EdgeCategory = "core" | "starter" | "supplement" | "adventure" | "screen" | "dice";

/**
 * Catégorie d'une fiche, d'après son type commercial.
 *
 * Edge n'écrit pas les mêmes types dans les deux langues : le site français
 * range *Par-delà la Bordure* en « SUPPLEMENT » quand l'anglais classe
 * *Beyond the Rim* en « ADVENTURES ». L'appelant préfère donc la catégorie de
 * la VO quand elle existe, et ne lit la VF qu'à défaut.
 */
export function edgeCategory(sheet: EdgeSheet): EdgeCategory | null {
  const type = normalizeType(sheet.type);

  if (type === "ESSENTIEL") {
    // La gamme Cthulhu range sous « Essentiel » ses livres de base, sa boîte
    // d'initiation et le kit du Gardien.
    if (/\bbo[iî]te\b/i.test(sheet.name)) return "starter";
    if (/\baccessoires\b/i.test(sheet.name)) return "screen";
    return "core";
  }
  if (type === "COREBOOK" || type === "LIVRE DE BASE") return "core";
  if (type === "STARTER SET" || type === "KIT D'INITIATION" || type === "BOITE DE BASE") return "starter";
  if (type === "ADVENTURE" || type === "AVENTURE") return "adventure";
  if (type === "EXPANSION" || type === "SOURCEBOOK" || type === "SUPPLEMENT") return "supplement";
  if (type === "ACCESSORIE" || type === "ACCESSOIRE") {
    // Deux accessoires seulement dans ces gammes : les dés, et le kit du
    // meneur (un écran et son livret). L'écran se lit d'abord : « L'Écran du
    // Gardien des Légendes » n'est pas un set de dés.
    if (/[ée]cran|screen/i.test(sheet.name)) return "screen";
    return /\b(d[ée]s|dice)\b/i.test(sheet.name) ? "dice" : "screen";
  }

  return null;
}

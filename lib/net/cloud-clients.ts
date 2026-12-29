/**
 * Pages demandées depuis un centre de données cloud par un faux navigateur.
 *
 * Le 16 déc. 2026, un script hébergé chez Google Cloud a parcouru toutes les
 * fiches de cartes (~7 000 requêtes par heure, 2 Go sortis de nos fonctions en
 * cinq heures). Il ne se nommait pas : son agent était celui d'un navigateur,
 * si bien que le refus des scripts (`isScriptOnPage`, `blocked-bots.ts`) ne
 * l'arrêtait pas. Le scraper de la méta (nov. 2026) et ceux des fiches avant
 * lui faisaient de même.
 *
 * Ce qui les trahit, c'est l'adresse : un lecteur ne navigue pas depuis une
 * machine louée chez Google Cloud, AWS ou Oracle Cloud. Le 18 déc. 2026, un
 * script hébergé chez Oracle a repris le parcours des fiches (2 000 puis 6 000
 * requêtes par jour). Les plages publiées par ces
 * fournisseurs sont recopiées dans `cloud-ranges.json` (`npm run
 * net:cloud-ranges`). Les robots qui se nomment — moteurs de recherche, aperçus
 * de liens (Discord, Slack…), robots admis ou refusés par `blocked-bots.ts` —
 * ne sont pas concernés : on sait qui ils sont, d'autres règles les traitent.
 *
 * Le 29 déc. 2026, un robot qui pilote de vrais navigateurs a ouvert ~28 000
 * fiches en dix heures, derrière des adresses de l'opérateur GTT (AS3257) : plus
 * de 900 000 requêtes, toutes américaines. GTT n'est pas un centre de données,
 * il a aussi de vrais abonnés ; on n'en refuse donc que les adresses situées aux
 * États-Unis (`isGttAddress`, plages dans `gtt-ranges.json`).
 *
 * Le refus renvoie vers l'API publique et l'export complet d'un jeu, faits pour
 * être lus par une machine. L'API, le MCP et les fichiers de découverte restent
 * ouverts (`MACHINE_PATH`).
 */

import ranges from "./cloud-ranges.json" with { type: "json" };
import gttRanges from "./gtt-ranges.json" with { type: "json" };

type Table = { starts: bigint[]; ends: bigint[] };

function table(rows: string[][]): Table {
  return {
    starts: rows.map(([start]) => BigInt(`0x${start}`)),
    ends: rows.map(([, end]) => BigInt(`0x${end}`)),
  };
}

const CLOUD = { v4: table(ranges.v4), v6: table(ranges.v6) };
const GTT = { v4: table(gttRanges.v4), v6: table(gttRanges.v6) };

/** L'adresse en entier, ou `null` si elle ne se lit pas. */
export function addressValue(address: string): { v6: boolean; value: bigint } | null {
  const ip = address.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");

  // IPv4 portée en IPv6 (`::ffff:203.0.113.7`) : c'est l'adresse IPv4 qui compte.
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  const v4 = mapped ? mapped[1] : ip;

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v4)) {
    const parts = v4.split(".").map(Number);
    if (parts.some((part) => part > 255)) return null;
    return { v6: false, value: parts.reduce((sum, part) => (sum << 8n) + BigInt(part), 0n) };
  }

  if (!/^[0-9a-f:]+$/.test(ip) || !ip.includes(":")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? left.length !== 8 : missing < 1) return null;
  const groups = halves.length === 1 ? left : [...left, ...Array(missing).fill("0"), ...right];
  if (groups.some((group) => group.length === 0 || group.length > 4)) return null;
  return { v6: true, value: groups.reduce((sum, group) => (sum << 16n) + BigInt(parseInt(group, 16)), 0n) };
}

/** Recherche dichotomique : la dernière plage qui commence avant l'adresse la contient-elle ? */
function within({ starts, ends }: Table, value: bigint): boolean {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= value) low = middle + 1;
    else high = middle - 1;
  }
  return high >= 0 && value <= ends[high];
}

function belongs(tables: { v4: Table; v6: Table }, address: string | null | undefined): boolean {
  const parsed = address ? addressValue(address) : null;
  if (!parsed) return false;
  return within(parsed.v6 ? tables.v6 : tables.v4, parsed.value);
}

/** Vrai si l'adresse appartient à un centre de données cloud (Google Cloud, AWS EC2, Oracle Cloud). */
export function isCloudAddress(address: string | null | undefined): boolean {
  return belongs(CLOUD, address);
}

/**
 * Vrai pour une adresse de l'opérateur GTT située aux États-Unis. Sans pays
 * connu, l'adresse passe : le doute profite au lecteur.
 */
export function isGttAddress(address: string | null | undefined, country: string | null | undefined): boolean {
  return country === "US" && belongs(GTT, address);
}

/**
 * Un agent qui se nomme : robot, aperçu de lien, outil de mesure. Ceux-là ne
 * se font pas passer pour un lecteur ; d'autres règles décident de leur sort.
 * Pas de « apple » nu : tout agent de Safari ou de Chrome contient
 * « AppleWebKit » (Applebot est couvert par « bot »).
 */
const NAMED_AGENT =
  /bot|crawl|spider|slurp|preview|fetch|externalhit|embed|iframely|whatsapp|telegram|slack|discord|lighthouse|pagespeed|vercel|monitor|uptime|check|validator|claude|openai|chatgpt|google|bing|yandex|baidu|duckduck/i;

/** L'adresse du client telle que Vercel la transmet (la première de la chaîne). */
export function requestAddress(headers: Headers): string | null {
  const forwarded = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || null;
}

/** Le pays de l'adresse du client (code à deux lettres), tel que Vercel le transmet. */
export function requestCountry(headers: Headers): string | null {
  return headers.get("x-vercel-ip-country");
}

/**
 * Vrai pour une page (pas l'API) demandée depuis un centre de données cloud, ou
 * depuis le réseau américain de GTT, par un agent qui ne se nomme pas.
 */
export function isCloudScraper(
  pathname: string,
  userAgent: string | null,
  address: string | null,
  country: string | null = null,
): boolean {
  if (MACHINE_PATH.test(pathname)) return false;
  if (userAgent && NAMED_AGENT.test(userAgent)) return false;
  return isCloudAddress(address) || isGttAddress(address, country);
}

/** Ce qui reste ouvert aux machines : l'API, le MCP, la découverte, les fichiers faits pour elles. */
const MACHINE_PATH = /^\/(?:api|mcp|discord)(?:\/|$)|\/\.well-known(?:\/|$)|\.(?:md|txt|xml|json)$/;

/** La réponse au scraper : où trouver les mêmes données sans parcourir le site. */
export function cloudScraperResponseBody(): string {
  return `Lecture automatisée non admise depuis un centre de données.
Automated access to pages from a data center is not allowed.

Les données de Joutes sont ouvertes autrement / Joutes data is available through:

- API publique / Public API : https://www.joutes.app/en/integrations/api
  (description OpenAPI : https://www.joutes.app/api/docs)
- Export complet d'un jeu (cartes, prix, errata) en un seul fichier /
  Full export of a game in a single file : GET https://www.joutes.app/api/games/{game}/exports
- Serveur MCP / MCP server : https://www.joutes.app/mcp

Vous êtes une personne et vous voyez ce message ? Écrivez-nous depuis https://www.joutes.app.
If you are a person seeing this message, please contact us from https://www.joutes.app.
`;
}

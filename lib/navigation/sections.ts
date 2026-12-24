/**
 * Où l'on se trouve dans le site, lu depuis l'adresse.
 *
 * La barre de navigation accroche un fanion sous la rubrique de la page, et la
 * barre d'onglets du téléphone sur l'onglet correspondant. Les deux lisent
 * cette table : une nouvelle section du site s'y déclare une fois.
 *
 * Module pur : pas de React, pas de routeur. Le chemin attendu est celui de
 * `usePathname` (`i18n/navigation`), donc sans préfixe de langue.
 */

export type NavSection = "home" | "games" | "events" | "lairs" | "space" | "social" | "discover";

/**
 * Le premier préfixe qui convient l'emporte : une exception se place avant la
 * règle qu'elle contredit.
 */
const SECTION_PREFIXES: readonly (readonly [prefix: string, section: NavSection])[] = [
  ["/decks/library", "games"],
  ["/decks/meta", "games"],
  ["/features/organizers", "events"],

  ["/games", "games"],
  ["/library", "games"],
  ["/news", "games"],
  ["/quizz", "games"],
  ["/policies", "games"],
  ["/companion", "games"],

  ["/events", "events"],
  ["/tournaments", "events"],
  ["/leagues", "events"],
  ["/game-matches", "events"],
  ["/affiches", "events"],

  ["/lairs", "lairs"],

  ["/collection", "space"],
  ["/wishlists", "space"],
  ["/decks", "space"],
  ["/characters", "space"],
  ["/cubes", "space"],
  ["/sell-lists", "space"],
  ["/trade", "space"],

  ["/play-groups", "social"],
  ["/friends", "social"],
  ["/campaigns", "social"],
  ["/users", "social"],

  ["/features", "discover"],
];

const isUnder = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

/** La rubrique d'une adresse, `null` quand elle n'appartient à aucune (compte, mentions légales…). */
export function sectionOfPath(pathname: string): NavSection | null {
  if (pathname === "/" || pathname === "") return "home";
  return SECTION_PREFIXES.find(([prefix]) => isUnder(pathname, prefix))?.[1] ?? null;
}

/**
 * Le jeu dont on parcourt les pages (slug ou identifiant, tel qu'écrit dans
 * l'adresse) : sa fiche et ses outils, ou la collection de ce jeu.
 */
export function gameOfPath(pathname: string): string | null {
  const [root, game] = pathname.split("/").filter(Boolean);
  if (!game) return null;
  if (root === "games") return game;
  // `/collection/loans` est la page des prêts, pas la collection d'un jeu.
  if (root === "collection" && game !== "loans") return game;
  return null;
}

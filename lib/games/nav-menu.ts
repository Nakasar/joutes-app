import type { GameFeatureKey } from "@/lib/constants/game-features";
import { isCompanionGame } from "@/lib/companion/state";

/**
 * Ce que le menu « Jeux » de la barre de navigation propose.
 *
 * Le menu déroulant est un raccourci vers ce qu'on ouvre tous les jours, pas un
 * catalogue. Trois sources, de la plus personnelle à la plus générique :
 *
 *  1. les **favoris** — les jeux que l'utilisateur a marqués parmi ceux qu'il
 *     suit. C'est le seul choix explicite, il passe donc avant tout ;
 *  2. à défaut, ses **jeux suivis** — un choix, mais moins précis : on suit un
 *     jeu pour son actualité sans forcément vouloir ses outils sous la main ;
 *  3. à défaut encore, les jeux **par défaut** de la plateforme, pour que le
 *     menu ne soit jamais vide, y compris pour un visiteur non connecté.
 *
 * Quand la sélection se réduit à **un seul jeu**, la liste n'a plus d'intérêt :
 * elle ne proposerait qu'un clic de plus vers ce jeu. Le menu montre alors
 * directement ses outils.
 *
 * Module pur, sans accès à la base ni à React : c'est ce qui le rend testable.
 */

export type NavGame = {
  id: string;
  name: string;
  slug?: string | null;
  features?: Partial<Record<GameFeatureKey, boolean>>;
};

/** D'où vient ce que le menu affiche — l'appelant en tire ou non un bouton. */
export type GamesMenuSource = "favorites" | "followed" | "defaults";

export type GamesMenuSelection = {
  source: GamesMenuSource;
  games: NavGame[];
};

/**
 * Les jeux à montrer, et à quel titre. `favoriteIds` peut désigner des jeux
 * qui ne sont plus suivis (un jeu retiré des suivis, une base ancienne) : ils
 * sont ignorés, un favori n'ayant de sens que parmi les jeux suivis.
 */
export function selectMenuGames({
  followed,
  favoriteIds,
  defaults,
}: {
  followed: NavGame[];
  favoriteIds: string[];
  defaults: NavGame[];
}): GamesMenuSelection {
  const favorites = followed.filter((game) => favoriteIds.includes(game.id));
  if (favorites.length > 0) return { source: "favorites", games: favorites };
  if (followed.length > 0) return { source: "followed", games: followed };
  return { source: "defaults", games: defaults };
}

/**
 * Vrai quand le menu doit montrer les outils d'un jeu plutôt qu'une liste.
 *
 * Les jeux par défaut en sont exclus : ils ne sont le choix de personne, et
 * réduire la navigation d'un visiteur aux outils d'un jeu qu'il n'a pas
 * demandé l'enfermerait dans un jeu au hasard.
 */
export function showsGameTools(selection: GamesMenuSelection): boolean {
  return selection.source !== "defaults" && selection.games.length === 1;
}

/**
 * Clé d'un outil, telle que l'appelant la traduit et l'illustre. Les valeurs
 * suivent les fanions de `lib/constants/game-features.ts`, `hub` en plus pour
 * la fiche du jeu elle-même.
 */
export type GameToolKey =
  | "hub"
  | "cards"
  | "products"
  | "news"
  | "social"
  | "decks"
  | "meta"
  | "deckChecker"
  /** Deck check par photo : réservé aux admins, montré seulement dans l'atelier de la fiche. */
  | "deckCheck"
  | "cubes"
  | "play"
  | "tournaments"
  | "companion"
  | "battleReports"
  | "rules"
  | "policies"
  | "quizz"
  | "loop"
  | "scanner"
  | "characters"
  | "campaigns"
  | "library"
  | "collection";

/**
 * Le rayon où un outil se range. Le sélecteur d'outil du fil d'Ariane les
 * présente en colonnes dans cet ordre ; `hub` et `collection` sont à part (la
 * fiche du jeu en tête, ce que je possède en pied).
 */
export type GameToolGroup = "home" | "myTable" | "discover" | "build" | "play" | "reference" | "table" | "mine";

/**
 * « Ma table » (personnages, campagnes) passe en tête : un jeu qui l'active
 * est un jeu de rôle, et c'est ce qu'on y ouvre d'abord. Un rayon sans outil
 * activé n'est pas montré, un jeu de cartes ne le voit donc pas.
 */
export const GAME_TOOL_GROUPS: readonly GameToolGroup[] = ["myTable", "discover", "build", "play", "reference", "table"];

export type GameToolLink = {
  key: GameToolKey;
  href: string;
  group: GameToolGroup;
};

/**
 * Les outils que le menu « Jeux » de la barre montre pour un jeu : les plus
 * utilisés. Le reste est à un clic, sur la fiche du jeu et dans le sélecteur
 * d'outil de ses pages.
 */
export const MENU_TOOL_KEYS: readonly GameToolKey[] = ["cards", "decks", "meta", "play", "tournaments", "characters", "campaigns", "library", "rules"];

/**
 * Les raccourcis à droite du fil d'Ariane, dans cet ordre : les trois premiers
 * que le jeu ouvre, hors l'outil où l'on est.
 */
export const SHORTCUT_TOOL_KEYS: readonly GameToolKey[] = ["cards", "decks", "play", "characters", "library", "collection", "products", "rules"];

/**
 * Tous les outils d'un jeu, dans l'ordre et sous les conditions de sa fiche :
 * un fanion éteint ferme la page autant que l'entrée, et un menu qui y
 * mènerait quand même promettrait ce que le jeu n'a pas.
 *
 * C'est la **seule** liste : la fiche du jeu, le sélecteur d'outil des pages du
 * jeu et le menu « Jeux » de la barre la lisent tous. Ajouter un outil, c'est
 * l'ajouter ici.
 *
 * Les liens passent par le slug quand il existe, sinon par l'identifiant : les
 * routes acceptent les deux (`getGameBySlugOrId`), et tous les jeux n'ont pas
 * de slug.
 */
export function gameToolLinks(game: NavGame): GameToolLink[] {
  const path = game.slug ?? game.id;
  const f = game.features ?? {};
  const tools: GameToolLink[] = [{ key: "hub", href: `/games/${path}`, group: "home" }];
  const add = (on: unknown, key: GameToolKey, href: string, group: GameToolGroup) => {
    if (on) tools.push({ key, href, group });
  };

  add(f.characters, "characters", `/games/${path}/characters`, "myTable");
  add(f.campaigns, "campaigns", `/games/${path}/campaigns`, "myTable");

  add(f.cards, "cards", `/games/${path}/cards`, "discover");
  add(f.products, "products", `/games/${path}/products`, "discover");
  add(f.news, "news", `/games/${path}/news`, "discover");
  add(f.socialFeed, "social", `/games/${path}/social`, "discover");
  add(f.library, "library", `/games/${path}/library`, "discover");

  add(f.decks, "decks", `/games/${path}/decks`, "build");
  add(f.meta, "meta", `/games/${path}/meta`, "build");
  add(f.deckChecker, "deckChecker", `/games/${path}/deck-checker`, "build");
  add(f.cubes, "cubes", `/games/${path}/cubes`, "build");

  add(f.play, "play", `/games/${path}/play`, "play");
  add(f.tournaments, "tournaments", "/tournaments", "play");
  add(isCompanionGame(game.slug), "companion", `/games/${path}/companion`, "play");
  add(f.battleReports, "battleReports", `/game-matches/new?gameId=${game.id}`, "play");

  add(f.rules, "rules", `/games/${path}/rules`, "reference");
  add(f.policies, "policies", `/games/${path}/policies`, "reference");
  add(f.quizz, "quizz", `/games/${path}/quizz`, "reference");

  add(f.cards, "loop", `/games/${path}/loop`, "table");
  add(f.cards, "scanner", `/games/${path}/scanner`, "table");

  add(f.cards || f.collection, "collection", `/collection/${path}`, "mine");

  return tools;
}

/** Les outils du menu « Jeux » de la barre, dans l'ordre de `MENU_TOOL_KEYS`. */
export function menuToolLinks(game: NavGame): GameToolLink[] {
  const all = gameToolLinks(game);
  return MENU_TOOL_KEYS.flatMap((key) => all.filter((tool) => tool.key === key));
}

/** Les raccourcis du fil d'Ariane : trois au plus, jamais l'outil courant. */
export function shortcutToolLinks(game: NavGame, current: GameToolKey | undefined): GameToolLink[] {
  const all = gameToolLinks(game);
  return SHORTCUT_TOOL_KEYS.filter((key) => key !== current)
    .flatMap((key) => all.filter((tool) => tool.key === key))
    .slice(0, 3);
}

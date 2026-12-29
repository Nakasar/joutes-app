import { isCompanionGame } from "@/lib/companion/state";
import type { Game } from "@/lib/types/Game";

/**
 * Outils susceptibles d'être épinglés sur la fiche publique d'un jeu
 * (dock « Accès rapide » dans le héros ou cartes vedettes de l'atelier Bento).
 */
export const GAME_PORTAL_TOOL_KEYS = [
  "characters",
  "campaigns",
  "library",
  "play",
  "cards",
  "decks",
  "meta",
  "collection",
  "deckChecker",
  "companion",
  "timers",
  "cubes",
  "battleReports",
  "products",
  "tournaments",
  "rules",
  "policies",
  "quizz",
] as const;

export type GamePortalToolKey = (typeof GAME_PORTAL_TOOL_KEYS)[number];

/**
 * Sous-ensemble des outils qui vivent dans l'atelier Bento (hors sections JDR
 * `characters`, `campaigns`, `library` affichées dans `GameTable`).
 */
export const GAME_BENTO_TOOL_KEYS = [
  "cards",
  "meta",
  "decks",
  "collection",
  "deckChecker",
  "products",
  "play",
  "companion",
  "timers",
  "cubes",
  "battleReports",
  "tournaments",
  "rules",
  "policies",
  "quizz",
] as const;

export type GameBentoToolKey = (typeof GAME_BENTO_TOOL_KEYS)[number];

export const MAX_QUICK_DOCK_SHORTCUTS = 3;
export const MAX_BENTO_SPOTLIGHTS = 2;

export type GamePortalConfig = {
  /** Action principale (bouton plein) dans le dock Accès rapide du héros. */
  quickDockPrimary?: GamePortalToolKey;
  /** Jusqu'à 3 raccourcis secondaires sous le bouton principal. */
  quickDockShortcuts?: GamePortalToolKey[];
  /** Jusqu'à 2 outils mis en avant en tête de l'atelier Bento. */
  bentoSpotlights?: GameBentoToolKey[];
};

export const PORTAL_TOOL_LABELS: Record<GamePortalToolKey, string> = {
  characters: "Personnages",
  campaigns: "Campagnes",
  library: "Librairie",
  play: "Jouer",
  cards: "Cartes et ressources",
  decks: "Decks",
  meta: "Méta",
  collection: "Collection et échanges",
  deckChecker: "Vérificateur de deck",
  companion: "Compagnon de partie",
  timers: "Minuteurs",
  cubes: "Cubes",
  battleReports: "Rapports de bataille",
  products: "Produits",
  tournaments: "Tournois",
  rules: "Règles du jeu",
  policies: "Politiques",
  quizz: "Quizz",
};

const DEFAULT_PRIMARY_ORDER: readonly GamePortalToolKey[] = [
  "characters",
  "play",
  "cards",
  "rules",
];

const DEFAULT_SHORTCUT_ORDER: readonly GamePortalToolKey[] = [
  "cards",
  "meta",
  "decks",
  "companion",
  "campaigns",
  "library",
  "battleReports",
  "products",
  "rules",
];

const DEFAULT_BENTO_SPOTLIGHTS: readonly GameBentoToolKey[] = ["cards", "meta"];

/** Vrai si l'outil est actif sur ce jeu (fanion activé ou compagnon pris en charge). */
export function isPortalToolEnabled(
  game: Pick<Game, "slug" | "features">,
  key: GamePortalToolKey,
): boolean {
  if (key === "companion") {
    return isCompanionGame(game.slug);
  }
  return Boolean(game.features?.[key]);
}

/** Outils activés sur ce jeu pouvant figurer dans le dock Accès rapide. */
export function availablePortalTools(
  game: Pick<Game, "slug" | "features">,
): GamePortalToolKey[] {
  return GAME_PORTAL_TOOL_KEYS.filter((key) => isPortalToolEnabled(game, key));
}

/** Outils activés sur ce jeu pouvant être mis en avant dans l'atelier Bento. */
export function availableBentoTools(
  game: Pick<Game, "slug" | "features">,
): GameBentoToolKey[] {
  return GAME_BENTO_TOOL_KEYS.filter((key) => isPortalToolEnabled(game, key));
}

function unique<T>(items: readonly T[]): T[] {
  return Array.from(new Set(items));
}

/**
 * Résout l'action principale et les raccourcis du dock Accès rapide.
 *
 * Les réglages enregistrés priment tant que les outils restent activés sur le
 * jeu ; si un réglage est absent ou ne correspond plus à aucun outil actif, le
 * repli automatique prend le relais sans jamais produire de lien mort.
 */
export function resolveQuickDock(
  game: Pick<Game, "slug" | "features" | "portalConfig">,
): {
  primary: GamePortalToolKey | null;
  shortcuts: GamePortalToolKey[];
} {
  const available = new Set(availablePortalTools(game));
  const config = game.portalConfig;

  const configuredPrimary =
    config?.quickDockPrimary && available.has(config.quickDockPrimary)
      ? config.quickDockPrimary
      : null;

  const primary =
    configuredPrimary ??
    DEFAULT_PRIMARY_ORDER.find((key) => available.has(key)) ??
    null;

  const configuredShortcuts = unique(
    (config?.quickDockShortcuts ?? []).filter(
      (key) => available.has(key) && key !== primary,
    ),
  ).slice(0, MAX_QUICK_DOCK_SHORTCUTS);

  const shortcuts =
    configuredShortcuts.length > 0
      ? configuredShortcuts
      : DEFAULT_SHORTCUT_ORDER.filter(
          (key) => available.has(key) && key !== primary,
        ).slice(0, MAX_QUICK_DOCK_SHORTCUTS);

  return { primary, shortcuts };
}

/**
 * Résout les outils mis en avant (cartes vedettes) dans l'atelier Bento.
 */
export function resolveBentoSpotlights(
  game: Pick<Game, "slug" | "features" | "portalConfig">,
): Set<GameBentoToolKey> {
  const available = new Set(availableBentoTools(game));
  const configured = unique(
    (game.portalConfig?.bentoSpotlights ?? []).filter((key) => available.has(key)),
  ).slice(0, MAX_BENTO_SPOTLIGHTS);

  if (configured.length > 0) {
    return new Set(configured);
  }

  return new Set(
    DEFAULT_BENTO_SPOTLIGHTS.filter((key) => available.has(key)).slice(
      0,
      MAX_BENTO_SPOTLIGHTS,
    ),
  );
}

import { RANK_POINTS, type AchievementFamily, type AchievementRank, type AchievementSeason, type AchievementTier } from "./model";

/**
 * Les mesures que le moteur sait lire, et les succès livrés avec Joutes.
 *
 * Module pur : la lecture elle-même est dans `lib/achievements/metrics.ts`.
 *
 * Une mesure appartient à un **sujet** : une action (ajouter une carte, créer un
 * deck…) annonce son sujet au moteur, qui ne relit que les mesures de ce sujet.
 *
 * Deux genres de mesures :
 *  - `count` : un nombre qu'on compare aux seuils des paliers ;
 *  - `completion` : une complétion par périmètre (une extension, une gamme),
 *    gagnée quand tout est possédé. Le succès se gagne une fois par périmètre.
 */

export const ACHIEVEMENT_TOPICS = [
  "cards",
  "boosters",
  "products",
  "tracking",
  "decks",
  "matches",
  "events",
  "results",
  "social",
  "account",
  "contributions",
  "quiz",
] as const;
export type AchievementTopic = (typeof ACHIEVEMENT_TOPICS)[number];

type MetricDefinition = {
  label: string;
  /** Unité au pluriel, pour « 870 / 1 000 cartes ». */
  unit: string;
  topic: AchievementTopic;
  kind: "count" | "completion";
  /** Une mesure de saison compte dans la fenêtre de la saison, et se gagne par année. */
  seasonal?: boolean;
};

export const ACHIEVEMENT_METRICS = {
  "collection.cards": { label: "Cartes en collection", unit: "cartes", topic: "cards", kind: "count" },
  "collection.foils": { label: "Cartes foil en collection", unit: "foils", topic: "cards", kind: "count" },
  "collection.playset": { label: "Play Set d'une extension (chaque carte du set principal)", unit: "cartes", topic: "cards", kind: "completion" },
  "collection.collectorset": { label: "Collector Set d'une extension (chaque impression)", unit: "impressions", topic: "cards", kind: "completion" },
  "collection.boosters": { label: "Boosters enregistrés", unit: "boosters", topic: "boosters", kind: "count" },
  "products.owned": { label: "Produits en collection", unit: "produits", topic: "products", kind: "count" },
  "products.painted": { label: "Figurines peintes", unit: "figurines", topic: "products", kind: "count" },
  "rpg.line": { label: "Gamme de jeu de rôle complète (édition en cours)", unit: "titres", topic: "products", kind: "completion" },
  "rpg.scenarios": { label: "Scénarios joués (suivi)", unit: "scénarios", topic: "tracking", kind: "count" },
  "rpg.reviews": { label: "Avis laissés sur des parties jouées", unit: "avis", topic: "tracking", kind: "count" },
  "decks.created": { label: "Decks créés", unit: "decks", topic: "decks", kind: "count" },
  "play.matches": { label: "Parties enregistrées", unit: "parties", topic: "matches", kind: "count" },
  "play.wins": { label: "Victoires enregistrées", unit: "victoires", topic: "matches", kind: "count" },
  "events.attended": { label: "Évènements joués", unit: "évènements", topic: "events", kind: "count" },
  "events.season": { label: "Évènements joués pendant la saison", unit: "évènements", topic: "events", kind: "count", seasonal: true },
  "results.tournaments": { label: "Tournois au palmarès", unit: "tournois", topic: "results", kind: "count" },
  "results.podiums": { label: "Podiums en tournoi (top 3)", unit: "podiums", topic: "results", kind: "count" },
  "results.victories": { label: "Tournois gagnés", unit: "victoires", topic: "results", kind: "count" },
  "community.friends": { label: "Amis", unit: "amis", topic: "social", kind: "count" },
  "community.groups": { label: "Groupes de jeu rejoints", unit: "groupes", topic: "social", kind: "count" },
  "account.years": { label: "Années d'ancienneté du compte", unit: "ans", topic: "account", kind: "count" },
  "contributions.published": { label: "Contributions publiées", unit: "contributions", topic: "contributions", kind: "count" },
  "contributions.products": { label: "Produits proposés et publiés", unit: "produits", topic: "contributions", kind: "count" },
  "contributions.errata": { label: "Errata proposés et publiés", unit: "errata", topic: "contributions", kind: "count" },
  "contributions.translations": { label: "Traductions de cartes publiées", unit: "traductions", topic: "contributions", kind: "count" },
  "contributions.reviews": { label: "Relectures confirmées par la décision", unit: "relectures", topic: "contributions", kind: "count" },
  "quiz.streak": { label: "Meilleure série de jours d'affilée au quiz du jour (un jeu)", unit: "jours", topic: "quiz", kind: "count" },
  "quiz.answered": { label: "Questions du jour répondues", unit: "questions", topic: "quiz", kind: "count" },
  "quiz.found": { label: "Questions du jour trouvées", unit: "questions", topic: "quiz", kind: "count" },
} as const satisfies Record<string, MetricDefinition>;

export type AchievementMetric = keyof typeof ACHIEVEMENT_METRICS;
export const ACHIEVEMENT_METRIC_KEYS = Object.keys(ACHIEVEMENT_METRICS) as AchievementMetric[];

export function isAchievementMetric(value: unknown): value is AchievementMetric {
  return typeof value === "string" && value in ACHIEVEMENT_METRICS;
}

export function metricDefinition(metric: AchievementMetric): MetricDefinition {
  return ACHIEVEMENT_METRICS[metric];
}

export function metricsOfTopics(topics: readonly AchievementTopic[]): AchievementMetric[] {
  return ACHIEVEMENT_METRIC_KEYS.filter((metric) => topics.includes(ACHIEVEMENT_METRICS[metric].topic));
}

/** Paliers au barème par défaut : `tiers([1, 100, 1000, 5000])`, du bronze au légendaire. */
export function defaultTiers(thresholds: readonly number[], firstRank: AchievementRank = "bronze"): AchievementTier[] {
  const ranks: AchievementRank[] = ["bronze", "silver", "gold", "legendary"];
  const start = ranks.indexOf(firstRank);
  return thresholds.map((threshold, index) => {
    const rank = ranks[Math.min(start + index, ranks.length - 1)];
    return { rank, threshold, points: RANK_POINTS[rank] };
  });
}

/** Un succès livré avec Joutes : créé par `npm run achievements:seed` s'il manque. */
export type BuiltinAchievement = {
  key: string;
  name: string;
  description: string;
  family: AchievementFamily;
  emblem: string;
  metric: AchievementMetric;
  tiers: AchievementTier[];
  isHidden?: boolean;
  season?: AchievementSeason;
  /**
   * Les seuils livrés auparavant. Le seed remplace les paliers d'un succès
   * déjà en base qui porte encore l'un d'eux ; un succès retouché dans
   * l'administration garde les siens.
   */
  previousThresholds?: number[][];
};

/** Halloween : les jours du défi de saison, repris de `lib/utils/halloween-theme.ts`. */
export const HALLOWEEN_SEASON: AchievementSeason = { month: 10, fromDay: 1, toDay: 31 };
export const CHRISTMAS_SEASON: AchievementSeason = { month: 12, fromDay: 1, toDay: 31 };

export const BUILTIN_ACHIEVEMENTS: BuiltinAchievement[] = [
  // Collection
  { key: "collection.cards", name: "Collectionneur", description: "Avoir des cartes dans sa collection.", family: "collection", emblem: "layers", metric: "collection.cards", tiers: defaultTiers([1, 1000, 10000, 1000000]), previousThresholds: [[1, 100, 1000, 5000]] },
  { key: "collection.foils", name: "Brillant", description: "Avoir des cartes foil dans sa collection.", family: "collection", emblem: "sparkles", metric: "collection.foils", tiers: defaultTiers([1, 500, 10000]), previousThresholds: [[1, 50, 250]] },
  { key: "collection.playset", name: "Play Set", description: "Posséder un exemplaire de chaque carte du set principal d'une extension. Finitions, langues, variantes et promos ne comptent pas.", family: "collection", emblem: "layout-grid", metric: "collection.playset", tiers: defaultTiers([1], "gold") },
  { key: "collection.collectorset", name: "Collector Set", description: "Posséder un exemplaire de chaque impression d'une extension, variantes comprises.", family: "collection", emblem: "gem", metric: "collection.collectorset", tiers: defaultTiers([1], "legendary") },
  { key: "collection.boosters", name: "Ouvreur de boosters", description: "Enregistrer les boosters qu'on ouvre.", family: "collection", emblem: "package", metric: "collection.boosters", tiers: defaultTiers([1, 100, 10000]), previousThresholds: [[1, 25, 100]] },
  // Figurines et jeu de rôle
  { key: "products.owned", name: "Premier produit", description: "Avoir des produits (boîtes, figurines, livres) dans sa collection.", family: "hobby", emblem: "box", metric: "products.owned", tiers: defaultTiers([1, 10, 50]) },
  { key: "products.painted", name: "Pinceau", description: "Terminer la peinture de ses figurines.", family: "hobby", emblem: "paintbrush", metric: "products.painted", tiers: defaultTiers([1, 50, 200, 500]), previousThresholds: [[1, 10, 50, 200]] },
  { key: "rpg.line", name: "Gamme complète", description: "Posséder tous les titres d'une gamme de jeu de rôle, dans son édition en cours. La VF et la VO d'un même livre comptent pour un titre.", family: "hobby", emblem: "library", metric: "rpg.line", tiers: defaultTiers([1], "gold") },
  { key: "rpg.scenarios", name: "Conteur", description: "Jouer des scénarios et les noter dans le suivi.", family: "hobby", emblem: "book-open", metric: "rpg.scenarios", tiers: defaultTiers([1, 10, 25, 50]) },
  { key: "rpg.reviews", name: "Critique", description: "Donner son avis sur les parties jouées, dans le suivi.", family: "hobby", emblem: "star", metric: "rpg.reviews", tiers: defaultTiers([1, 10, 25]) },
  // Decks
  { key: "decks.created", name: "Architecte", description: "Créer des decks.", family: "decks", emblem: "copy", metric: "decks.created", tiers: defaultTiers([1, 10, 50]) },
  // Jeu
  { key: "play.matches", name: "À la table", description: "Enregistrer ses parties.", family: "play", emblem: "dices", metric: "play.matches", tiers: defaultTiers([1, 10, 50]) },
  { key: "play.wins", name: "Vainqueur", description: "Remporter des parties enregistrées.", family: "play", emblem: "swords", metric: "play.wins", tiers: defaultTiers([1, 10, 50]) },
  // Évènements
  { key: "events.attended", name: "Habitué", description: "Participer à des évènements.", family: "events", emblem: "calendar", metric: "events.attended", tiers: defaultTiers([1, 10, 50, 100]) },
  { key: "results.tournaments", name: "Compétiteur", description: "Avoir des tournois à son palmarès.", family: "events", emblem: "flag", metric: "results.tournaments", tiers: defaultTiers([1, 10, 50]) },
  { key: "results.podiums", name: "Podium", description: "Finir dans les trois premiers d'un tournoi.", family: "events", emblem: "medal", metric: "results.podiums", tiers: defaultTiers([1, 5, 20], "silver") },
  { key: "results.victories", name: "Champion", description: "Gagner un tournoi.", family: "events", emblem: "trophy", metric: "results.victories", tiers: defaultTiers([1, 5], "gold") },
  // Communauté
  { key: "community.friends", name: "Bande d'amis", description: "Ajouter des amis sur Joutes.", family: "community", emblem: "users", metric: "community.friends", tiers: defaultTiers([1, 10, 50]) },
  { key: "community.groups", name: "Groupe de jeu", description: "Rejoindre un groupe de jeu.", family: "community", emblem: "users-round", metric: "community.groups", tiers: defaultTiers([1]) },
  // Saisons
  { key: "contributions.published", name: "Première contribution", description: "Voir ses propositions publiées au catalogue.", family: "contribution", emblem: "hammer", metric: "contributions.published", tiers: defaultTiers([1, 10, 50, 200]) },
  { key: "contributions.products", name: "Produit accepté", description: "Proposer des produits qui rejoignent le catalogue.", family: "contribution", emblem: "package", metric: "contributions.products", tiers: defaultTiers([1, 10, 50, 200]) },
  { key: "contributions.errata", name: "Errata publié", description: "Proposer des errata, clarifications ou rulings publiés.", family: "contribution", emblem: "gavel", metric: "contributions.errata", tiers: defaultTiers([1, 10, 50, 200]) },
  { key: "contributions.translations", name: "Traducteur", description: "Traduire des cartes, traductions publiées.", family: "contribution", emblem: "languages", metric: "contributions.translations", tiers: defaultTiers([1, 10, 50, 200]) },
  { key: "quiz.streak", name: "Assidu", description: "Répondre au quiz du jour d'un jeu plusieurs jours d'affilée, juste ou faux.", family: "play", emblem: "flame", metric: "quiz.streak", tiers: defaultTiers([7, 30, 100, 365]) },
  { key: "quiz.answered", name: "Révisions", description: "Répondre aux questions du jour.", family: "play", emblem: "lightbulb", metric: "quiz.answered", tiers: defaultTiers([1, 25, 100, 500]) },
  { key: "quiz.found", name: "Arbitre en herbe", description: "Trouver la bonne réponse aux questions du jour.", family: "play", emblem: "scale", metric: "quiz.found", tiers: defaultTiers([1, 25, 100, 500]) },
  { key: "contributions.reviews", name: "Relecteur", description: "Relire les propositions des autres : chaque avis confirmé par la décision compte.", family: "contribution", emblem: "eye", metric: "contributions.reviews", tiers: defaultTiers([1, 10, 50, 200]) },

  { key: "season.halloween", name: "Nuit des lanternes", description: "Participer à trois évènements pendant la saison d'Halloween.", family: "season", emblem: "ghost", metric: "events.season", tiers: defaultTiers([3], "gold"), season: HALLOWEEN_SEASON },
  { key: "season.christmas", name: "Veillée de Noël", description: "Participer à trois évènements en décembre.", family: "season", emblem: "gift", metric: "events.season", tiers: defaultTiers([3], "gold"), season: CHRISTMAS_SEASON },
];

/**
 * Les 13 succès d'avant la refonte, par identifiant de production : leur
 * famille, leur rang et, quand on sait les mesurer, leur mesure.
 */
export const LEGACY_ACHIEVEMENTS: Record<string, { key: string; family: AchievementFamily; rank: AchievementRank; emblem?: string; metric?: AchievementMetric; threshold?: number }> = {
  "6a3efd2d7776f10fd2b7bd38": { key: "legacy.judge-contributor", family: "contribution", rank: "silver" },
  "694e8d8af61a58bd34f06727": { key: "legacy.lair-follower", family: "community", rank: "bronze" },
  "694e8da2f61a58bd34f06728": { key: "legacy.game-follower", family: "community", rank: "bronze" },
  "694e8d78e733c43c5d1d0e27": { key: "legacy.profile-complete", family: "joutes", rank: "bronze" },
  "694e8dc7f61a58bd34f06729": { key: "legacy.challenger", family: "play", rank: "bronze" },
  "6a858ef1f13f83880d141ce0": { key: "account.year-1", family: "joutes", rank: "bronze", emblem: "cake", metric: "account.years", threshold: 1 },
  "6a858f304c9c58985478e40a": { key: "account.year-2", family: "joutes", rank: "silver", emblem: "cake", metric: "account.years", threshold: 2 },
  "6a858f43f13f83880d141ce1": { key: "account.year-3", family: "joutes", rank: "gold", emblem: "cake", metric: "account.years", threshold: 3 },
  "694e8de6f61a58bd34f0672a": { key: "legacy.beta-tester", family: "joutes", rank: "silver" },
  "694e8df703236cbd7d7cace4": { key: "legacy.bug-hunter", family: "joutes", rank: "silver" },
  "694e8dd603236cbd7d7cace3": { key: "legacy.developer", family: "joutes", rank: "gold" },
  "6a8983dddc5be5e02843861c": { key: "legacy.product-owner", family: "joutes", rank: "gold" },
  "6a55ebdc7fe5ba8f712610fa": { key: "legacy.oracle", family: "play", rank: "bronze" },
};

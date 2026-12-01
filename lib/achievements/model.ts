/**
 * Le vocabulaire des succès : rangs, familles, paliers.
 *
 * Module pur, sans base : les écrans, le moteur et les tests en dépendent.
 *
 * Un succès est une **série** de rangs (bronze, argent, or, légendaire) sur une
 * même mesure — « Collectionneur » à 1, 100, 1 000 puis 5 000 cartes. Un succès
 * sans paliers (attribué à la main, ou à un seul seuil) porte un seul rang.
 * Chaque rang gagné est un déblocage à part, avec sa date et ses points.
 */

export const ACHIEVEMENT_RANKS = ["bronze", "silver", "gold", "legendary"] as const;
export type AchievementRank = (typeof ACHIEVEMENT_RANKS)[number];

export function isAchievementRank(value: unknown): value is AchievementRank {
  return typeof value === "string" && (ACHIEVEMENT_RANKS as readonly string[]).includes(value);
}

/** Les points de Renommée par défaut de chaque rang (spec, barème validé le 2026-12-01). */
export const RANK_POINTS: Record<AchievementRank, number> = {
  bronze: 5,
  silver: 15,
  gold: 40,
  legendary: 100,
};

export const RANK_LABELS: Record<AchievementRank, string> = {
  bronze: "Bronze",
  silver: "Argent",
  gold: "Or",
  legendary: "Légendaire",
};

/** Rang d'un succès qui n'en a jamais porté : les déblocages d'avant la refonte. */
export const DEFAULT_RANK: AchievementRank = "bronze";

/** L'or et le légendaire se célèbrent, et eux seuls partent en push. */
export function isMajorRank(rank: AchievementRank): boolean {
  return rank === "gold" || rank === "legendary";
}

export function rankOrder(rank: AchievementRank): number {
  return ACHIEVEMENT_RANKS.indexOf(rank);
}

/**
 * Les familles : une liste fixe, qui remplace la catégorie libre. La couleur
 * est celle du champ de l'écu ; elle est écrite ici en clair parce qu'elle sert
 * dans un SVG, pas dans une classe Tailwind.
 */
export const ACHIEVEMENT_FAMILIES = {
  collection: { label: "Collection", color: "#1d7a63" },
  decks: { label: "Decks", color: "#3557a8" },
  play: { label: "Jeu", color: "#8f4a32" },
  events: { label: "Évènements", color: "#6a44a6" },
  community: { label: "Communauté", color: "#a46a2a" },
  hobby: { label: "Jeu de rôle et figurines", color: "#5b6b2a" },
  contribution: { label: "Contribution", color: "#1f6a86" },
  joutes: { label: "Joutes", color: "#3c4656" },
  season: { label: "Saison", color: "#c45a14" },
} as const;

export type AchievementFamily = keyof typeof ACHIEVEMENT_FAMILIES;
export const ACHIEVEMENT_FAMILY_KEYS = Object.keys(ACHIEVEMENT_FAMILIES) as AchievementFamily[];

export function isAchievementFamily(value: unknown): value is AchievementFamily {
  return typeof value === "string" && value in ACHIEVEMENT_FAMILIES;
}

/**
 * La famille d'un succès d'avant la refonte, devinée de sa catégorie libre.
 * Sert au repli d'affichage tant que la migration n'a pas posé `family`.
 */
export function familyOf(achievement: { family?: string; category?: string }): AchievementFamily {
  if (isAchievementFamily(achievement.family)) return achievement.family;
  const category = (achievement.category ?? "").toLowerCase();
  if (category.includes("contrib")) return "contribution";
  if (category.includes("ligue") || category.includes("tcg")) return "play";
  if (category.includes("collection")) return "collection";
  return "joutes";
}

/** Un palier : le seuil à atteindre pour gagner ce rang, et ce qu'il rapporte. */
export type AchievementTier = {
  rank: AchievementRank;
  threshold: number;
  points: number;
};

/**
 * Des paliers propres : triés par rang, un seul par rang, des seuils
 * strictement croissants. Rend `null` si ce n'est pas le cas, pour que le
 * formulaire d'administration refuse plutôt que d'enregistrer une série
 * illisible.
 */
export function normalizeTiers(tiers: readonly AchievementTier[]): AchievementTier[] | null {
  if (tiers.length === 0) return null;
  const sorted = [...tiers].sort((a, b) => rankOrder(a.rank) - rankOrder(b.rank));
  for (let i = 0; i < sorted.length; i++) {
    const tier = sorted[i];
    if (!isAchievementRank(tier.rank)) return null;
    if (!Number.isFinite(tier.threshold) || tier.threshold < 1) return null;
    if (!Number.isFinite(tier.points) || tier.points < 0) return null;
    if (i > 0) {
      const previous = sorted[i - 1];
      if (previous.rank === tier.rank || previous.threshold >= tier.threshold) return null;
    }
  }
  return sorted.map((tier) => ({ rank: tier.rank, threshold: Math.floor(tier.threshold), points: Math.floor(tier.points) }));
}

/** Les rangs atteints par une valeur : tous ceux dont le seuil est passé. */
export function ranksReached(value: number, tiers: readonly AchievementTier[]): AchievementTier[] {
  return tiers.filter((tier) => value >= tier.threshold);
}

/** Le prochain palier à viser, ou `null` quand la série est terminée. */
export function nextTier(value: number, tiers: readonly AchievementTier[]): AchievementTier | null {
  return tiers.find((tier) => value < tier.threshold) ?? null;
}

/**
 * La progression vers le prochain palier, entre 0 et 1, comptée depuis zéro
 * (« 870 / 1 000 »), comme l'écrit l'écran : c'est la lecture la plus simple
 * et celle que tout le monde fait.
 */
export function progressTo(value: number, tier: AchievementTier | null): number {
  if (!tier) return 1;
  if (tier.threshold <= 0) return 1;
  return Math.max(0, Math.min(1, value / tier.threshold));
}

/**
 * Une saison : les jours d'un mois, chaque année. Un succès de saison se gagne
 * une fois par année (son périmètre est l'année), et seulement pendant elle.
 */
export type AchievementSeason = {
  month: number; // 1 à 12
  fromDay: number;
  toDay: number;
};

export function isValidSeason(season: AchievementSeason): boolean {
  return (
    Number.isInteger(season.month) && season.month >= 1 && season.month <= 12 &&
    Number.isInteger(season.fromDay) && Number.isInteger(season.toDay) &&
    season.fromDay >= 1 && season.toDay <= 31 && season.fromDay <= season.toDay
  );
}

/**
 * Les bornes de la saison de l'année d'une date, en heure de Paris, ou `null`
 * si la date est hors saison. Paris parce que les évènements de Joutes sont
 * français et que le défi d'Halloween comptait déjà ainsi.
 */
export function seasonWindow(season: AchievementSeason, now: Date): { year: number; from: Date; to: Date } | null {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const year = read("year");
  const month = read("month");
  const day = read("day");
  if (month !== season.month || day < season.fromDay || day > season.toDay) return null;
  // Minuit à Paris, à une heure près selon l'heure d'été : la marge ne change
  // rien à un compte d'évènements qui ont lieu le soir.
  const from = new Date(Date.UTC(year, season.month - 1, season.fromDay, -1));
  const to = new Date(Date.UTC(year, season.month - 1, season.toDay, 23));
  return { year, from, to };
}

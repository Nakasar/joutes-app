import type { Achievement, UserAchievement } from "@/lib/types/Achievement";
import { isAchievementMetric, metricDefinition } from "./metrics-catalog";
import {
  ACHIEVEMENT_FAMILIES,
  ACHIEVEMENT_FAMILY_KEYS,
  ACHIEVEMENT_RANKS,
  DEFAULT_RANK,
  familyOf,
  rankOrder,
  seasonWindow,
  type AchievementFamily,
  type AchievementRank,
} from "./model";

/**
 * Le tableau des succès d'un compte, tel que les écrans le montrent : chaque
 * succès avec ses rangs gagnés, ses périmètres, sa progression et sa rareté.
 *
 * Module pur : la page du compte, le profil public, l'API mobile et les tests
 * lisent la même règle. Les dates sortent en chaînes ISO, pour traverser la
 * frontière d'un composant client sans surprise.
 *
 * Deux lecteurs :
 * - `owner`, le joueur lui-même : tout le catalogue, les succès cachés qu'il n'a
 *   pas encore en « succès secret » (ni nom, ni description), sa progression ;
 * - `visitor`, quelqu'un d'autre : seulement ce qui est gagné. Un succès caché
 *   ne se révèle pas plus par son absence que par sa présence.
 */

export type BoardViewer = "owner" | "visitor";

export type ProgressInput = {
  metric: string;
  scope?: string;
  scopeLabel?: string;
  value: number;
  target?: number;
};

export type BoardTier = {
  rank: AchievementRank;
  /** Seuil d'un palier automatique ; absent pour un succès accordé par l'équipe. */
  threshold?: number;
  points: number;
  won: boolean;
  /** Absent quand la date d'un vieux déblocage ne se lit pas. */
  unlockedAt?: string;
  /** Part des comptes qui ont ce rang, entre 0 et 1. */
  rarity: number | null;
};

export type BoardScope = {
  scope: string;
  label: string;
  rank: AchievementRank;
  unlockedAt: string;
};

export type BoardProgress = {
  /** Absent tant que le moteur n'a jamais lu la mesure pour ce compte. */
  value?: number;
  target: number;
  rank: AchievementRank;
  points: number;
  scopeLabel?: string;
};

export type BoardEntry = {
  id: string;
  key?: string;
  /** Succès caché pas encore gagné : on ne montre que sa place. */
  secret: boolean;
  name: string;
  description: string;
  emblem?: string;
  icon?: string;
  iconImage?: string;
  family: AchievementFamily;
  /** Couleur du champ de l'écu. */
  color: string;
  mode: "auto" | "manual";
  metric?: string;
  /** L'unité de la mesure, en français (les écrans la traduisent par `metric`). */
  unit?: string;
  /** Se gagne plusieurs fois, une par périmètre (extension, gamme, année). */
  repeatable: boolean;
  tiers: BoardTier[];
  /** Le plus haut rang gagné, tous périmètres confondus. */
  topRank: AchievementRank | null;
  points: number;
  scopes: BoardScope[];
  progress: BoardProgress | null;
  /** Rareté du rang le plus haut gagné, ou du premier rang s'il n'y en a aucun. */
  rarity: number | null;
  season?: { month: number; fromDay: number; toDay: number; endsAt?: string };
  retired: boolean;
  isStatus: boolean;
  firstUnlockedAt?: string;
  lastUnlockedAt?: string;
};

export type Board = {
  entries: BoardEntry[];
  /** La Renommée : la somme des points de chaque déblocage. */
  renown: number;
  /** Succès dont au moins un rang est gagné. */
  unlocked: number;
  /** Succès que ce lecteur voit (secrets compris pour le joueur lui-même). */
  total: number;
  /** Nombre de déblocages par rang (un Play Set sur deux extensions compte deux ors). */
  rankCounts: Record<AchievementRank, number>;
  /** Les trois succès les plus proches de leur prochain rang (joueur lui-même seulement). */
  nearby: BoardEntry[];
};

/** Noël a son rouge ; les autres saisons gardent l'orangé de la famille. */
const CHRISTMAS_COLOR = "#a3202f";

function colorOf(achievement: Achievement, family: AchievementFamily): string {
  if (family === "season" && achievement.season?.month === 12) return CHRISTMAS_COLOR;
  return ACHIEVEMENT_FAMILIES[family].color;
}

function iso(date: Date | string | undefined): string | undefined {
  if (!date) return undefined;
  const time = new Date(date).getTime();
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function rankOfUnlock(unlock: UserAchievement, achievement: Achievement): AchievementRank {
  return unlock.rank ?? achievement.rank ?? achievement.tiers?.[0]?.rank ?? DEFAULT_RANK;
}

function pointsOfUnlock(unlock: UserAchievement, achievement: Achievement): number {
  return typeof unlock.points === "number" ? unlock.points : achievement.points ?? 0;
}

export function buildBoard(input: {
  achievements: readonly Achievement[];
  unlocks: readonly UserAchievement[];
  progress: readonly ProgressInput[];
  /** Comptes par rang, clé `succès|rang` (voir `countRankHolders`). */
  holders: ReadonlyMap<string, number>;
  accounts: number;
  viewer: BoardViewer;
  now: Date;
}): Board {
  const { achievements, unlocks, progress, holders, accounts, viewer, now } = input;

  const unlocksById = new Map<string, UserAchievement[]>();
  for (const unlock of unlocks) {
    const list = unlocksById.get(unlock.achievementId) ?? [];
    list.push(unlock);
    unlocksById.set(unlock.achievementId, list);
  }

  const rarityOf = (id: string, rank: AchievementRank): number | null => {
    if (accounts <= 0) return null;
    return Math.min(1, (holders.get(`${id}|${rank}`) ?? 0) / accounts);
  };

  const rankCounts = Object.fromEntries(ACHIEVEMENT_RANKS.map((rank) => [rank, 0])) as Record<AchievementRank, number>;
  let renown = 0;
  const entries: BoardEntry[] = [];

  for (const achievement of achievements) {
    const own = unlocksById.get(achievement.id) ?? [];
    for (const unlock of own) {
      renown += pointsOfUnlock(unlock, achievement);
      rankCounts[rankOfUnlock(unlock, achievement)] += 1;
    }

    const won = own.length > 0;
    if (!won && viewer === "visitor") continue;
    if (!won && achievement.retired) continue;

    const family = familyOf(achievement);
    const color = colorOf(achievement, family);
    const metric = isAchievementMetric(achievement.metric) ? achievement.metric : undefined;
    const definition = metric ? metricDefinition(metric) : undefined;
    const isAuto = achievement.mode === "auto" && Boolean(metric) && (achievement.tiers?.length ?? 0) > 0;
    const repeatable = Boolean(achievement.season) || definition?.kind === "completion";

    if (!won && achievement.isHidden) {
      entries.push({
        id: achievement.id,
        secret: true,
        name: "",
        description: "",
        family,
        color,
        mode: isAuto ? "auto" : "manual",
        repeatable: false,
        tiers: [],
        topRank: null,
        points: 0,
        scopes: [],
        progress: null,
        rarity: null,
        retired: false,
        isStatus: Boolean(achievement.isStatus),
      });
      continue;
    }

    const tierDefs = isAuto
      ? achievement.tiers!
      : [{ rank: achievement.rank ?? DEFAULT_RANK, threshold: undefined, points: achievement.points ?? 0 }];

    // Date du premier déblocage de chaque rang, tous périmètres confondus.
    const firstByRank = new Map<AchievementRank, string>();
    for (const unlock of own) {
      const rank = rankOfUnlock(unlock, achievement);
      const at = iso(unlock.unlockedAt);
      if (!at) {
        if (!firstByRank.has(rank)) firstByRank.set(rank, "");
        continue;
      }
      const known = firstByRank.get(rank);
      if (!known || at < known) firstByRank.set(rank, at);
    }

    const tiers: BoardTier[] = tierDefs.map((tier) => ({
      rank: tier.rank,
      ...(tier.threshold !== undefined ? { threshold: tier.threshold } : {}),
      points: tier.points,
      won: firstByRank.has(tier.rank),
      ...(firstByRank.get(tier.rank) ? { unlockedAt: firstByRank.get(tier.rank) } : {}),
      rarity: rarityOf(achievement.id, tier.rank),
    }));

    const wonRanks = [...firstByRank.keys()].sort((a, b) => rankOrder(b) - rankOrder(a));
    const topRank = wonRanks[0] ?? null;

    // Les périmètres gagnés, le plus haut rang de chacun.
    const scopeMap = new Map<string, BoardScope>();
    for (const unlock of own) {
      if (!unlock.scope) continue;
      const rank = rankOfUnlock(unlock, achievement);
      const known = scopeMap.get(unlock.scope);
      const at = iso(unlock.unlockedAt) ?? "";
      if (!known || rankOrder(rank) > rankOrder(known.rank)) {
        scopeMap.set(unlock.scope, { scope: unlock.scope, label: unlock.scopeLabel ?? unlock.scope, rank, unlockedAt: at });
      }
    }
    const scopes = [...scopeMap.values()].sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt));

    const window = achievement.season ? seasonWindow(achievement.season, now) : null;

    let entryProgress: BoardProgress | null = null;
    if (isAuto && viewer === "owner" && !achievement.retired) {
      entryProgress = progressOf(achievement, progress, firstByRank, scopeMap, window?.year);
    }

    const dates = own.map((unlock) => iso(unlock.unlockedAt)).filter((at): at is string => Boolean(at)).sort();

    entries.push({
      id: achievement.id,
      ...(achievement.key ? { key: achievement.key } : {}),
      secret: false,
      name: achievement.name,
      description: achievement.description,
      ...(achievement.emblem ? { emblem: achievement.emblem } : {}),
      ...(achievement.icon ? { icon: achievement.icon } : {}),
      ...(achievement.iconImage ? { iconImage: achievement.iconImage } : {}),
      family,
      color,
      mode: isAuto ? "auto" : "manual",
      ...(metric && definition ? { metric, unit: definition.unit } : {}),
      repeatable,
      tiers,
      topRank,
      points: own.reduce((sum, unlock) => sum + pointsOfUnlock(unlock, achievement), 0),
      scopes,
      progress: entryProgress,
      rarity: rarityOf(achievement.id, topRank ?? tierDefs[0].rank),
      ...(achievement.season
        ? { season: { ...achievement.season, ...(window ? { endsAt: window.to.toISOString() } : {}) } }
        : {}),
      retired: Boolean(achievement.retired),
      isStatus: Boolean(achievement.isStatus),
      ...(dates.length > 0 ? { firstUnlockedAt: dates[0], lastUnlockedAt: dates[dates.length - 1] } : {}),
    });
  }

  const familyIndex = (family: AchievementFamily) => ACHIEVEMENT_FAMILY_KEYS.indexOf(family);
  entries.sort(
    (a, b) =>
      familyIndex(a.family) - familyIndex(b.family) ||
      Number(a.secret) - Number(b.secret) ||
      Number(b.topRank !== null) - Number(a.topRank !== null),
  );

  const nearby =
    viewer === "owner"
      ? entries
          .filter((entry) => entry.progress?.value !== undefined && entry.progress.value > 0)
          .map((entry) => ({ entry, ratio: entry.progress!.value! / entry.progress!.target }))
          .filter(({ ratio }) => ratio < 1)
          .sort((a, b) => b.ratio - a.ratio)
          .slice(0, 3)
          .map(({ entry }) => entry)
      : [];

  return {
    entries,
    renown,
    unlocked: entries.filter((entry) => entry.topRank !== null).length,
    total: entries.length,
    rankCounts,
    nearby,
  };
}

/**
 * Le prochain rang à viser, et où en est la mesure.
 *
 * - une série de paliers : le premier palier pas encore gagné ;
 * - une complétion (Play Set, gamme) : le périmètre pas encore gagné le plus
 *   avancé ;
 * - une saison : seulement pendant la saison, sur le compte de l'année.
 */
function progressOf(
  achievement: Achievement,
  progress: readonly ProgressInput[],
  wonRanks: ReadonlyMap<AchievementRank, string>,
  wonScopes: ReadonlyMap<string, BoardScope>,
  seasonYear: number | undefined,
): BoardProgress | null {
  const metric = achievement.metric!;
  const tiers = achievement.tiers!;
  const kind = metricDefinition(metric).kind;

  if (kind === "completion") {
    const tier = tiers[0];
    const best = progress
      .filter((row) => row.metric === metric && row.scope && !wonScopes.has(row.scope) && row.target && row.target > 0)
      .sort((a, b) => b.value / b.target! - a.value / a.target!)[0];
    if (!best) return null;
    return { value: best.value, target: best.target!, rank: tier.rank, points: tier.points, ...(best.scopeLabel ? { scopeLabel: best.scopeLabel } : {}) };
  }

  if (achievement.season) {
    if (seasonYear === undefined) return null;
    const scope = String(seasonYear);
    const row = progress.find((candidate) => candidate.metric === `${metric}:${achievement.key ?? achievement.id}` && candidate.scope === scope);
    const tier = tiers.find((candidate) => !wonScopes.has(scope) || rankOrder(candidate.rank) > rankOrder(wonScopes.get(scope)!.rank));
    if (!tier) return null;
    return { ...(row ? { value: row.value } : {}), target: tier.threshold, rank: tier.rank, points: tier.points };
  }

  const tier = tiers.find((candidate) => !wonRanks.has(candidate.rank));
  if (!tier) return null;
  const row = progress.find((candidate) => candidate.metric === metric && !candidate.scope);
  return { ...(row ? { value: row.value } : {}), target: tier.threshold, rank: tier.rank, points: tier.points };
}

/**
 * La vitrine d'un profil : les succès choisis par le joueur, dans son ordre, ou
 * à défaut ses trois plus rares. Un succès choisi puis disparu (supprimé, ou
 * pas encore gagné) est sauté.
 */
export const SHOWCASE_SIZE = 3;

export function showcaseOf(board: Board, chosen: readonly string[] | undefined): BoardEntry[] {
  const won = board.entries.filter((entry) => entry.topRank !== null && !entry.secret);
  if (chosen && chosen.length > 0) {
    const byId = new Map(won.map((entry) => [entry.id, entry]));
    const picked = chosen.map((id) => byId.get(id)).filter((entry): entry is BoardEntry => Boolean(entry));
    if (picked.length > 0) return picked.slice(0, SHOWCASE_SIZE);
  }
  return [...won]
    .sort(
      (a, b) =>
        (a.rarity ?? 1) - (b.rarity ?? 1) ||
        rankOrder(b.topRank!) - rankOrder(a.topRank!) ||
        (b.lastUnlockedAt ?? "").localeCompare(a.lastUnlockedAt ?? ""),
    )
    .slice(0, SHOWCASE_SIZE);
}

import { metricDefinition, isAchievementMetric } from "./metrics-catalog";
import { ranksReached, type AchievementRank } from "./model";
import type { Achievement } from "@/lib/types/Achievement";

/**
 * Ce qu'une lecture de mesure fait gagner : la règle, sans base.
 *
 * Un succès gagné reste gagné (décision du 2026-12-01) : ce module ne dit
 * jamais de retirer quoi que ce soit, il liste ce qui est atteint, et c'est
 * l'écriture qui ignore ce qui l'était déjà.
 */

export type Reading = { value: number; target?: number; scope?: string; scopeLabel?: string };

export type Earned = {
  rank: AchievementRank;
  points: number;
  scope?: string;
  scopeLabel?: string;
};

/** Un succès que le moteur évalue : automatique, en service, sur une mesure connue, avec des paliers. */
export function isEvaluable(achievement: Achievement): boolean {
  return (
    achievement.mode === "auto" &&
    !achievement.retired &&
    isAchievementMetric(achievement.metric) &&
    Array.isArray(achievement.tiers) &&
    achievement.tiers.length > 0
  );
}

export function earnedFrom(achievement: Achievement, readings: readonly Reading[], seasonYear?: number): Earned[] {
  if (!isEvaluable(achievement)) return [];
  const tiers = achievement.tiers!;
  const kind = metricDefinition(achievement.metric!).kind;
  const earned: Earned[] = [];

  for (const reading of readings) {
    if (kind === "completion") {
      // Une complétion est gagnée quand tout est possédé : tous ses paliers d'un coup
      // (il n'y en a d'ordinaire qu'un).
      if (!reading.target || reading.target <= 0 || reading.value < reading.target) continue;
      for (const tier of tiers) {
        earned.push({ rank: tier.rank, points: tier.points, scope: reading.scope, scopeLabel: reading.scopeLabel });
      }
      continue;
    }

    const scope = seasonYear !== undefined ? String(seasonYear) : undefined;
    const scopeLabel = seasonYear !== undefined ? String(seasonYear) : undefined;
    for (const tier of ranksReached(reading.value, tiers)) {
      earned.push({ rank: tier.rank, points: tier.points, scope, scopeLabel });
    }
  }

  return earned;
}

/** La clé d'un déblocage : un rang, dans un périmètre. */
export function unlockKey(achievementId: string, rank: AchievementRank, scope?: string | null): string {
  return `${achievementId}|${rank}|${scope ?? ""}`;
}

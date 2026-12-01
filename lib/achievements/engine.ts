import "server-only";

import {
  claimTimedRefresh,
  getAutoAchievements,
  recordUnlock,
  saveProgress,
} from "@/lib/db/achievements";
import { createNotification } from "@/lib/db/notifications";
import type { Achievement } from "@/lib/types/Achievement";
import { earnedFrom, isEvaluable } from "./evaluate";
import { metricDefinition, metricsOfTopics, type AchievementMetric, type AchievementTopic } from "./metrics-catalog";
import { readMetric, type MetricReading } from "./metrics";
import { isMajorRank, RANK_LABELS, seasonWindow, type AchievementRank } from "./model";

/**
 * Le moteur des succès : relire les mesures d'un sujet pour un compte, et
 * écrire ce qui vient d'être atteint.
 *
 * Pas d'attribution rétroactive (décision du 2026-12-01) : rien ne parcourt les
 * comptes en masse. Un compte est évalué quand il agit ; un seuil qu'il avait
 * déjà passé avant la mise en service lui est donc accordé à sa prochaine
 * action sur ce sujet.
 */

export type NewUnlock = {
  achievement: Achievement;
  rank: AchievementRank;
  points: number;
  scopeLabel?: string;
};

/** Une complétion relit toute la collection : pas plus d'une fois par minute et par compte. */
const COMPLETION_EVERY_MS = 60_000;

/** Seasonal progress lives under its own key: one achievement, one window. */
function seasonalProgressKey(achievement: Achievement): string {
  return `${achievement.metric}:${achievement.key ?? achievement.id}`;
}

export async function checkAchievements(
  userId: string,
  topics: readonly AchievementTopic[],
  now: Date = new Date(),
): Promise<NewUnlock[]> {
  const metrics = new Set(metricsOfTopics(topics));
  const achievements = (await getAutoAchievements()).filter(
    (achievement) => isEvaluable(achievement) && metrics.has(achievement.metric!),
  );
  if (achievements.length === 0) return [];

  const readings = new Map<AchievementMetric, MetricReading[] | null>();
  const readOnce = async (metric: AchievementMetric): Promise<MetricReading[] | null> => {
    if (readings.has(metric)) return readings.get(metric)!;
    let result: MetricReading[] | null;
    if (metricDefinition(metric).kind === "completion" && !(await claimTimedRefresh(userId, metric, now, COMPLETION_EVERY_MS))) {
      result = null;
    } else {
      result = await readMetric(metric, userId, { now });
    }
    readings.set(metric, result);
    return result;
  };

  const unlocked: NewUnlock[] = [];

  for (const achievement of achievements) {
    const metric = achievement.metric!;
    let current: MetricReading[] | null;
    let seasonYear: number | undefined;

    if (achievement.season) {
      const window = seasonWindow(achievement.season, now);
      if (!window) continue;
      seasonYear = window.year;
      current = await readMetric(metric, userId, { now, window });
      await saveProgress(userId, seasonalProgressKey(achievement), current.map((reading) => ({ ...reading, scope: String(window.year) })), now);
    } else {
      current = await readOnce(metric);
    }
    if (!current) continue;

    for (const earned of earnedFrom(achievement, current, seasonYear)) {
      const created = await recordUnlock({
        userId,
        achievementId: achievement.id,
        rank: earned.rank,
        points: earned.points,
        scope: earned.scope,
        scopeLabel: earned.scopeLabel,
        source: "auto",
        now,
      });
      if (created) {
        unlocked.push({ achievement, rank: earned.rank, points: earned.points, scopeLabel: earned.scopeLabel });
      }
    }
  }

  for (const [metric, current] of readings) {
    if (current) await saveProgress(userId, metric, current, now);
  }

  if (unlocked.length > 0) await announce(userId, unlocked);
  return unlocked;
}

function describe(unlock: NewUnlock): string {
  const scope = unlock.scopeLabel ? ` · ${unlock.scopeLabel}` : "";
  return `${unlock.achievement.name} (${RANK_LABELS[unlock.rank].toLowerCase()})${scope}`;
}

/**
 * Une notification par évaluation, pas par rang : un joueur qui passe d'un coup
 * le bronze et l'argent reçoit un seul message. Elle ne sonne (push, Discord)
 * que si l'un des rangs est de l'or ou du légendaire.
 */
async function announce(userId: string, unlocks: NewUnlock[]): Promise<void> {
  const total = unlocks.reduce((sum, unlock) => sum + unlock.points, 0);
  const major = unlocks.some((unlock) => isMajorRank(unlock.rank));
  const [first] = unlocks;
  const title =
    unlocks.length === 1
      ? `Succès ${RANK_LABELS[first.rank].toLowerCase()} : ${first.achievement.name}`
      : `${unlocks.length} succès gagnés`;
  const description =
    unlocks.length === 1
      ? `${first.scopeLabel ? `${first.scopeLabel}. ` : ""}${first.achievement.description} +${total} Renommée.`
      : `${unlocks.map(describe).join(", ")}. +${total} Renommée.`;

  await createNotification({
    type: "user",
    userId,
    title,
    description,
    link: "/account?tab=achievements",
    ...(major ? {} : { silent: true }),
  }).catch((error) => console.error("[succès] notification impossible", error));
}

/**
 * Ce qui change avec le temps sans action du joueur : un évènement passé, un
 * résultat importé par l'équipe, l'ancienneté. Les cartes et les produits n'y
 * sont pas : ils ne bougent que quand le joueur agit, et le relire ici
 * reviendrait à parcourir les collections de tous les visiteurs.
 */
export const TIMED_TOPICS: AchievementTopic[] = ["events", "results", "account"];
const TIMED_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Relit, au plus toutes les six heures, les mesures qui avancent sans action :
 * un évènement auquel on était inscrit devient « joué » le lendemain, un compte
 * prend un an. Appelé quand le joueur navigue (annonces des déblocages).
 */
export async function refreshTimedAchievements(userId: string, now: Date = new Date()): Promise<NewUnlock[]> {
  if (!(await claimTimedRefresh(userId, "refresh", now, TIMED_EVERY_MS))) return [];
  return checkAchievements(userId, TIMED_TOPICS, now);
}

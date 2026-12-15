import { DateTime } from "luxon";
import type { DailyStreak } from "./types";

/**
 * Les jours du quiz du jour. Un jour commence à minuit, heure de Paris, pour
 * tout le monde : c'est l'heure de la communauté, et une même question par jour
 * n'a de sens que si tout le monde change de jour en même temps.
 */
export const DAILY_QUIZ_ZONE = "Europe/Paris";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: unknown): value is string {
  return typeof value === "string" && DAY_PATTERN.test(value) && DateTime.fromISO(value).isValid;
}

/** Le jour (« 2026-12-15 ») d'un instant, heure de Paris. */
export function dayOf(at: Date = new Date()): string {
  return DateTime.fromJSDate(at).setZone(DAILY_QUIZ_ZONE).toISODate()!;
}

/** L'heure (0-23) d'un instant, heure de Paris : celle des envois. */
export function hourOf(at: Date = new Date()): number {
  return DateTime.fromJSDate(at).setZone(DAILY_QUIZ_ZONE).hour;
}

export function addDays(day: string, days: number): string {
  return DateTime.fromISO(day, { zone: DAILY_QUIZ_ZONE }).plus({ days }).toISODate()!;
}

/**
 * La série après une réponse comptée le jour `day`.
 *
 * Une série compte les jours répondus d'affilée, juste ou faux : on récompense
 * l'assiduité, pas la chance. Répondre deux fois le même jour (la question
 * bonus Joutes Expert) ne l'allonge pas.
 */
export function nextStreak(
  previous: Pick<DailyStreak, "current" | "best" | "lastDay"> | null,
  day: string
): { current: number; best: number; lastDay: string } {
  if (!previous) return { current: 1, best: 1, lastDay: day };
  if (previous.lastDay === day) return { current: previous.current, best: previous.best, lastDay: day };
  // Une réponse plus ancienne que la dernière ne refait pas la série.
  if (previous.lastDay > day) return { current: previous.current, best: previous.best, lastDay: previous.lastDay };
  const current = previous.lastDay === addDays(day, -1) ? previous.current + 1 : 1;
  return { current, best: Math.max(previous.best, current), lastDay: day };
}

/**
 * La série telle qu'on l'affiche aujourd'hui : elle tient tant que la dernière
 * réponse date d'aujourd'hui ou d'hier (il reste la journée pour la prolonger),
 * et retombe à 0 au-delà.
 */
export function liveStreak(streak: Pick<DailyStreak, "current" | "lastDay"> | null, today: string): number {
  if (!streak) return 0;
  if (streak.lastDay === today || streak.lastDay === addDays(today, -1)) return streak.current;
  return 0;
}

/**
 * Les abonnements aux rendez-vous de Joutes : un rendez-vous (le quiz de
 * règles du jour, plus tard les mots fléchés de la semaine…) × un jeu × des
 * canaux × une heure d'envoi.
 *
 * Le registre est ouvert : un nouveau mini-jeu y ajoute son rendez-vous, et
 * l'écran d'abonnements, l'API et le cron le reprennent. Seul le quiz de
 * règles est livré pour l'instant.
 */

import type { Locale } from "@/i18n/config";

export type ContentSubscriptionKind = "daily-rules-quiz";

export type ContentSubscriptionChannels = {
  /** Notification de l'application (push sur le téléphone et le navigateur, et la cloche). */
  push: boolean;
  /** Message privé du robot Discord. */
  discord: boolean;
};

export type ContentSubscription = {
  id: string;
  userId: string;
  kind: ContentSubscriptionKind;
  gameId: string;
  channels: ContentSubscriptionChannels;
  /** Heure d'envoi, de 0 à 23, heure de Paris. */
  hour: number;
  /** Langue des envois (notification, message privé) : celle du site ou de l'application au moment de s'abonner. */
  lang?: Locale;
  /** Dernier jour (Paris) où le rendez-vous a été envoyé : jamais deux fois le même jour. */
  lastSentDay?: string;
  createdAt: Date;
  updatedAt: Date;
};

export type SubscriptionKindDefinition = {
  kind: ContentSubscriptionKind;
  /** Cadence d'envoi. */
  cadence: "daily" | "weekly";
  /** La fonctionnalité de jeu qui doit être active pour qu'on puisse s'abonner. */
  gameFeature: "quizz";
  defaultHour: number;
};

export const SUBSCRIPTION_KINDS: Record<ContentSubscriptionKind, SubscriptionKindDefinition> = {
  "daily-rules-quiz": { kind: "daily-rules-quiz", cadence: "daily", gameFeature: "quizz", defaultHour: 9 },
};

export function isSubscriptionKind(value: unknown): value is ContentSubscriptionKind {
  return typeof value === "string" && value in SUBSCRIPTION_KINDS;
}

export const DEFAULT_CHANNELS: ContentSubscriptionChannels = { push: true, discord: false };

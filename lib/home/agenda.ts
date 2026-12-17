import type { CampaignSessionItem } from "@/lib/types/Character";
import type { Event } from "@/lib/types/Event";

/** Une échéance de « Ce qui m'attend » : un événement, ou une séance de campagne. */
export type AgendaItem = { kind: "event"; event: Event; startsAt: string } | { kind: "session"; session: CampaignSessionItem; startsAt: string };

/**
 * Range événements et séances de campagne sur une même ligne du temps, et en
 * garde les `max` premiers. À la même heure, la séance passe devant : c'est
 * un rendez-vous fixé avec des amis, l'événement reste une proposition.
 */
export function mergeAgenda(events: Event[], sessions: CampaignSessionItem[], max: number): AgendaItem[] {
  const items: AgendaItem[] = [
    ...sessions.map((session) => ({ kind: "session" as const, session, startsAt: session.startsAt })),
    ...events.map((event) => ({ kind: "event" as const, event, startsAt: event.startDateTime })),
  ];
  const at = (item: AgendaItem) => {
    const ms = Date.parse(item.startsAt);
    return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
  };
  // Un tri stable : à égalité, les séances (posées d'abord) restent devant.
  return items.sort((a, b) => at(a) - at(b)).slice(0, max);
}

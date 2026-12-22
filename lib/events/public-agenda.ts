import "server-only";

import { ObjectId } from "mongodb";
import { cacheLife } from "next/cache";
import { getAllEvents } from "@/lib/db/events";
import { getGameById } from "@/lib/db/games";
import type { Event } from "@/lib/types/Event";

/**
 * L'agenda des lieux publics sur un mois, pour qui n'a pas de compte. Il est le
 * même pour tous les visiteurs : une lecture sert une demi-heure, comme sur
 * l'accueil.
 */
async function readPublicMonth(year: number, month: number): Promise<Event[]> {
  "use cache: remote";
  cacheLife({ stale: 300, revalidate: 1800, expire: 3600 });
  // Les nombres sont déjà comptés : les identifiants ne restent pas en cache, où
  // une liste qu'on vient de masquer sortirait encore pendant une heure.
  return (await getAllEvents({ year, month })).map((event) => ({
    ...event,
    participants: [],
    participantRegistrations: undefined,
    favoritedBy: [],
  }));
}

export async function readPublicEvents({ year, month, afterDate, beforeDate, gameId }: {
  year?: number;
  month?: number;
  afterDate?: string;
  beforeDate?: string;
  gameId?: string;
}): Promise<Event[]> {
  // Des bornes à la milliseconde ne se partagent pas : seul le mois passe par le cache.
  const events =
    year && month && !afterDate && !beforeDate
      ? await readPublicMonth(year, month)
      : await getAllEvents({ year, month, afterDate, beforeDate });
  if (!gameId) return events;
  if (!ObjectId.isValid(gameId)) return [];
  const game = await getGameById(gameId);
  return game ? events.filter((event) => event.gameName === game.name) : [];
}

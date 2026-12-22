import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { auth } from "@/lib/auth";
import { getEventsByLairId, getEventsForUser, getEventsByLairIds } from "@/lib/db/events";
import { Event } from "@/lib/types/Event";
import { getLairIdsNearLocation } from "@/lib/db/lairs";
import { findVisibleLair } from "@/lib/api/lairs";
import { getUserById } from "@/lib/db/users";
import { hasHighlight } from "@/lib/events/highlights";
import { eventForViewer } from "@/lib/events/viewer";
import { visitorWindow } from "@/lib/events/agenda-window";
import { readPublicEvents } from "@/lib/events/public-agenda";
import { withHighlights } from "@/lib/events/highlights-service";
import { listCampaignSessionsFor } from "@/lib/db/campaigns";
import type { CampaignSessionItem } from "@/lib/types/Character";
import { DateTime } from "luxon";

/**
 * Marge de la requête sur les bornes `afterDate` / `beforeDate`.
 *
 * `startDateTime` n'est pas stocké dans une forme unique : les événements
 * moissonnés portent un décalage explicite (`…+02:00`), ceux saisis sur le
 * site la forme `Z`. Comparer ces chaînes à une borne UTC caractère par
 * caractère revient à comparer une heure locale à un instant : un événement
 * de 23 h à Paris sort avant ou après la borne selon sa forme, pas selon son
 * heure. Même remède que `countUserAttendanceBetween` : la requête ratisse
 * une journée plus large — elle reste indexable — et le tri fin se fait en
 * mémoire, sur des instants réellement analysés.
 */
const SCAN_MARGIN_MS = 24 * 60 * 60 * 1000;

function widened(iso: string | undefined, direction: -1 | 1): string | undefined {
  if (!iso) return undefined;
  return new Date(new Date(iso).getTime() + direction * SCAN_MARGIN_MS).toISOString();
}

function withinBounds(events: Event[], afterDate?: string, beforeDate?: string): Event[] {
  if (!afterDate && !beforeDate) return events;
  const after = afterDate ? Date.parse(afterDate) : -Infinity;
  const before = beforeDate ? Date.parse(beforeDate) : Infinity;
  return events.filter((event) => {
    const start = Date.parse(event.startDateTime);
    // Une date illisible ne se laisse pas ranger : on la garde plutôt que de
    // la faire disparaître d'un agenda pour un défaut de forme.
    if (Number.isNaN(start)) return true;
    return start >= after && start <= before;
  });
}

/**
 * La fenêtre où chercher les séances de campagne : les bornes demandées, sinon
 * le mois regardé (à l'heure de Paris, comme le calendrier), sinon ce qui
 * vient dans l'année.
 */
function sessionRange(month: number | undefined, year: number | undefined, afterDate?: string, beforeDate?: string): { from: Date; to: Date } {
  if (afterDate || beforeDate) {
    return { from: afterDate ? new Date(afterDate) : new Date(0), to: beforeDate ? new Date(beforeDate) : DateTime.now().plus({ years: 1 }).toJSDate() };
  }
  if (month && year) {
    const start = DateTime.fromObject({ year, month, day: 1 }, { zone: "Europe/Paris" });
    return { from: start.toJSDate(), to: start.endOf("month").toJSDate() };
  }
  return { from: new Date(), to: DateTime.now().plus({ years: 1 }).toJSDate() };
}

export async function GET(request: NextRequest) {
  try {
    // Get session
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    // Get query parameters
    const searchParams = request.nextUrl.searchParams;
    const month = searchParams.get("month");
    const year = searchParams.get("year");
    const gameId = searchParams.get("gameId") || "followed"; // Par défaut: jeux suivis
    const lairId = searchParams.get("lairId");
    const userLat = searchParams.get("userLat");
    const userLon = searchParams.get("userLon");
    const maxDistance = searchParams.get("maxDistance");
    // Bornes optionnelles indépendantes du calendrier mois/année, pour un
    // client qui veut "les prochains événements" sans se limiter au mois en
    // cours (ex. afterDate=<now ISO>) ou "les événements passés" à la
    // demande (ex. beforeDate=<now ISO>).
    const afterDateParam = searchParams.get("afterDate");
    const beforeDateParam = searchParams.get("beforeDate");

    // Normalisées en UTC ISO avant d'être comparées (en base) à startDateTime,
    // lui-même stocké en ISO : une entrée non ISO/avec un autre format
    // produirait sinon une comparaison lexicographique incohérente.
    let afterDate: string | undefined;
    let beforeDate: string | undefined;
    if (afterDateParam) {
      const parsed = new Date(afterDateParam);
      if (isNaN(parsed.getTime())) {
        return NextResponse.json({ error: "Paramètres de date invalides" }, { status: 400 });
      }
      afterDate = parsed.toISOString();
    }
    if (beforeDateParam) {
      const parsed = new Date(beforeDateParam);
      if (isNaN(parsed.getTime())) {
        return NextResponse.json({ error: "Paramètres de date invalides" }, { status: 400 });
      }
      beforeDate = parsed.toISOString();
    }
    if (afterDate && beforeDate && afterDate > beforeDate) {
      return NextResponse.json({ error: "Paramètres de date invalides" }, { status: 400 });
    }
    // Ce que la base reçoit : les bornes élargies d'une journée ; ce que la
    // réponse rend : les bornes exactes, appliquées sur des instants analysés.
    const scanBounds = { afterDate: widened(afterDate, -1), beforeDate: widened(beforeDate, 1) };

    // Un jeu se désigne par son identifiant, ou par les deux valeurs
    // spéciales. Autre chose n'est pas un jeu : 400 plutôt qu'une conversion
    // en ObjectId qui échouerait en base.
    if (gameId !== "followed" && gameId !== "all" && !ObjectId.isValid(gameId)) {
      return NextResponse.json({ error: "Paramètre gameId invalide" }, { status: 400 });
    }

    // Validate month and year
    const monthNum = month ? parseInt(month, 10) : undefined;
    const yearNum = year ? parseInt(year, 10) : undefined;

    // Parse geolocation parameters
    let userLocation: { latitude: number; longitude: number } | undefined;
    let maxDistanceNum: number | undefined;

    if (userLat && userLon) {
      const lat = parseFloat(userLat);
      const lon = parseFloat(userLon);
      if (!isNaN(lat) && !isNaN(lon)) {
        userLocation = { latitude: lat, longitude: lon };
      }
    }

    if (maxDistance) {
      const dist = parseFloat(maxDistance);
      if (!isNaN(dist) && dist > 0) {
        maxDistanceNum = dist;
      }
    }

    if (
      (monthNum && (monthNum < 1 || monthNum > 12)) ||
      (yearNum && (yearNum < 2000 || yearNum > 3000))
    ) {
      return NextResponse.json(
        { error: "Paramètres de date invalides" },
        { status: 400 }
      );
    }

    let events: Event[];
    // Les séances de mes campagnes : dans mon agenda seulement, pas dans celui d'un lieu.
    let campaignSessions: CampaignSessionItem[] = [];
    if (lairId) {
      // La confidentialité du lieu vaut aussi pour son agenda : `lairId` est
      // fourni par l'appelant, et rien ici ne vérifiait qu'il avait le droit de
      // lire ce lieu — l'agenda d'un lieu privé sortait donc à qui en
      // devinait l'identifiant. Même porte que `GET /lairs/{lairId}`, et même
      // réponse : 404, jamais 403.
      const lair = await findVisibleLair(lairId, session?.user?.id ?? null);
      if (!lair) {
        return NextResponse.json({ error: "Lieu introuvable" }, { status: 404 });
      }

      events = await getEventsByLairId(lairId, {
        year: yearNum,
        month: monthNum,
        userId: session?.user?.id,
        gameId
      });
    } else {
      // Si pas d'utilisateur connecté mais des paramètres de localisation, rechercher par localisation
      if (!session?.user && userLocation && maxDistanceNum) {
        // Obtenir les IDs des lairs à proximité
        const nearbyLairIds = await getLairIdsNearLocation(
          userLocation.longitude,
          userLocation.latitude,
          maxDistanceNum * 1000 // Convertir km en mètres
        );
        
        // Récupérer les événements pour ces lairs. Les bornes de dates et le
        // jeu demandé valent ici comme pour une session : un visiteur qui
        // cherche « les prochains événements autour de Lyon » n'a pas à
        // recevoir ceux du mois dernier, ni ceux d'un jeu qu'il n'a pas
        // demandé. `getEventsByLairIds` filtre déjà en base sur le mois et
        // l'année : le second tri en mémoire ne faisait que le répéter.
        events = withinBounds(
          await getEventsByLairIds(nearbyLairIds, {
            year: yearNum,
            month: monthNum,
            ...scanBounds,
            gameIds: gameId !== "followed" && gameId !== "all" ? [gameId] : undefined,
          }),
          afterDate,
          beforeDate,
        );
      } else if (!session?.user) {
        // Un visiteur sans position voit l'agenda des lieux publics — la même
        // lecture que l'accueil. « Jeux suivis » n'a pas de sens sans compte :
        // il vaut tous les jeux. Sans mois ni bornes, le mois en cours ; une
        // borne seule ouvre deux mois : jamais l'agenda entier.
        const now = DateTime.now().setZone("Europe/Paris");
        const inMonth = Boolean(monthNum && yearNum);
        const range = inMonth ? null : visitorWindow(afterDate, beforeDate);
        events = withinBounds(
          await readPublicEvents({
            ...(range
              ? { afterDate: widened(range.afterDate, -1), beforeDate: widened(range.beforeDate, 1) }
              : { year: inMonth ? yearNum : now.year, month: inMonth ? monthNum : now.month }),
            gameId: gameId !== "followed" && gameId !== "all" ? gameId : undefined,
          }),
          range?.afterDate ?? afterDate,
          range?.beforeDate ?? beforeDate,
        );
      } else {
        // Utilisateur connecté, utiliser la fonction normale
        events = withinBounds(
          await getEventsForUser(
            session.user.id,
            gameId,
            monthNum,
            yearNum,
            userLocation,
            maxDistanceNum,
            scanBounds
          ),
          afterDate,
          beforeDate,
        );
        // « Autour de moi » ne montre que des lieux ; les séances vont dans l'agenda personnel.
        campaignSessions = userLocation ? [] : await listCampaignSessionsFor(session.user.id, {
          ...sessionRange(monthNum, yearNum, afterDate, beforeDate),
          ...(gameId !== "followed" && gameId !== "all" ? { gameIds: [gameId] } : {}),
        });
      }
    }

    // Les marques (populaire, amis, choix du lieu) se lisent pour la personne
    // qui regarde ; `highlighted=1` ne garde que les événements qui en portent.
    const viewer = session?.user?.id ? await getUserById(session.user.id) : null;
    events = await withHighlights(events, viewer);
    if (searchParams.get("highlighted") === "1") {
      events = events.filter((event) => hasHighlight(event.highlights));
      campaignSessions = [];
    }

    return NextResponse.json({
      events: events.map((event) => eventForViewer(event, session?.user?.id)),
      campaignSessions,
    });
  } catch (error) {
    console.error("Error fetching events:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des événements" },
      { status: 500 }
    );
  }
}

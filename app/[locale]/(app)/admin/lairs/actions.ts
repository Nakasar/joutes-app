"use server";

import { requireAdmin } from "@/lib/middleware/admin.ts";
import { Lair, EventSource } from "@/lib/types/Lair.ts";
import { revalidatePath } from "next/cache";
import {
  lairSchema,
  lairIdSchema,
  eventSourceSchema,
} from "@/lib/schemas/lair.schema.ts";
import { z } from "zod";
import * as lairsDb from "@/lib/db/lairs.ts";
import {
  findHobbynextOwner,
  findRiftboundOrganizer,
  previewEventSource,
  type RefreshEventsResult,
} from "@/lib/services/refresh-events.ts";
import type { SourceEvent } from "@/lib/events/source-events.ts";
import { parseHobbynextEventRef } from "@/lib/events/hobbynext-source.ts";
import { parseRiftboundEventRef } from "@/lib/events/riftbound-source.ts";
import { getUserById } from "@/lib/db/users.ts";
import { notifyManagerSourceReady } from "@/lib/services/event-source-requests.ts";
import {
  createLairAs,
  refreshEventsAs,
  revalidateLair,
  updateCalendarModeAs,
  updateLairEventSourcesAs,
  updateLairGamesAs,
  updateLairIdentityAs,
  type LairWriteInput,
} from "@/lib/admin/lairs.ts";

/** Ce que le bouton « Tester » d'une source rend au formulaire. */
export type EventSourcePreview = {
  ok: boolean;
  error?: string;
  warnings: string[];
  events: Omit<SourceEvent, "addedBy" | "sourceUrl">[];
  /** Les villes vues par une source HTML : proposées à cocher, avec leurs comptes. */
  venues?: { available: string[]; counts: Record<string, number> };
};

export async function getLairs(): Promise<Lair[]> {
  try {
    await requireAdmin();
    return await lairsDb.getAllLairs();
  } catch (error) {
    throw new Error("Non autorisé");
  }
}

export async function updateLair(id: string, data: { 
  name: string; 
  banner?: string; 
  games: string[]; 
  eventsSourceUrls: EventSource[];
  eventsSourceInstructions?: string;
  location?: { type: "Point"; coordinates: [number, number] };
  address?: string;
  website?: string;
}) {
  try {
    await requireAdmin();
    
    // Valider l'ID
    const validatedId = lairIdSchema.parse(id);
    
    // Valider les données avec Zod
    const validatedData = lairSchema.parse(data);
    
    const updatedLair = await lairsDb.updateLair(validatedId, validatedData);

    if (!updatedLair) {
      return { success: false, error: "Lieu non trouvé" };
    }

    revalidatePath("/admin/lairs");
    revalidatePath("/lairs");
    revalidatePath(`/lairs/${validatedId}`);
    
    return { success: true, lair: updatedLair };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "Données invalides" 
      };
    }
    console.error("Erreur lors de la mise à jour du lieu:", error);
    return { success: false, error: "Erreur lors de la mise à jour du lieu" };
  }
}

export async function deleteLair(id: string) {
  try {
    await requireAdmin();
    
    // Valider l'ID
    const validatedId = lairIdSchema.parse(id);
    
    const deleted = await lairsDb.deleteLair(validatedId);
    
    if (!deleted) {
      return { success: false, error: "Lieu non trouvé" };
    }
    
    revalidatePath("/admin/lairs");
    revalidatePath("/lairs");
    
    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "ID invalide" 
      };
    }
    console.error("Erreur lors de la suppression du lieu:", error);
    return { success: false, error: "Erreur lors de la suppression du lieu" };
  }
}

/**
 * Lit une source telle qu'elle est saisie, sans rien écrire.
 *
 * La source vient du formulaire, pas de la base : c'est précisément pour
 * vérifier une correspondance **avant** de l'enregistrer — et avant que le
 * cron ne la découvre fausse — que ce bouton existe. Elle passe par le même
 * schéma que l'enregistrement, pour que ce qui marche au test marche ensuite.
 */
export async function previewLairEventSource(
  lairId: string,
  source: unknown,
): Promise<{ success: true; preview: EventSourcePreview } | { success: false; error: string }> {
  try {
    await requireAdmin();

    const validatedId = lairIdSchema.parse(lairId);
    const validatedSource = eventSourceSchema.parse(source);

    const lair = await lairsDb.getLairById(validatedId);
    if (!lair) {
      return { success: false, error: "Lieu non trouvé" };
    }

    const read = await previewEventSource(lair, validatedSource);

    return {
      success: true,
      preview: {
        ok: read.ok,
        ...(read.error ? { error: read.error } : {}),
        warnings: read.warnings,
        ...(read.venues ? { venues: read.venues } : {}),
        events: read.events.map((event) => ({
          name: event.name,
          startDateTime: event.startDateTime,
          endDateTime: event.endDateTime,
          gameName: event.gameName,
          ...(event.price !== undefined ? { price: event.price } : {}),
          status: event.status,
          ...(event.url !== undefined ? { url: event.url } : {}),
          ...(event.externalId !== undefined ? { externalId: event.externalId } : {}),
        })),
      },
    };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Source invalide" };
    }
    console.error("Erreur lors du test d'une source d'événements:", error);
    return { success: false, error: "Erreur lors du test de la source" };
  }
}

/**
 * Clôt la demande d'aide d'un gérant, une fois sa source configurée, et le
 * prévient par courriel quand l'envoi est configuré.
 */
export async function markEventSourceRequestDone(lairId: string) {
  try {
    await requireAdmin();

    const validatedId = lairIdSchema.parse(lairId);
    const lair = await lairsDb.getLairById(validatedId);
    if (!lair) return { success: false, error: "Lieu non trouvé" };

    const request = await lairsDb.getLairEventsSourceRequest(validatedId);
    if (!request || request.status !== "pending") {
      return { success: false, error: "Aucune demande en attente" };
    }

    await lairsDb.setLairEventsSourceRequest(validatedId, { ...request, status: "done" });

    const requester = await getUserById(request.requestedBy);
    if (requester?.email) {
      await notifyManagerSourceReady({
        to: requester.email,
        lairId: validatedId,
        lairName: lair.name,
        appUrl: process.env.NEXT_PUBLIC_BASE_URL?.trim() || process.env.BETTER_AUTH_URL?.trim() || "https://joutes.app",
      });
    }

    revalidateLair(validatedId);
    revalidatePath(`/lairs/${validatedId}/manage`);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "ID invalide" };
    }
    console.error("Erreur à la clôture d'une demande de connexion :", error);
    return { success: false, error: "Erreur à la clôture de la demande" };
  }
}

/**
 * L'identifiant Hobbynext d'un lieu, depuis le lien — ou le numéro — d'un de
 * ses événements : Hobbynext ne montre nulle part celui du lieu.
 */
export async function lookupHobbynextOwner(
  eventRef: string,
): Promise<{ success: true; ownerId: string; eventName?: string; city?: string } | { success: false; error: string }> {
  try {
    await requireAdmin();

    const eventId = parseHobbynextEventRef(String(eventRef ?? ""));
    if (!eventId) {
      return { success: false, error: "Collez le lien d'un événement Hobbynext, ou son numéro" };
    }

    const lookup = await findHobbynextOwner(eventId);
    if (lookup.ok) {
      const { ownerId, eventName, city } = lookup;
      return { success: true, ownerId, ...(eventName ? { eventName } : {}), ...(city ? { city } : {}) };
    }

    return { success: false, error: HOBBYNEXT_LOOKUP_ERRORS[lookup.reason] };
  } catch (error) {
    console.error("Erreur lors de la recherche d'un lieu Hobbynext:", error);
    return { success: false, error: "Hobbynext n'a pas pu être interrogé" };
  }
}

/**
 * Pourquoi un événement ne donne pas son lieu. Les événements importés d'une
 * autre plateforme (Star Wars: Unlimited…) n'ont pas d'organisateur
 * Hobbynext, et l'API ne les sert pas à l'unité : il faut un événement créé
 * sur Hobbynext même.
 */
const HOBBYNEXT_LOOKUP_ERRORS: Record<"NOT_FOUND" | "NO_ORGANIZER" | "FAILED", string> = {
  NOT_FOUND:
    "Hobbynext ne donne pas cet événement. Un événement importé d'une autre plateforme (Star Wars: Unlimited…) ne s'ouvre pas à l'unité : prenez un événement créé sur Hobbynext par le lieu.",
  NO_ORGANIZER:
    "Cet événement n'a pas d'organisateur Hobbynext : il a été importé d'une autre plateforme. Prenez un événement créé sur Hobbynext par le lieu.",
  FAILED: "Hobbynext n'a pas pu être interrogé",
};

/**
 * L'identifiant Riftbound d'un lieu, depuis le lien — ou le numéro — d'un de
 * ses événements : playriftbound.com ne montre nulle part celui du lieu.
 */
export async function lookupRiftboundOrganizer(
  eventRef: string,
): Promise<{ success: true; organizerId: string; eventName?: string; organizerName?: string } | { success: false; error: string }> {
  try {
    await requireAdmin();

    const eventId = parseRiftboundEventRef(String(eventRef ?? ""));
    if (!eventId) {
      return { success: false, error: "Collez le lien d'un événement Riftbound, ou son numéro" };
    }

    const lookup = await findRiftboundOrganizer(eventId);
    if (lookup.ok) {
      const { organizerId, eventName, organizerName } = lookup;
      return { success: true, organizerId, ...(eventName ? { eventName } : {}), ...(organizerName ? { organizerName } : {}) };
    }

    return {
      success: false,
      error: lookup.reason === "NOT_FOUND"
        ? "Riftbound ne donne pas cet événement"
        : lookup.message ?? "Riftbound n'a pas pu être interrogé",
    };
  } catch (error) {
    console.error("Erreur lors de la recherche d'un lieu Riftbound:", error);
    return { success: false, error: "Riftbound n'a pas pu être interrogé" };
  }
}

/** Vrai si la session est celle d'un administrateur. */
async function isAdminSession(): Promise<boolean> {
  try {
    await requireAdmin();
    return true;
  } catch {
    return false;
  }
}

const FORBIDDEN = { success: false, error: "Accès non autorisé" } as const;

export async function createLair(data: LairWriteInput) {
  return (await isAdminSession()) ? createLairAs(data) : FORBIDDEN;
}

/** Voir `updateLairIdentityAs` (`lib/admin/lairs.ts`). */
export async function updateLairIdentity(id: string, data: Parameters<typeof updateLairIdentityAs>[1]) {
  return (await isAdminSession()) ? updateLairIdentityAs(id, data) : FORBIDDEN;
}

/** Les jeux déclarés par un lieu. */
export async function updateLairGames(id: string, games: string[]) {
  return (await isAdminSession()) ? updateLairGamesAs(id, games) : FORBIDDEN;
}

/** Voir `updateLairEventSourcesAs` (`lib/admin/lairs.ts`). */
export async function updateLairEventSources(id: string, eventsSourceUrls: unknown) {
  return (await isAdminSession()) ? updateLairEventSourcesAs(id, eventsSourceUrls) : FORBIDDEN;
}

export async function refreshEvents(lairId: string): Promise<RefreshEventsResult> {
  return (await isAdminSession()) ? refreshEventsAs(lairId) : FORBIDDEN;
}

export async function updateCalendarMode(lairId: string, mode: 'CALENDAR' | 'AGENDA' | 'CONFERENCE') {
  return (await isAdminSession()) ? updateCalendarModeAs(lairId, mode) : FORBIDDEN;
}

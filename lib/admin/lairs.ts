import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { EventSource } from "@/lib/types/Lair.ts";
import {
  lairSchema,
  lairIdSchema,
  lairDetailsSchema,
  lairGamesSchema,
  lairEventSourcesSchema,
} from "@/lib/schemas/lair.schema.ts";
import * as lairsDb from "@/lib/db/lairs.ts";
import {
  refreshEvents as refreshEventsService,
  RefreshEventsResult,
} from "@/lib/services/refresh-events.ts";

/*
 * Écrire la fiche d'un lieu, sans la porte.
 *
 * Partagé par les actions de `/admin/lairs` et par les outils MCP
 * d'administration. Qui appelle ces fonctions a déjà vérifié que l'appelant
 * est administrateur.
 */

/** Ce que reçoit la création d'un lieu. */
export type LairWriteInput = {
  name: string;
  banner?: string;
  games: string[];
  eventsSourceUrls: EventSource[];
  eventsSourceInstructions?: string;
  location?: { type: "Point"; coordinates: [number, number] };
  address?: string;
  website?: string;
};

/** Les chemins que touche une écriture sur un lieu. */
export function revalidateLair(id: string) {
  revalidatePath("/admin/lairs");
  revalidatePath(`/admin/lairs/${id}`);
  revalidatePath("/lairs");
  revalidatePath(`/lairs/${id}`);
}
export async function createLairAs(data: LairWriteInput) {
  try {
    // Valider les données avec Zod
    const validatedData = lairSchema.parse(data);
    
    const newLair = await lairsDb.createLair({
      ...validatedData,
      owners: [],
    });

    revalidatePath("/admin/lairs");
    revalidatePath("/lairs");
    
    return { success: true, lair: newLair };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "Données invalides" 
      };
    }
    console.error("Erreur lors de la création du lieu:", error);
    return { success: false, error: "Erreur lors de la création du lieu" };
  }
}

/**
 * Identité d'un lieu : nom, bannière, adresse, point sur la carte, site.
 *
 * `lairDetailsSchema` plutôt que `lairSchema`, et c'est ce qui compte ici : le
 * second ramènerait ses valeurs par défaut dans la charge écrite — `isPrivate`
 * à `false`, un lieu privé redevenu public en enregistrant son nom, et
 * `eventsSourceUrls` à `[]`, ses sources effacées. Ce que l'onglet n'envoie pas
 * ne doit pas être réécrit.
 */
export async function updateLairIdentityAs(
  id: string,
  data: {
    name: string;
    banner?: string;
    location?: { type: "Point"; coordinates: [number, number] };
    address?: string;
    website?: string;
  }
) {
  try {
    const validatedId = lairIdSchema.parse(id);
    const validated = lairDetailsSchema.omit({ games: true }).parse(data);

    const updated = await lairsDb.updateLair(validatedId, validated);

    if (!updated) {
      return { success: false, error: "Lieu non trouvé" };
    }

    revalidateLair(validatedId);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de la mise à jour du lieu:", error);
    return { success: false, error: "Erreur lors de la mise à jour du lieu" };
  }
}

/** Les jeux déclarés par un lieu. */
export async function updateLairGamesAs(id: string, games: string[]) {
  try {
    const validatedId = lairIdSchema.parse(id);
    const validated = lairGamesSchema.parse({ games });

    const updated = await lairsDb.updateLair(validatedId, validated);

    if (!updated) {
      return { success: false, error: "Lieu non trouvé" };
    }

    revalidateLair(validatedId);
    // La fiche d'un jeu liste ses lieux : elle change avec cette déclaration.
    revalidatePath("/games");

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de la mise à jour des jeux du lieu:", error);
    return { success: false, error: "Erreur lors de la mise à jour des jeux du lieu" };
  }
}

/**
 * Sources d'événements d'un lieu.
 *
 * L'interdiction faite aux lieux privés est vérifiée ici plutôt que dans le
 * schéma : celui-ci ne reçoit pas `isPrivate`, et le lire depuis la charge du
 * client reviendrait à laisser celui-ci décider s'il a le droit d'écrire.
 */
export async function updateLairEventSourcesAs(id: string, eventsSourceUrls: unknown) {
  try {
    const validatedId = lairIdSchema.parse(id);
    const validated = lairEventSourcesSchema.parse({ eventsSourceUrls });

    const lair = await lairsDb.getLairById(validatedId);

    if (!lair) {
      return { success: false, error: "Lieu non trouvé" };
    }

    if (lair.isPrivate && validated.eventsSourceUrls.length > 0) {
      return {
        success: false,
        error: "Les lieux privés ne peuvent pas avoir d'URL de scraping d'événements",
      };
    }

    const updated = await lairsDb.updateLair(validatedId, validated);

    if (!updated) {
      return { success: false, error: "Lieu non trouvé" };
    }

    revalidateLair(validatedId);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de la mise à jour des sources d'événements:", error);
    return { success: false, error: "Erreur lors de la mise à jour des sources d'événements" };
  }
}

export async function refreshEventsAs(lairId: string): Promise<RefreshEventsResult> {
  try {
    // Valider l'ID
    const validatedId = lairIdSchema.parse(lairId);

    // Appeler le service de rafraîchissement des événements
    const result = await refreshEventsService(validatedId);

    // Les agendas du lieu changent avec ses événements.
    revalidateLair(validatedId);
    revalidatePath("/events");

    return result;
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "ID invalide" 
      };
    }
    console.error("Erreur lors du rafraîchissement des événements:", error);
    return { success: false, error: "Erreur lors du rafraîchissement des événements" };
  }
}

export async function updateCalendarModeAs(lairId: string, mode: 'CALENDAR' | 'AGENDA' | 'CONFERENCE') {
  try {
    // Valider l'ID
    const validatedId = lairIdSchema.parse(lairId);

    // Écriture ciblée : le reste de `options` — thème, sections, annonces,
    // horaires — n'a pas à disparaître parce qu'on change la vue du calendrier.
    const updated = await lairsDb.setLairCalendarMode(validatedId, mode);

    if (!updated) {
      return { success: false, error: "Lieu non trouvé" };
    }

    revalidateLair(validatedId);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "ID invalide" 
      };
    }
    console.error("Erreur lors de la mise à jour du mode du calendrier:", error);
    return { success: false, error: "Erreur lors de la mise à jour du mode du calendrier" };
  }
}

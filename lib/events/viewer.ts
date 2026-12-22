import type { Event } from "@/lib/types/Event";
import { canSeeAttendees } from "./attendees";
import { canManageEvent } from "./tournament-link";

/**
 * L'événement tel qu'une réponse d'API peut le porter.
 *
 * Les identifiants des inscrits suivent `participantsVisibility`, comme la
 * liste « Qui vient ? » de la page, et comme elle ne nomment que les inscrits
 * confirmés : le statut de chacun ne regarde que lui et l'organisation ; ceux des personnes intéressées ne sortent
 * que pour l'organisation. La personne qui regarde s'y retrouve toujours
 * elle-même : c'est ainsi que les clients savent qu'elle est inscrite ou
 * qu'elle a mis l'événement en favori. Les nombres, eux, restent justes.
 */
export function eventForViewer<T extends Event>(event: T, viewerId: string | null | undefined): T {
  const participants = event.participants ?? [];
  const favoritedBy = event.favoritedBy ?? [];
  const isManager = canManageEvent(event, viewerId) || Boolean(viewerId && event.lair?.owners?.includes(viewerId));
  const isParticipant = Boolean(viewerId && participants.includes(viewerId));
  const attendeesVisible = canSeeAttendees(event.participantsVisibility, { isManager, isParticipant });
  const isRegistered = (id: string) => (event.participantRegistrations?.[id] ?? "REGISTERED") === "REGISTERED";
  const own = (ids: string[]) => ids.filter((id) => id === viewerId);

  return {
    ...event,
    registeredParticipantsCount:
      event.registeredParticipantsCount ?? participants.filter(isRegistered).length,
    favoritesCount: event.favoritesCount ?? favoritedBy.length,
    favoritedBy: isManager ? event.favoritedBy : own(favoritedBy),
    ...(isManager
      ? {}
      : {
          participants: attendeesVisible ? participants.filter((id) => id === viewerId || isRegistered(id)) : own(participants),
          participantRegistrations: Object.fromEntries(
            Object.entries(event.participantRegistrations ?? {}).filter(([id]) => id === viewerId),
          ),
        }),
  };
}

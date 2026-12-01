import db from "@/lib/mongodb";
import type { Event } from "@/lib/types/Event";
import type { User } from "@/lib/types/User";
import { getEventById, updateParticipantRegistrationStatus } from "@/lib/db/events";
import { getUsersByIds } from "@/lib/db/users";
import { getLairById } from "@/lib/db/lairs";
import { getTournamentByEventId, setPlayerCheckInForUser } from "@/lib/db/tournaments";
import {
  clearCheckIn,
  countCheckedIn,
  findEventTicketByCode,
  getOrCreateEventTicket,
  listEventTickets,
  markCheckedIn,
  regenerateEventTicket,
  type EventTicketDocument,
} from "@/lib/db/event-tickets";
import { freeSeats, orderParticipants, reservedSeats } from "@/lib/events/waitlist";
import {
  canCheckInEvent,
  checkInCounts,
  formatTicketCode,
  hasTicket,
  ticketValidity,
  type CheckInMethod,
  type CheckInOutcome,
  type CheckInParticipant,
  type TicketValidity,
} from "@/lib/events/tickets";

/**
 * Billets et accueil d'un événement : ce que lisent et font les routes
 * `/api/events/{id}/ticket`, `/api/events/{id}/check-in`, la page `/b/{code}`
 * et l'onglet « Accueil » de l'organisation. Les règles sont dans
 * `lib/events/tickets.ts`, les écritures dans `lib/db/event-tickets.ts`.
 */

const GUEST_PARTICIPANTS_COLLECTION = "event-guest-participants";

type GuestDocument = { id: string; eventId: string; username: string; discriminator?: string; userId?: string; addedAt?: string };

export function userDisplayName(user: Pick<User, "displayName" | "discriminator" | "username">): string {
  return user.displayName
    ? `${user.displayName}${user.discriminator ? `#${user.discriminator}` : ""}`
    : user.username;
}

/** Les propriétaires du lieu de l'événement (ils peuvent pointer). */
async function lairOwnersOf(event: Event): Promise<string[]> {
  if (event.lair?.owners) return event.lair.owners;
  if (!event.lairId) return [];
  const lair = await getLairById(event.lairId).catch(() => null);
  return lair?.owners ?? [];
}

export async function viewerCanCheckIn(event: Event, viewerId: string | null | undefined): Promise<boolean> {
  if (!viewerId) return false;
  if (canCheckInEvent(event, viewerId)) return true;
  return canCheckInEvent(event, viewerId, await lairOwnersOf(event));
}

// ─── Le billet du joueur ──────────────────────────────────────────────────

export type MyTicket = {
  code: string;
  /** « 7QK4-MZ2X » */
  display: string;
  validity: Extract<TicketValidity, "valid" | "pending">;
  holder: { name: string; avatar?: string };
  checkedInAt?: string;
  event: { id: string; name: string; startDateTime: string; endDateTime: string; place?: string; price?: number };
};

function toMyTicket(event: Event, doc: EventTicketDocument, validity: MyTicket["validity"], user: User | null): MyTicket {
  return {
    code: doc.code!,
    display: formatTicketCode(doc.code!),
    validity,
    holder: { name: user ? userDisplayName(user) : "", avatar: user?.avatar || undefined },
    checkedInAt: doc.checkedInAt?.toISOString(),
    event: {
      id: event.id,
      name: event.name,
      startDateTime: event.startDateTime,
      endDateTime: event.endDateTime,
      place: event.lair?.name,
      price: event.price,
    },
  };
}

/** Le billet de la personne connectée, créé au premier affichage ; `null` sans inscription. */
export async function readMyTicket(event: Event, userId: string, options: { regenerate?: boolean } = {}): Promise<MyTicket | null> {
  const validity = ticketValidity(event, userId);
  if (!hasTicket(validity)) return null;
  const [doc, [user]] = await Promise.all([
    options.regenerate ? regenerateEventTicket(event.id, userId) : getOrCreateEventTicket(event.id, userId),
    getUsersByIds([userId]),
  ]);
  return toMyTicket(event, doc, validity as MyTicket["validity"], user ?? null);
}

// ─── L'accueil ────────────────────────────────────────────────────────────

export type CheckInBoard = {
  participants: CheckInParticipant[];
  present: number;
  total: number;
  tournamentId?: string;
};

/**
 * Tous les participants d'un événement avec leur pointage, dans l'ordre
 * d'inscription : les comptes, puis les invités ajoutés à la main.
 */
export async function readCheckInBoard(event: Event): Promise<CheckInBoard> {
  const userIds = orderParticipants(event.participants, event.participantRegisteredAt);
  const [users, guests, docs, tournament] = await Promise.all([
    getUsersByIds(userIds),
    db.collection<GuestDocument>(GUEST_PARTICIPANTS_COLLECTION).find({ eventId: event.id }).toArray(),
    listEventTickets(event.id),
    getTournamentByEventId(event.id),
  ]);
  const usersById = new Map(users.map((user) => [user.id, user]));
  const docsById = new Map(docs.map((doc) => [doc.participantId, doc]));

  const participants: CheckInParticipant[] = [];
  for (const id of userIds) {
    const user = usersById.get(id);
    if (!user) continue;
    participants.push(withCheckIn({
      id,
      name: userDisplayName(user),
      avatar: user.avatar || undefined,
      type: "user",
      registrationStatus: event.participantRegistrations?.[id] ?? "REGISTERED",
      registeredAt: event.participantRegisteredAt?.[id],
    }, docsById.get(id)));
  }
  const inList = new Set(userIds);
  for (const guest of guests) {
    // Un invité par e-mail qui a un compte est déjà dans la liste des comptes.
    if (guest.userId && inList.has(guest.userId)) continue;
    participants.push(withCheckIn({
      id: guest.id,
      name: guest.discriminator ? `${guest.username}#${guest.discriminator}` : guest.username,
      type: "guest",
      registrationStatus: "REGISTERED",
      registeredAt: guest.addedAt,
    }, docsById.get(guest.id)));
  }

  return { participants, ...checkInCounts(participants), tournamentId: tournament?.id };
}

/**
 * Valide une pré-inscription sur place sans dépasser la jauge. Les places
 * réservées par une offre de liste d'attente en cours comptent comme prises
 * (`freeSeats`). Le compte d'inscrits se déduit de la liste et ne se prête pas
 * à une écriture conditionnelle : on relit l'événement, on écrit, puis on
 * relit encore ; si deux validations simultanées ont pris la dernière place,
 * celle-ci revient en pré-inscription et l'accueil voit « complet ».
 */
async function approveWithinCapacity(eventId: string, participantId: string): Promise<boolean> {
  const before = await getEventById(eventId);
  if (!before || freeSeats(before, new Date()) <= 0) return false;
  await updateParticipantRegistrationStatus(eventId, participantId, "REGISTERED");
  const after = await getEventById(eventId);
  if (after?.maxParticipants) {
    const taken = (after.registeredParticipantsCount ?? 0) + reservedSeats(after, new Date());
    if (taken > after.maxParticipants) {
      await updateParticipantRegistrationStatus(eventId, participantId, "PRE_REGISTERED");
      return false;
    }
  }
  return true;
}

/**
 * Le compteur seul (onglet « Accueil ») : ni comptes, ni billets chargés, deux
 * requêtes légères. Même règle que `checkInCounts` : exclus et désinscrits ne
 * comptent pas.
 */
export async function readCheckInCounts(event: Event): Promise<{ present: number; total: number }> {
  const userIds = (event.participants ?? []).filter((id) => {
    const status = event.participantRegistrations?.[id] ?? "REGISTERED";
    return status !== "EXCLUDED" && status !== "NOT_REGISTERED";
  });
  const inList = new Set(event.participants ?? []);
  const guests = await db
    .collection<GuestDocument>(GUEST_PARTICIPANTS_COLLECTION)
    .find({ eventId: event.id }, { projection: { id: 1, userId: 1 } })
    .toArray();
  const guestIds = guests.filter((g) => !(g.userId && inList.has(g.userId))).map((g) => g.id);
  const ids = [...userIds, ...guestIds];
  return { present: await countCheckedIn(event.id, ids), total: ids.length };
}

function withCheckIn(participant: CheckInParticipant, doc: EventTicketDocument | undefined): CheckInParticipant {
  if (!doc?.checkedInAt) return participant;
  return {
    ...participant,
    checkedInAt: doc.checkedInAt.toISOString(),
    checkedInBy: doc.checkedInBy,
    checkedInMethod: doc.checkedInMethod,
  };
}

async function participantOf(event: Event, participantId: string): Promise<CheckInParticipant | null> {
  const board = await readCheckInBoard(event);
  return board.participants.find((p) => p.id === participantId) ?? null;
}

async function syncTournament(eventId: string, participantId: string, checkedIn: boolean) {
  const tournament = await getTournamentByEventId(eventId).catch(() => null);
  if (!tournament) return;
  await setPlayerCheckInForUser(tournament.id, participantId, checkedIn).catch((error) => {
    console.error("Pointage non recopié sur le tournoi :", error);
  });
}

/**
 * Scan d'un code à l'accueil de `event`. Un billet valide est pointé tout de
 * suite ; les autres cas disent pourquoi, sans rien changer.
 */
export async function checkInByCode(event: Event, code: string, staffId: string): Promise<CheckInOutcome> {
  const doc = await findEventTicketByCode(code);
  if (!doc) return { kind: "unknown" };
  if (doc.eventId !== event.id) {
    const other = await getEventById(doc.eventId);
    if (!other) return { kind: "unknown" };
    return { kind: "other-event", event: { id: other.id, name: other.name, startDateTime: other.startDateTime } };
  }
  return checkInParticipant(event, doc.participantId, staffId, "scan");
}

/**
 * Pointe un participant (scan ou bouton « Pointer »). `approve` valide d'abord
 * une pré-inscription (« Valider et pointer ») si la jauge le permet.
 */
export async function checkInParticipant(
  event: Event,
  participantId: string,
  staffId: string,
  method: CheckInMethod,
  options: { approve?: boolean } = {}
): Promise<CheckInOutcome> {
  let participant = await participantOf(event, participantId);
  if (!participant) return { kind: "unknown" };

  if (participant.type === "user") {
    const validity = ticketValidity(event, participantId);
    if (validity === "excluded" || validity === "not-registered") {
      return { kind: "invalid", reason: validity, participant };
    }
    if (validity === "pending") {
      if (!options.approve) return { kind: "pending", participant };
      if (!(await approveWithinCapacity(event.id, participantId))) return { kind: "full" };
      participant = { ...participant, registrationStatus: "REGISTERED" };
    }
  }

  if (participant.checkedInAt) return { kind: "already", participant };
  const marked = await markCheckedIn(event.id, participantId, staffId, method);
  const fresh = (await participantOf(event, participantId)) ?? participant;
  if (!marked) return { kind: "already", participant: fresh };
  if (participant.type === "user") await syncTournament(event.id, participantId, true);
  return { kind: "checked-in", participant: fresh };
}

export async function undoCheckIn(event: Event, participantId: string): Promise<boolean> {
  const cleared = await clearCheckIn(event.id, participantId);
  if (cleared) await syncTournament(event.id, participantId, false);
  return cleared;
}


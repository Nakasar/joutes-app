import { randomBytes } from "node:crypto";
import db from "@/lib/mongodb";
import { ticketCodeFromBytes, type CheckInMethod } from "@/lib/events/tickets";
import { queueAchievementCheck } from "@/lib/achievements/queue";

/**
 * Billets et pointage à l'accueil d'un événement (collection `event-tickets`).
 *
 * Un document par participant et par événement : le code du billet (compte du
 * site seulement) et, une fois arrivé, l'heure du pointage et qui l'a fait.
 * Un invité ajouté à la main n'a pas de billet, mais se pointe de même : son
 * document n'a pas de `code`.
 *
 * Le billet est créé à la première lecture par son titulaire, pas à
 * l'inscription : toutes les manières d'entrer dans la liste (inscription,
 * ajout par l'organisation, place libérée de la liste d'attente) en ont un
 * sans qu'aucune n'ait à y penser. La validité n'est jamais stockée ici : elle
 * se relit sur l'événement (`ticketValidity`).
 */

export const EVENT_TICKETS_COLLECTION = "event-tickets";

export type EventTicketDocument = {
  eventId: string;
  participantId: string;
  code?: string;
  issuedAt?: Date;
  checkedInAt?: Date;
  checkedInBy?: string;
  checkedInMethod?: CheckInMethod;
};

function tickets() {
  return db.collection<EventTicketDocument>(EVENT_TICKETS_COLLECTION);
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

function newCode(): string {
  return ticketCodeFromBytes(randomBytes(8));
}

/**
 * Le billet d'un compte pour un événement, créé s'il n'existe pas encore (ou
 * s'il n'avait qu'un pointage manuel, sans code). Un code déjà pris — une
 * chance sur mille milliards — est retiré au sort.
 */
export async function getOrCreateEventTicket(eventId: string, participantId: string): Promise<EventTicketDocument> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const doc = await tickets().findOneAndUpdate(
        { eventId, participantId },
        { $setOnInsert: { eventId, participantId } },
        { upsert: true, returnDocument: "after" }
      );
      if (doc?.code) return doc;
      const updated = await tickets().findOneAndUpdate(
        { eventId, participantId, code: { $exists: false } },
        { $set: { code: newCode(), issuedAt: new Date() } },
        { returnDocument: "after" }
      );
      // Une autre requête a posé le code entre-temps : on relit.
      return updated ?? (await tickets().findOne({ eventId, participantId }))!;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw new Error("Impossible de créer un billet unique");
}

/** Un nouveau code : l'ancien QR ne vaut plus rien. Le pointage est gardé. */
export async function regenerateEventTicket(eventId: string, participantId: string): Promise<EventTicketDocument> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const doc = await tickets().findOneAndUpdate(
        { eventId, participantId },
        { $set: { code: newCode(), issuedAt: new Date() }, $setOnInsert: { eventId, participantId } },
        { upsert: true, returnDocument: "after" }
      );
      if (doc) return doc;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw new Error("Impossible de créer un billet unique");
}

export async function findEventTicketByCode(code: string): Promise<EventTicketDocument | null> {
  return tickets().findOne({ code });
}

export async function listEventTickets(eventId: string): Promise<EventTicketDocument[]> {
  return tickets().find({ eventId }).toArray();
}

export async function countCheckedIn(eventId: string, participantIds: readonly string[]): Promise<number> {
  if (participantIds.length === 0) return 0;
  return tickets().countDocuments({
    eventId,
    participantId: { $in: [...participantIds] },
    checkedInAt: { $exists: true },
  });
}

/**
 * Pointe un participant présent. Ne touche pas à un pointage existant : rend
 * `false` si le participant l'était déjà (deuxième scan du même billet).
 */
export async function markCheckedIn(
  eventId: string,
  participantId: string,
  by: string,
  method: CheckInMethod,
  at = new Date()
): Promise<boolean> {
  try {
    const result = await tickets().updateOne(
      { eventId, participantId, checkedInAt: { $exists: false } },
      { $set: { checkedInAt: at, checkedInBy: by, checkedInMethod: method }, $setOnInsert: { eventId, participantId } },
      { upsert: true }
    );
    const checked = result.modifiedCount > 0 || result.upsertedCount > 0;
    // Pointé à l'accueil : l'évènement compte pour « Habitué » dès qu'il a commencé.
    if (checked) queueAchievementCheck(participantId, "events");
    return checked;
  } catch (error) {
    // L'upsert a buté sur le document existant, déjà pointé.
    if (isDuplicateKey(error)) return false;
    throw error;
  }
}

/** Annule un pointage. Rend `false` s'il n'y en avait pas. */
export async function clearCheckIn(eventId: string, participantId: string): Promise<boolean> {
  const result = await tickets().updateOne(
    { eventId, participantId, checkedInAt: { $exists: true } },
    { $unset: { checkedInAt: "", checkedInBy: "", checkedInMethod: "" } }
  );
  return result.modifiedCount > 0;
}

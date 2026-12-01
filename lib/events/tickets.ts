import type { Event } from "@/lib/types/Event";
import { canManageEvent } from "@/lib/events/tournament-link";

/**
 * Billets des inscriptions : règles pures, sans base.
 *
 * Un billet est un code de huit caractères tiré au hasard (alphabet de
 * Crockford : ni I, ni L, ni O, ni U, pour qu'il se dicte et se tape sans
 * erreur), rangé sur l'inscription (`event-tickets`). Le QR porte l'adresse
 * `/b/<code>` : n'importe quel appareil photo l'ouvre, et rien de personnel
 * n'y figure. Le code ne vaut que tant que l'inscription vaut — il est relu
 * contre l'événement à chaque scan, jamais cru sur parole.
 */

export const TICKET_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const TICKET_CODE_LENGTH = 8;

/** Huit caractères tirés d'octets aléatoires (32 symboles : 5 bits chacun, sans biais). */
export function ticketCodeFromBytes(bytes: Uint8Array): string {
  if (bytes.length < TICKET_CODE_LENGTH) throw new Error("Pas assez d'octets pour un code de billet");
  let code = "";
  for (let i = 0; i < TICKET_CODE_LENGTH; i++) {
    code += TICKET_ALPHABET[bytes[i] & 31];
  }
  return code;
}

/** « 7QK4MZ2X » → « 7QK4-MZ2X », pour l'affichage. */
export function formatTicketCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * Ce qu'a lu une caméra ou tapé une personne → le code, ou `null`.
 *
 * Accepte l'adresse complète du QR (`https://…/b/7QK4MZ2X`), le code avec ou
 * sans tiret, en minuscules, et corrige les confusions courantes de saisie
 * (O → 0, I et L → 1), comme le prévoit l'alphabet de Crockford.
 */
export function normalizeTicketCode(input: string): string | null {
  let raw = input.trim();
  const fromUrl = raw.match(/\/b\/([A-Za-z0-9-]+)\/?(?:[?#].*)?$/);
  if (fromUrl) raw = fromUrl[1];
  const code = raw
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (code.length !== TICKET_CODE_LENGTH) return null;
  for (const char of code) {
    if (!TICKET_ALPHABET.includes(char)) return null;
  }
  return code;
}

/** L'adresse que porte le QR. */
export function ticketPath(code: string): string {
  return `/b/${code}`;
}

/**
 * Ce que vaut le billet d'un compte pour un événement :
 * - `valid` : inscrit (règle de la page : sans statut = inscrit) ;
 * - `pending` : pré-inscrit, l'organisation n'a pas encore validé ;
 * - `excluded` : exclu par l'organisation ;
 * - `not-registered` : désinscrit, en liste d'attente, ou jamais inscrit.
 */
export type TicketValidity = "valid" | "pending" | "excluded" | "not-registered";

export function ticketValidity(
  event: Pick<Event, "participants" | "participantRegistrations">,
  userId: string
): TicketValidity {
  if (!event.participants?.includes(userId)) return "not-registered";
  const status = event.participantRegistrations?.[userId] ?? "REGISTERED";
  if (status === "PRE_REGISTERED") return "pending";
  if (status === "EXCLUDED") return "excluded";
  if (status === "NOT_REGISTERED") return "not-registered";
  return "valid";
}

/** Un billet ne s'affiche qu'aux inscrits et aux pré-inscrits. */
export function hasTicket(validity: TicketValidity): boolean {
  return validity === "valid" || validity === "pending";
}

/**
 * Qui peut pointer à l'accueil : l'organisation (créateur et organisateurs du
 * staff), les juges du staff, et les propriétaires du lieu.
 */
export function canCheckInEvent(
  event: Pick<Event, "creatorId" | "staff">,
  userId: string | null | undefined,
  lairOwners: readonly string[] = []
): boolean {
  if (!userId) return false;
  if (canManageEvent(event, userId)) return true;
  if (event.staff?.some((s) => s.userId === userId && s.role === "judge")) return true;
  return lairOwners.includes(userId);
}

/**
 * Le résultat d'un scan ou d'un pointage, tel que l'accueil l'affiche.
 * `checked-in` vient d'être pointé ; `already` l'était déjà (rien ne change) ;
 * `pending` attend une validation, que l'accueil peut faire sur place ;
 * `other-event` est un vrai billet, pour un autre événement ; `invalid` un
 * billet de cet événement qui ne vaut plus (désinscrit, exclu…) ; `unknown`
 * n'est pas un billet (ou un ancien code régénéré) ; `full` : la jauge empêche
 * de valider une pré-inscription sur place.
 */
export type CheckInOutcome =
  | { kind: "checked-in"; participant: CheckInParticipant }
  | { kind: "already"; participant: CheckInParticipant }
  | { kind: "pending"; participant: CheckInParticipant }
  | { kind: "other-event"; event: { id: string; name: string; startDateTime: string } }
  | { kind: "invalid"; reason: "not-registered" | "excluded"; participant: CheckInParticipant }
  | { kind: "full" }
  | { kind: "unknown" };

export type CheckInParticipant = {
  id: string;
  name: string;
  avatar?: string;
  /** Compte du site, ou invité ajouté à la main (sans billet). */
  type: "user" | "guest";
  registrationStatus: "REGISTERED" | "PRE_REGISTERED" | "EXCLUDED" | "NOT_REGISTERED";
  registeredAt?: string;
  checkedInAt?: string;
  checkedInBy?: string;
  checkedInMethod?: CheckInMethod;
};

export type CheckInMethod = "scan" | "manual";

/** Présents et inscrits pris en compte par le compteur de l'accueil (les exclus ne comptent pas). */
export function checkInCounts(participants: readonly Pick<CheckInParticipant, "registrationStatus" | "checkedInAt">[]): {
  present: number;
  total: number;
} {
  const counted = participants.filter((p) => p.registrationStatus !== "EXCLUDED" && p.registrationStatus !== "NOT_REGISTERED");
  return { present: counted.filter((p) => p.checkedInAt).length, total: counted.length };
}

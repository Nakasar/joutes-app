/**
 * Règles des prêts, sans accès à la base : ce qui se décide sur un exemplaire
 * ou sur des dates, testé à part (`rules.test.ts`).
 */

import { DateTime } from "luxon";
import { BOOK_CONDITIONS, BOOK_FORMATS, type BookConditionKey, type BookFormatKey } from "@/lib/constants/book-copies";
import type { LoanItemType } from "@/lib/types/Loan";

/** Fuseau des rappels : celui de la communauté, une date de retour se lit en France. */
export const LOAN_TIME_ZONE = "Europe/Paris";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Ce qu'il faut savoir d'un exemplaire pour décider de le prêter et le décrire. */
export type LoanableEntry = {
  borrowedBy?: string;
  /** Carte */
  setCode?: string;
  collectorNumber?: string;
  foil?: boolean;
  printingName?: string;
  /** Produit */
  format?: BookFormatKey;
  condition?: BookConditionKey;
};

/**
 * Pourquoi cet exemplaire ne peut pas être prêté, ou `null`.
 *
 * Un PDF ne se prête pas : rien ne part, rien ne revient. Un exemplaire déjà
 * prêté non plus — il faut d'abord qu'il soit rendu.
 */
export function lendRefusal(itemType: LoanItemType, entry: LoanableEntry): string | null {
  if (entry.borrowedBy) return "Cet exemplaire est déjà prêté.";
  if (itemType === "product" && entry.format === "pdf") return "Un exemplaire PDF ne se prête pas.";
  return null;
}

/** « Papier · Très bon », « OGN-202 · Foil » : ce qui distingue l'exemplaire dans une liste de prêts. */
export function entryDetail(itemType: LoanItemType, entry: LoanableEntry): string | undefined {
  const parts: string[] = [];
  if (itemType === "card") {
    if (entry.setCode) parts.push(entry.collectorNumber ? `${entry.setCode}-${entry.collectorNumber}` : entry.setCode);
    if (entry.printingName) parts.push(entry.printingName);
    if (entry.foil) parts.push("Foil");
  } else {
    if (entry.format) parts.push(BOOK_FORMATS[entry.format]);
    if (entry.condition) parts.push(BOOK_CONDITIONS[entry.condition]);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** Aujourd'hui, `YYYY-MM-DD`, dans le fuseau des prêts. */
export function loanToday(now: Date = new Date()): string {
  return DateTime.fromJSDate(now).setZone(LOAN_TIME_ZONE).toISODate()!;
}

/** Le jour dont les retours prévus déclenchent un rappel aujourd'hui : demain. */
export function reminderDueDate(now: Date = new Date()): string {
  return DateTime.fromJSDate(now).setZone(LOAN_TIME_ZONE).plus({ days: 1 }).toISODate()!;
}

/**
 * Une date de retour prévue valide, ou une raison de la refuser. Elle ne peut
 * pas précéder le jour du prêt.
 */
export function dueDateRefusal(lentAt: string, dueAt: string | undefined): string | null {
  if (dueAt === undefined) return null;
  if (!DATE.test(dueAt) || !DateTime.fromISO(dueAt).isValid) return "Date de retour invalide.";
  if (dueAt < lentAt) return "Le retour prévu ne peut pas précéder le prêt.";
  return null;
}

/** Jours de retard d'un prêt en cours (0 s'il n'est pas en retard ou sans date). */
export function overdueDays(dueAt: string | undefined, today: string): number {
  if (!dueAt || dueAt >= today) return 0;
  return Math.round(DateTime.fromISO(today).diff(DateTime.fromISO(dueAt), "days").days);
}

/**
 * Deux relances au plus par jour seraient du harcèlement : une relance attend
 * vingt-quatre heures après la précédente.
 */
export function canRemind(lastRemindedAt: Date | undefined, now: Date = new Date()): boolean {
  return !lastRemindedAt || now.getTime() - lastRemindedAt.getTime() >= 24 * 60 * 60 * 1000;
}

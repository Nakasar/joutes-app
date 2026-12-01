import { RPG_ATTRIBUTES } from "@/lib/constants/rpg-products";

/** Une fourchette annoncée : `max` absent ou égal à `min` = une valeur fixe. */
export type AnnouncedRange = { min: number; max?: number };

/**
 * Ce que l'éditeur dit d'un scénario ou d'un livre (issue #457), relu des
 * attributs du produit. Rien n'est deviné : un champ absent n'est pas rendu.
 */
export type EditorInfo = {
  summary?: string;
  gmSummary?: string;
  sessions?: AnnouncedRange;
  hours?: AnnouncedRange;
  players?: AnnouncedRange;
  level?: string;
  era?: string;
  themes: string[];
  authors: string[];
  scenarios: string[];
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function list(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
  }
  const single = text(value);
  return single ? [single] : [];
}

/**
 * Une fourchette relue de deux attributs. Une seule borne suffit ; des bornes
 * inversées sont remises dans l'ordre plutôt que refusées : la saisie est
 * manuelle, et « 3 à 2 séances » dit quand même quelque chose.
 */
export function readRange(attributes: Record<string, unknown>, minKey: string, maxKey: string): AnnouncedRange | undefined {
  const a = positive(attributes[minKey]);
  const b = positive(attributes[maxKey]);
  if (a === undefined && b === undefined) return undefined;
  const low = Math.min(a ?? b!, b ?? a!);
  const high = Math.max(a ?? b!, b ?? a!);
  return high > low ? { min: low, max: high } : { min: low };
}

export function readEditorInfo(attributes: Record<string, unknown> | undefined): EditorInfo {
  const attrs = attributes ?? {};
  return {
    summary: text(attrs[RPG_ATTRIBUTES.summary]),
    gmSummary: text(attrs[RPG_ATTRIBUTES.gmSummary]),
    sessions: readRange(attrs, RPG_ATTRIBUTES.sessionsMin, RPG_ATTRIBUTES.sessionsMax),
    hours: readRange(attrs, RPG_ATTRIBUTES.hoursMin, RPG_ATTRIBUTES.hoursMax),
    players: readRange(attrs, RPG_ATTRIBUTES.playersMin, RPG_ATTRIBUTES.playersMax),
    level: text(attrs[RPG_ATTRIBUTES.level]),
    era: text(attrs[RPG_ATTRIBUTES.era]),
    themes: list(attrs[RPG_ATTRIBUTES.themes]),
    authors: list(attrs[RPG_ATTRIBUTES.authors]),
    scenarios: list(attrs[RPG_ATTRIBUTES.scenarios]),
  };
}

/** Vrai si la fiche a quelque chose à montrer dans son bloc « À propos ». */
export function hasEditorInfo(info: EditorInfo): boolean {
  return Boolean(
    info.summary ||
      info.gmSummary ||
      info.sessions ||
      info.hours ||
      info.players ||
      info.level ||
      info.era ||
      info.themes.length > 0
  );
}

/** « 2–3 », « 4 », avec la virgule décimale française si besoin (« 2,5 »). */
export function formatRange(range: AnnouncedRange, locale = "fr"): string {
  const format = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
  return range.max !== undefined && range.max !== range.min
    ? `${format(range.min)}–${format(range.max)}`
    : format(range.min);
}

/** La borne haute d'une fourchette : ce qu'il faut prévoir au pire. */
export function rangeMax(range: AnnouncedRange): number {
  return range.max ?? range.min;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Ce qu'un visiteur sans compte peut lire d'un coup. */
export const VISITOR_WINDOW_DAYS = 62;

/**
 * La fenêtre d'un visiteur qui donne des bornes : une borne seule est complétée,
 * et un écart trop grand est ramené à deux mois à partir de la première.
 */
export function visitorWindow(afterDate?: string, beforeDate?: string): { afterDate: string; beforeDate: string } | null {
  const span = VISITOR_WINDOW_DAYS * DAY_MS;
  if (afterDate) {
    const start = Date.parse(afterDate);
    const end = Math.min(beforeDate ? Date.parse(beforeDate) : Infinity, start + span);
    return { afterDate: new Date(start).toISOString(), beforeDate: new Date(end).toISOString() };
  }
  if (!beforeDate) return null;
  const end = Date.parse(beforeDate);
  return { afterDate: new Date(end - span).toISOString(), beforeDate: new Date(end).toISOString() };
}

/**
 * Une durée de jeu lisible : « 12 h », « 3 h 40 », « 45 min ». Arrondie à la
 * dizaine de minutes au-delà d'une heure : une moyenne au quart d'heure près
 * n'apprend rien de plus.
 */
export function formatPlayDuration(minutes: number, _locale = "fr"): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const rounded = Math.round(minutes / 10) * 10;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, "0")}`;
}

/** Heures et minutes saisies -> minutes ; `undefined` si rien n'est saisi. */
export function toMinutes(hours: string, minutes: string): number | undefined {
  const h = Number(hours.replace(",", ".")) || 0;
  const m = Number(minutes) || 0;
  const total = Math.round(h * 60 + m);
  return total > 0 ? total : undefined;
}

/** Minutes -> heures et minutes, pour remplir le formulaire d'une partie. */
export function fromMinutes(total: number | undefined): { hours: string; minutes: string } {
  if (!total) return { hours: "", minutes: "" };
  return { hours: String(Math.floor(total / 60)), minutes: total % 60 ? String(total % 60) : "" };
}

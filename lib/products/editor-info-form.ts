import { RPG_ATTRIBUTES } from "@/lib/constants/rpg-products";

type AttributeValue = string | number | boolean | string[];

/** La saisie des infos de l'éditeur (#457) : une chaîne par attribut, telle que tapée. */
export type EditorInfoDraft = Record<string, string>;

const LIST_KEYS = new Set<string>([RPG_ATTRIBUTES.themes, RPG_ATTRIBUTES.authors]);

/** Les fourchettes annoncées, borne basse et borne haute. */
export const RANGE_KEYS: readonly (readonly [string, string])[] = [
  [RPG_ATTRIBUTES.sessionsMin, RPG_ATTRIBUTES.sessionsMax],
  [RPG_ATTRIBUTES.hoursMin, RPG_ATTRIBUTES.hoursMax],
  [RPG_ATTRIBUTES.playersMin, RPG_ATTRIBUTES.playersMax],
];
const NUMBER_KEYS = new Set<string>(RANGE_KEYS.flat());

/** Les attributs stockés -> la saisie. Les scénarios se tapent un par ligne. */
export function editorInfoDraft(attributes: Record<string, AttributeValue>, keys: readonly string[]): EditorInfoDraft {
  const draft: EditorInfoDraft = {};
  for (const key of keys) {
    const value = attributes[key];
    if (value === undefined || typeof value === "boolean") continue;
    draft[key] = Array.isArray(value) ? value.join(key === RPG_ATTRIBUTES.scenarios ? "\n" : ", ") : String(value);
  }
  // Une valeur fixe est stockée sur ses deux bornes : la saisie n'en montre qu'une.
  for (const [minKey, maxKey] of RANGE_KEYS) {
    if (draft[minKey] !== undefined && draft[minKey] === draft[maxKey]) delete draft[maxKey];
  }
  return draft;
}

/**
 * La saisie -> les attributs à enregistrer ; un champ vide n'est pas envoyé.
 *
 * Une fourchette saisie d'une seule borne est une valeur fixe : elle est
 * écrite sur les deux, sinon le filtre « au plus 3 séances », qui lit la borne
 * haute, laisserait de côté un scénario annoncé en 2 séances.
 */
export function editorInfoAttributes(draft: EditorInfoDraft): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {};
  for (const [key, raw] of Object.entries(draft)) {
    const value = raw.trim();
    if (!value) continue;
    if (NUMBER_KEYS.has(key)) {
      const parsed = Number(value.replace(",", "."));
      if (Number.isFinite(parsed) && parsed > 0) out[key] = parsed;
    } else if (key === RPG_ATTRIBUTES.scenarios) {
      const items = value.split("\n").map((item) => item.trim()).filter(Boolean);
      if (items.length > 0) out[key] = items;
    } else if (LIST_KEYS.has(key)) {
      const items = value.split(",").map((item) => item.trim()).filter(Boolean);
      if (items.length > 0) out[key] = items;
    } else {
      out[key] = value;
    }
  }
  for (const [minKey, maxKey] of RANGE_KEYS) {
    if (out[minKey] !== undefined && out[maxKey] === undefined) out[maxKey] = out[minKey];
    else if (out[maxKey] !== undefined && out[minKey] === undefined) out[minKey] = out[maxKey];
  }
  return out;
}

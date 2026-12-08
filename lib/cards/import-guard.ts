/**
 * Ce qu'un import de catalogue a le droit d'écrire sur une carte déjà en base.
 *
 * Un import recopie ce que publie la source officielle. Mais l'administration
 * peut ajouter une carte à la main (`source: "manual"`) ou retoucher une carte
 * importée (nom, image, type, variantes…) : ces saisies n'existent nulle part
 * chez la source, et un import qui réécrit tous les champs qu'il connaît les
 * efface sans bruit.
 *
 * La règle :
 *  - une carte nouvelle est écrite en entier ;
 *  - une carte ajoutée à la main garde tout ce qu'elle porte : l'import ne fait
 *    que remplir les champs qu'elle n'a pas ;
 *  - une carte retouchée garde les champs retouchés, listés dans
 *    `manualFields` ; les autres suivent la source ;
 *  - une carte retouchée avant que `manualFields` existe (seul
 *    `manuallyEditedAt` le dit) est traitée comme une carte ajoutée à la main :
 *    on ne sait plus quels champs ont été touchés, on les garde tous. Sa
 *    prochaine retouche pose le marqueur `*` (`ALL_FIELDS`) dans
 *    `manualFields`, pour que la protection survive à la liste qui commence ;
 *  - `source` n'est jamais réécrit : une carte manuelle reste manuelle.
 *
 * Module pur, sans base : les scripts d'import passent par
 * `scripts/games/card-import.ts`, qui relit la base et l'applique.
 */

/** Liste des champs retouchés à la main, écrite par l'administration. */
export const MANUAL_FIELDS_KEY = "manualFields";

/**
 * Marqueur de `manualFields` : tous les champs que porte la carte sont gardés.
 * Posé sur une carte retouchée avant le suivi champ par champ.
 */
export const ALL_FIELDS = "*";

/** Champs que l'import ne doit jamais écrire, quelle que soit la carte. */
const NEVER_IMPORTED = new Set(["_id", "source", "createdBy", "createdAt", "manuallyEditedAt", "manuallyEditedBy", MANUAL_FIELDS_KEY]);

/** Ce qu'il faut savoir d'une carte en base pour décider. */
export type StoredCardForImport = Record<string, unknown> & {
  source?: unknown;
  manuallyEditedAt?: unknown;
  manualFields?: unknown;
};

/** Champs retouchés à la main, d'après le document en base. */
export function manualFieldsOf(stored: StoredCardForImport): string[] {
  const fields = stored[MANUAL_FIELDS_KEY];
  return Array.isArray(fields) ? fields.filter((field): field is string => typeof field === "string") : [];
}

/**
 * La carte a-t-elle été touchée par l'administration au point que l'import
 * doive la ménager ?
 */
export function isHandled(stored: StoredCardForImport | undefined): boolean {
  if (!stored) return false;
  return stored.source === "manual" || stored.manuallyEditedAt != null || manualFieldsOf(stored).length > 0;
}

/**
 * Retouchée avant le suivi champ par champ : marquée, sans liste du tout. Une
 * liste vide, elle, dit qu'aucun champ n'est plus retouché (une contribution
 * annulée, par exemple).
 */
export function isUntrackedEdit(stored: StoredCardForImport | null | undefined): boolean {
  return stored?.manuallyEditedAt != null && !Array.isArray(stored[MANUAL_FIELDS_KEY]);
}

/**
 * Toute la carte est-elle à garder ? Une carte manuelle, une carte retouchée
 * avant le suivi, ou marquée `*`.
 */
export function keepsEveryField(stored: StoredCardForImport | null | undefined): boolean {
  if (!stored) return false;
  return stored.source === "manual" || isUntrackedEdit(stored) || manualFieldsOf(stored).includes(ALL_FIELDS);
}

/** Le champ est-il protégé de l'import sur cette carte ? */
export function isFieldKept(stored: StoredCardForImport | null | undefined, key: string): boolean {
  if (!stored) return false;
  return keepsEveryField(stored) ? stored[key] !== undefined : manualFieldsOf(stored).includes(key);
}

/**
 * Champs à ajouter à `manualFields` après une retouche : ceux qui changent,
 * plus le marqueur `*` sur une carte retouchée avant le suivi, qui garde ainsi
 * tout ce qu'elle protégeait.
 */
export function manualFieldsToAdd(stored: StoredCardForImport | null | undefined, edited: readonly string[]): string[] {
  if (edited.length === 0) return [];
  return isUntrackedEdit(stored) ? [ALL_FIELDS, ...edited] : [...edited];
}

/** Résultat pour une carte : ce qui est écrit, et ce qui a été gardé. */
export type ImportFields = {
  /** À passer en `$set`. */
  set: Record<string, unknown>;
  /** Champs que la source voulait écrire et qui ont été laissés tels quels. */
  kept: string[];
};

/**
 * Champs à écrire sur une carte, d'après ce que la source publie et ce que la
 * base porte déjà.
 *
 * `alwaysWritten` : champs que l'import fusionne lui-même avec la base avant
 * d'appeler cette fonction (les variantes de Cyberpunk, Sorcery, Flesh and
 * Blood, qui gardent déjà celles saisies à la main) — les garder ici priverait
 * la carte des nouvelles variantes de la source.
 */
export function importFieldsFor(
  imported: Record<string, unknown>,
  stored: StoredCardForImport | undefined,
  { alwaysWritten = [] }: { alwaysWritten?: readonly string[] } = {}
): ImportFields {
  const set: Record<string, unknown> = {};
  const kept: string[] = [];

  // Une propriété absente de la source (une carte sans énergie, sans
  // domaine…) n'est pas écrite en `null` sur le document existant.
  const entries = Object.entries(imported).filter(([key, value]) => value !== undefined && !NEVER_IMPORTED.has(key));

  if (!stored) {
    return { set: Object.fromEntries(entries), kept };
  }

  for (const [key, value] of entries) {
    const protectedField = !alwaysWritten.includes(key) && isFieldKept(stored, key);
    if (protectedField) {
      // Rien à signaler quand la source dit déjà la même chose.
      if (JSON.stringify(stored[key]) !== JSON.stringify(value)) kept.push(key);
      continue;
    }
    set[key] = value;
  }

  return { set, kept };
}

/**
 * Champs qu'une modification par le formulaire change vraiment : ceux dont la
 * valeur diffère de la base, et ceux qu'elle retire. Ce sont eux que l'import
 * devra ensuite laisser en place.
 */
export function changedFields(
  stored: Record<string, unknown> | null | undefined,
  written: Record<string, unknown>,
  removed: readonly string[] = []
): string[] {
  const changed = new Set<string>();
  for (const [key, value] of Object.entries(written)) {
    if (NEVER_IMPORTED.has(key) || key === "id" || key === "gameId") continue;
    if (JSON.stringify(stored?.[key]) === JSON.stringify(value)) continue;
    if (isEmptyValue(stored?.[key]) && isEmptyValue(value)) continue;
    changed.add(key);
  }
  for (const key of removed) {
    // Retirer un champ déjà vide (`foil: false` de l'import, case décochée du
    // formulaire) ne change rien.
    if (stored && !isEmptyValue(stored[key])) changed.add(key);
  }
  return [...changed].sort();
}

/** Forme vide d'un champ : absent, `null`, `false`, chaîne ou liste vide. */
function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === false || value === "" || (Array.isArray(value) && value.length === 0);
}

/**
 * Variantes d'une carte pour les jeux dont la source publie les siennes
 * (Cyberpunk, Sorcery, Flesh and Blood), que l'import réécrit.
 *
 * - Variantes non retouchées : celles de la source, telles quelles. Une
 *   variante que la source a retirée disparaît, comme avant.
 * - Variantes retouchées (`printings` dans `manualFields`, carte manuelle ou
 *   retouchée avant le suivi) : la liste de la base est gardée telle quelle,
 *   retouches comprises, et seules les variantes nouvelles de la source s'y
 *   ajoutent. Conséquence assumée : une variante de la source supprimée à la
 *   main revient au prochain import.
 *
 * Au-delà de `max`, ce sont les variantes de la base qui passent d'abord.
 */
export function mergePrintings<P extends { id?: string }>(
  imported: P[],
  stored: StoredCardForImport | undefined,
  max: number
): { printings: P[]; dropped: number } {
  const kept = isFieldKept(stored, "printings") && Array.isArray(stored?.printings) ? (stored.printings as P[]) : [];
  if (kept.length === 0) {
    return { printings: imported.slice(0, max), dropped: Math.max(0, imported.length - max) };
  }

  const keptIds = new Set(kept.map((printing) => printing.id));
  const all = [...kept, ...imported.filter((printing) => !keptIds.has(printing.id))];
  return { printings: all.slice(0, max), dropped: Math.max(0, all.length - max) };
}

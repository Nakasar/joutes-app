import { hasPrint, type BookConditionKey, type BookFormatKey } from "@/lib/constants/book-copies";
import type { PaintStateKey } from "@/lib/constants/paint-states";
import type { ProductProfile } from "@/lib/products/profile";

/** Les champs d'un exemplaire qui dépendent du monde du jeu. `null` efface. */
export type EntryWorldFields = {
  paintState?: PaintStateKey | null;
  format?: BookFormatKey | null;
  condition?: BookConditionKey | null;
};

/**
 * Pourquoi une modification d'exemplaire est refusée, ou `null` si elle est
 * permise. Un exemplaire porte les champs de son monde et jamais ceux de
 * l'autre : une figurine a un état de peinture, un livre un format et un état.
 * Un livre en PDF seul n'a pas d'état, que le PDF soit demandé dans la même
 * requête ou déjà enregistré.
 *
 * Effacer (`null`) est toujours permis : c'est ce qui répare un exemplaire
 * mal rangé.
 */
export function entryPatchError(
  profile: ProductProfile,
  storedFormat: BookFormatKey | undefined,
  input: EntryWorldFields
): string | null {
  if (profile === "books" && input.paintState != null) {
    return "A roleplaying book has no paint state.";
  }
  if (profile === "miniatures" && (input.format != null || input.condition != null)) {
    return "Format and condition only apply to roleplaying books.";
  }

  const format = input.format === undefined ? storedFormat : (input.format ?? undefined);
  if (input.condition != null && !hasPrint(format)) {
    return "A PDF-only copy has no condition.";
  }

  return null;
}

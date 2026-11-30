"use server";

import { requireAdmin } from "@/lib/middleware/admin.ts";
import { saveGlossaryAs, saveTranslationAs, type TranslationActionResult } from "@/lib/admin/translations.ts";

export type { TranslationActionResult };

/** L'identifiant de l'administrateur connecté, ou `null`. */
async function adminId(): Promise<string | null> {
  try {
    return (await requireAdmin()).user.id;
  } catch {
    return null;
  }
}

const FORBIDDEN = { success: false, error: "Accès non autorisé" } as const;

/** Voir `saveTranslationAs` (`lib/admin/translations.ts`). */
export async function saveTranslation(
  gameId: string,
  lang: string,
  cardId: string,
  input: { name?: string; text?: string; status: "draft" | "done" }
): Promise<TranslationActionResult> {
  const actorId = await adminId();
  return actorId ? saveTranslationAs(actorId, gameId, lang, cardId, input) : FORBIDDEN;
}

/** Voir `saveGlossaryAs` (`lib/admin/translations.ts`). */
export async function saveGlossary(
  gameId: string,
  lang: string,
  field: string,
  entries: { en: string; value: string; reminder?: string }[]
): Promise<TranslationActionResult> {
  const actorId = await adminId();
  return actorId ? saveGlossaryAs(actorId, gameId, lang, field, entries) : FORBIDDEN;
}

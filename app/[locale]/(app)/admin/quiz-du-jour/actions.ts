"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import type { DailyQuestionInput } from "@/lib/daily-quiz/schema";
import { deleteQuestion, getQuestion, nextFreeDay } from "@/lib/db/daily-quiz";
import { translateQuestion } from "@/lib/daily-quiz/ai";
import { decideContests, type ContestDecision } from "@/lib/daily-quiz/service";
import { convertRulingAs, retireDailyQuestionAs, retireSummary, saveDailyQuestionAs } from "@/lib/admin/daily-quiz";
import { addDays, dayOf } from "@/lib/daily-quiz/days";
import { getGameById } from "@/lib/db/games";
import type { DailyQuestion, DailyTranslation } from "@/lib/daily-quiz/types";
import type { Locale } from "@/i18n/config";

/*
 * Les actions de la banque du quiz du jour. Réservées aux admins : c'est
 * l'équipe qui relit ce que l'IA propose et qui tranche les contestations.
 */

type ActionResult<T = undefined> = { success: true; value: T } | { success: false; error: string };

async function adminId(): Promise<string> {
  const session = await requireAdmin();
  return session.user.id;
}

function refresh(id?: string) {
  revalidatePath("/admin/quiz-du-jour");
  if (id) revalidatePath(`/admin/quiz-du-jour/${id}`);
}

function failure(error: unknown, fallback: string): { success: false; error: string } {
  console.error(fallback, error);
  return { success: false, error: error instanceof Error && error.message ? `${fallback} : ${error.message}` : fallback };
}

export async function saveQuestionAction(id: string | null, raw: DailyQuestionInput): Promise<ActionResult<{ id: string }>> {
  try {
    const result = await saveDailyQuestionAs(id, raw, await adminId());
    if (!result.success) return result;
    refresh(result.value.id);
    return { success: true, value: { id: result.value.id } };
  } catch (error) {
    return failure(error, "Enregistrement impossible");
  }
}

/** Convertit un ruling en question à relire (voir `convertRulingAs`). */
export async function convertRulingAction(gameId: string, errataId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const result = await convertRulingAs(gameId, errataId, await adminId());
    if (!result.success) return result;
    refresh(result.value.id);
    return { success: true, value: { id: result.value.id } };
  } catch (error) {
    return failure(error, "La conversion par l'IA a échoué");
  }
}

/** « Traduire par IA » : rend la traduction, que l'éditeur pose dans l'onglet de la langue sans l'enregistrer. */
export async function translateAction(
  question: Pick<DailyQuestion, "gameId" | "title" | "situation" | "explanation" | "parts" | "originalLang">,
  lang: Locale
): Promise<ActionResult<Omit<DailyTranslation, "updatedAt">>> {
  try {
    await adminId();
    const { updatedAt: _ignored, ...translation } = await translateQuestion(question, lang);
    return { success: true, value: translation };
  } catch (error) {
    return failure(error, "La traduction par l'IA a échoué");
  }
}

/** Retire une question ; celle du jour est remplacée et ses réponses sont annulées. Rend la phrase à montrer. */
export async function retireQuestionAction(id: string): Promise<ActionResult<string>> {
  try {
    const result = await retireDailyQuestionAs(id, await adminId());
    if (!result.success) return result;
    refresh(id);
    return { success: true, value: retireSummary(result.value) };
  } catch (error) {
    return failure(error, "Retrait impossible");
  }
}

export async function deleteQuestionAction(id: string): Promise<ActionResult> {
  try {
    await adminId();
    if (!(await deleteQuestion(id))) return { success: false, error: "Une question déjà posée se retire, elle ne s'efface pas" };
    refresh();
    return { success: true, value: undefined };
  } catch (error) {
    return failure(error, "Suppression impossible");
  }
}

/** Le prochain jour sans question programmée pour ce jeu, à partir de demain. */
export async function nextFreeDayAction(gameId: string): Promise<ActionResult<string>> {
  try {
    await adminId();
    return { success: true, value: await nextFreeDay(gameId, addDays(dayOf(), 1), (day) => addDays(day, 1)) };
  } catch (error) {
    return failure(error, "Calcul impossible");
  }
}

export async function decideContestsAction(id: string, decision: ContestDecision, note: string): Promise<ActionResult<{ closed: number; regraded: number; summary?: string }>> {
  try {
    const by = await adminId();
    const question = await getQuestion(id);
    if (!question) return { success: false, error: "Question introuvable" };
    const game = await getGameById(question.gameId);
    const value = await decideContests(id, decision, { adminId: by, note: note.trim() || undefined, gameSlug: game?.slug ?? question.gameId });
    refresh(id);
    return {
      success: true,
      value: { closed: value.closed, regraded: value.regraded, ...(value.retired ? { summary: retireSummary(value.retired) } : {}) },
    };
  } catch (error) {
    return failure(error, "Décision impossible");
  }
}

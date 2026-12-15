"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import { dailyQuestionInputSchema, type DailyQuestionInput } from "@/lib/daily-quiz/schema";
import { createQuestion, deleteQuestion, getQuestion, nextFreeDay, setQuestionStatus, updateQuestion } from "@/lib/db/daily-quiz";
import { getRuling } from "@/lib/db/daily-quiz-rulings";
import { convertRuling, otherLocales, translateQuestion } from "@/lib/daily-quiz/ai";
import { decideContests, expandCardAnswers, type ContestDecision } from "@/lib/daily-quiz/service";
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
    const authorId = await adminId();
    const parsed = dailyQuestionInputSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { success: false, error: `${issue.path.join(" › ")} : ${issue.message}` };
    }
    const parts = await expandCardAnswers({ gameId: parsed.data.gameId, parts: parsed.data.parts as DailyQuestion["parts"] });
    const input = { ...parsed.data, parts } as DailyQuestionInput;
    const saved = id ? await updateQuestion(id, input) : await createQuestion(input, authorId);
    if (!saved) return { success: false, error: "Question introuvable" };
    refresh(saved.id);
    return { success: true, value: { id: saved.id } };
  } catch (error) {
    return failure(error, "Enregistrement impossible");
  }
}

/**
 * Convertit un ruling en question par l'IA, la traduit dans les autres langues
 * du site, et la range « à relire ». Rien n'est posé aux joueurs avant qu'un
 * admin la passe « prête ».
 */
export async function convertRulingAction(gameId: string, errataId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const authorId = await adminId();
    const ruling = await getRuling(errataId);
    if (!ruling) return { success: false, error: "Ruling introuvable" };
    const converted = await convertRuling(ruling, gameId);
    const base = { ...converted, originalLang: ruling.originalLang };
    const translations = await Promise.all(otherLocales(ruling.originalLang).map((lang) => translateQuestion(base, lang)));
    const question = await createQuestion(
      {
        gameId,
        status: "review",
        source: { kind: "ruling", errataId },
        title: converted.title,
        situation: converted.situation,
        parts: converted.parts,
        explanation: converted.explanation,
        ruleRefs: converted.ruleRefs,
        difficulty: converted.difficulty,
        expertOnly: false,
        originalLang: ruling.originalLang,
        translations,
      } as DailyQuestionInput,
      authorId
    );
    refresh(question.id);
    return { success: true, value: { id: question.id } };
  } catch (error) {
    return failure(error, "La conversion par l'IA a échoué");
  }
}

/** « Traduire par IA » : rend la traduction, que l'éditeur pose dans l'onglet de la langue sans l'enregistrer. */
export async function translateAction(
  question: Pick<DailyQuestion, "title" | "situation" | "explanation" | "parts" | "originalLang">,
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

export async function setStatusAction(id: string, status: DailyQuestion["status"]): Promise<ActionResult> {
  try {
    await adminId();
    if (!(await setQuestionStatus(id, status))) return { success: false, error: "Question introuvable" };
    refresh(id);
    return { success: true, value: undefined };
  } catch (error) {
    return failure(error, "Changement de statut impossible");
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

export async function decideContestsAction(id: string, decision: ContestDecision, note: string): Promise<ActionResult<{ closed: number; regraded: number }>> {
  try {
    const by = await adminId();
    const question = await getQuestion(id);
    if (!question) return { success: false, error: "Question introuvable" };
    const game = await getGameById(question.gameId);
    const value = await decideContests(id, decision, { adminId: by, note: note.trim() || undefined, gameSlug: game?.slug ?? question.gameId });
    refresh(id);
    return { success: true, value };
  } catch (error) {
    return failure(error, "Décision impossible");
  }
}

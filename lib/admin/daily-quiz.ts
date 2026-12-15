import "server-only";

import { dailyQuestionInputSchema, type DailyQuestionInput } from "@/lib/daily-quiz/schema";
import { createQuestion, updateQuestion } from "@/lib/db/daily-quiz";
import { getRuling } from "@/lib/db/daily-quiz-rulings";
import { convertRuling, otherLocales, translateQuestion } from "@/lib/daily-quiz/ai";
import { expandCardAnswers } from "@/lib/daily-quiz/service";
import type { DailyQuestion } from "@/lib/daily-quiz/types";

/*
 * La banque du quiz du jour, sans porte : l'écran `/admin/quiz-du-jour` (actions
 * serveur, après `requireAdmin`) et les outils MCP `admin_*` (accès `admin`)
 * passent tous deux par ici.
 */

export type AdminResult<T> = { success: true; value: T } | { success: false; error: string };

/**
 * Valide puis enregistre une question (création si `id` est nul). Les bonnes
 * réponses « carte » acceptent toutes les impressions du même nom.
 */
export async function saveDailyQuestionAs(
  id: string | null,
  raw: unknown,
  authorId: string
): Promise<AdminResult<DailyQuestion>> {
  const parsed = dailyQuestionInputSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { success: false, error: `${issue.path.join(" › ")} : ${issue.message}` };
  }
  const parts = await expandCardAnswers({ gameId: parsed.data.gameId, parts: parsed.data.parts as DailyQuestion["parts"] });
  const input = { ...parsed.data, parts } as DailyQuestionInput;
  const saved = id ? await updateQuestion(id, input) : await createQuestion(input, authorId);
  if (!saved) return { success: false, error: "Question introuvable" };
  return { success: true, value: saved };
}

/**
 * Convertit un ruling en question par l'IA, la traduit dans les autres langues
 * du site et la range « à relire ». Rien n'est posé aux joueurs avant qu'un
 * admin la passe « prête ».
 */
export async function convertRulingAs(gameId: string, errataId: string, authorId: string): Promise<AdminResult<DailyQuestion>> {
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
  return { success: true, value: question };
}

/** Une question sous la forme qu'attend `saveDailyQuestionAs`, pour la modifier en partie. */
export function questionToInput(question: DailyQuestion): DailyQuestionInput {
  return {
    gameId: question.gameId,
    status: question.status,
    title: question.title,
    situation: question.situation,
    parts: question.parts,
    explanation: question.explanation,
    ruleRefs: question.ruleRefs,
    difficulty: question.difficulty,
    expertOnly: question.expertOnly,
    originalLang: question.originalLang,
    translations: question.translations.map(({ lang, status, title, situation, explanation, parts }) => ({
      lang,
      status,
      title,
      situation,
      explanation,
      parts,
    })),
    scheduledFor: question.scheduledFor ?? "",
    source: question.source,
  } as DailyQuestionInput;
}

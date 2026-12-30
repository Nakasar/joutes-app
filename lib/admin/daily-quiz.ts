import "server-only";

import { dailyQuestionInputSchema, type DailyQuestionInput } from "@/lib/daily-quiz/schema";
import { clearFillAttempts, convertedErrataIds, createQuestion, getQuestion, updateQuestion } from "@/lib/db/daily-quiz";
import { getGameById } from "@/lib/db/games";
import { getRuling, rulingConcernsGame } from "@/lib/db/daily-quiz-rulings";
import { convertRuling, otherLocales, translateQuestion } from "@/lib/daily-quiz/ai";
import { expandCardAnswers, regradeAndNotify, retireQuestion, type RetireOutcome } from "@/lib/daily-quiz/service";
import type { DailyPart, DailyQuestion } from "@/lib/daily-quiz/types";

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
  let input = { ...parsed.data, parts } as DailyQuestionInput;
  const previous = id ? await getQuestion(id) : null;
  if (id && !previous) return { success: false, error: "Question introuvable" };
  if (previous?.usedOn) {
    // Déjà posée : des joueurs y ont répondu. Leurs réponses portent sur ces
    // sous-questions et ces propositions, et l'accès Expert ne se retire pas.
    const problem = structureChange(previous.parts, input.parts as DailyPart[]);
    if (problem) return { success: false, error: `Question déjà posée : ${problem}. Seuls les textes et les bonnes réponses se corrigent.` };
    input = { ...input, expertOnly: previous.expertOnly, gameId: previous.gameId };
  }
  const saved = id ? await updateQuestion(id, input) : await createQuestion(input, authorId);
  if (!saved) return { success: false, error: "Question introuvable" };
  if (saved.status === "ready" && !saved.usedOn) await clearFillAttempts(saved.gameId);
  if (previous?.usedOn && gradingKey(previous) !== gradingKey(saved)) {
    const game = await getGameById(saved.gameId);
    await regradeAndNotify(saved, game?.slug ?? saved.gameId);
  }
  return { success: true, value: saved };
}

/**
 * Retire une question. Celle du jour est remplacée aussitôt, et les réponses
 * déjà données sont annulées (voir `retireQuestion`).
 */
export async function retireDailyQuestionAs(id: string, adminId: string, note?: string): Promise<AdminResult<RetireOutcome>> {
  const question = await getQuestion(id);
  if (!question) return { success: false, error: "Question introuvable" };
  const game = await getGameById(question.gameId);
  return { success: true, value: await retireQuestion(question, { adminId, note, gameSlug: game?.slug ?? question.gameId }) };
}

/** Le résultat d'un retrait, en une phrase pour l'admin. */
export function retireSummary(outcome: RetireOutcome): string {
  if (!outcome.live) return "Question retirée";
  const cancelled = outcome.cancelled === 0 ? "aucune réponse à annuler" : `${outcome.cancelled} réponse${outcome.cancelled > 1 ? "s annulées" : " annulée"}`;
  const next = outcome.replacement ? `remplacée par « ${outcome.replacement.title} »` : "aucune question prête pour la remplacer aujourd'hui";
  return `Question du jour retirée : ${cancelled}, ${next}`;
}

/** Ce qui change d'une question déjà posée sans qu'on puisse le recorriger, ou null. */
export function structureChange(before: DailyPart[], after: DailyPart[]): string | null {
  if (before.length !== after.length) return "on ne peut plus ajouter ni retirer de sous-question";
  for (let index = 0; index < before.length; index += 1) {
    const old = before[index];
    const next = after[index];
    if (old.id !== next.id) return "on ne peut plus déplacer ses sous-questions";
    if (old.type !== next.type) return `la sous-question ${index + 1} ne peut plus changer de forme`;
    const oldOptions = (old.options ?? []).map((option) => option.id).sort().join(",");
    const nextOptions = (next.options ?? []).map((option) => option.id).sort().join(",");
    if (oldOptions !== nextOptions) return `les propositions de la sous-question ${index + 1} ne s'ajoutent et ne se retirent plus`;
  }
  return null;
}

/** Tout ce qui décide de la correction : bonnes réponses, et réponses texte de chaque langue. */
function gradingKey(question: DailyQuestion): string {
  return JSON.stringify({
    parts: question.parts.map((part) => [part.id, part.correctOptionIds, part.correctBoolean, part.correctNumber, part.correctText, part.correctCardIds]),
    texts: question.translations
      .map((translation) => [translation.lang, Object.entries(translation.parts).map(([id, entry]) => [id, entry.correctText ?? ""])])
      .sort(),
  });
}

/**
 * Convertit un ruling en question par l'IA, la traduit dans les autres langues
 * du site et la range « à relire ». Rien n'est posé aux joueurs avant qu'un
 * admin la passe « prête ».
 */
export async function convertRulingAs(gameId: string, errataId: string, authorId: string): Promise<AdminResult<DailyQuestion>> {
  const ruling = await getRuling(errataId);
  if (!ruling) return { success: false, error: "Ruling introuvable" };
  // Avant l'IA : un double clic ou un double appel ne doit ni payer deux fois ni créer de doublon.
  if ((await convertedErrataIds([errataId])).has(errataId)) return { success: false, error: "Ce ruling est déjà converti en question" };
  if (!(await rulingConcernsGame(ruling.cardIds, gameId))) return { success: false, error: "Ce ruling ne porte sur aucune carte de ce jeu" };
  const converted = await convertRuling(ruling, gameId);
  const base = { ...converted, gameId, originalLang: ruling.originalLang };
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

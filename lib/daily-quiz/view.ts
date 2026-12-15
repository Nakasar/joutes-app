import type { Locale } from "@/i18n/config";
import type { DailyAnswer, DailyPart, DailyQuestion, DailyTranslation } from "./types";

/**
 * Ce que le joueur reçoit d'une question : dans sa langue, et sans les bonnes
 * réponses tant qu'il n'a pas répondu.
 */

export type DailyPartView = {
  id: string;
  type: DailyPart["type"];
  prompt: string;
  options?: { id: string; text: string }[];
  /** "card" : la sélection proposée ; vide = tout le catalogue. */
  cardIds?: string[];
};

export type DailyCorrection = {
  correctOptionIds?: string[];
  correctBoolean?: boolean;
  correctNumber?: number;
  correctText?: string;
  correctCardIds?: string[];
};

export type DailyQuestionView = {
  id: string;
  gameId: string;
  title: string;
  situation: string;
  parts: DailyPartView[];
  difficulty: DailyQuestion["difficulty"];
  expertOnly: boolean;
  usedOn?: string;
  /** Langue du texte servi, et si c'est une traduction pas encore relue. */
  lang: Locale;
  machineTranslated: boolean;
  originalLang: Locale;
  /** Présent une fois la réponse donnée. */
  reveal?: {
    explanation: string;
    ruleRefs: string[];
    corrections: Record<string, DailyCorrection>;
    source: DailyQuestion["source"];
    stats: DailyQuestion["stats"];
    confirmations: number;
  };
  mine?: {
    answers: DailyAnswer["answers"];
    results: DailyAnswer["results"];
    found: boolean;
    counted: boolean;
    confirmed: boolean;
    contested: boolean;
  };
};

/** La traduction servie pour une langue, si elle existe (relue ou non). */
export function translationFor(question: Pick<DailyQuestion, "translations" | "originalLang">, lang: Locale): DailyTranslation | null {
  if (lang === question.originalLang) return null;
  return question.translations.find((translation) => translation.lang === lang) ?? null;
}

export function availableLangs(question: Pick<DailyQuestion, "translations" | "originalLang">): Locale[] {
  return [question.originalLang, ...question.translations.map((translation) => translation.lang)];
}

export function localizeQuestion(question: DailyQuestion, lang: Locale): DailyQuestion & { servedLang: Locale; machineTranslated: boolean } {
  const translation = translationFor(question, lang);
  if (!translation) return { ...question, servedLang: question.originalLang, machineTranslated: false };
  return {
    ...question,
    servedLang: lang,
    machineTranslated: translation.status === "ai",
    title: translation.title || question.title,
    situation: translation.situation || question.situation,
    explanation: translation.explanation || question.explanation,
    parts: question.parts.map((part) => {
      const entry = translation.parts[part.id];
      if (!entry) return part;
      return {
        ...part,
        prompt: entry.prompt || part.prompt,
        correctText: entry.correctText || part.correctText,
        options: part.options?.map((option) => ({ ...option, text: entry.options?.[option.id] || option.text })),
      };
    }),
  };
}

export function correctionOf(part: DailyPart): DailyCorrection {
  switch (part.type) {
    case "single":
    case "multiple":
      return { correctOptionIds: part.correctOptionIds ?? [] };
    case "boolean":
      return { correctBoolean: part.correctBoolean };
    case "number":
      return { correctNumber: part.correctNumber };
    case "text":
      return { correctText: (part.correctText ?? "").split("|")[0]?.trim() };
    case "card":
      return { correctCardIds: part.correctCardIds ?? [] };
  }
}

export function toQuestionView(
  question: DailyQuestion,
  lang: Locale,
  mine: { answer: DailyAnswer | null; confirmed: boolean; contested: boolean } | null,
  options: { revealWithoutAnswer?: boolean } = {}
): DailyQuestionView {
  const localized = localizeQuestion(question, lang);
  const answered = !!mine?.answer;
  const view: DailyQuestionView = {
    id: question.id,
    gameId: question.gameId,
    title: localized.title,
    situation: localized.situation,
    parts: localized.parts.map((part) => ({
      id: part.id,
      type: part.type,
      prompt: part.prompt,
      ...(part.options ? { options: part.options.map(({ id, text }) => ({ id, text })) } : {}),
      ...(part.type === "card" ? { cardIds: part.cardIds ?? [] } : {}),
    })),
    difficulty: question.difficulty,
    expertOnly: question.expertOnly,
    usedOn: question.usedOn,
    lang: localized.servedLang,
    machineTranslated: localized.machineTranslated,
    originalLang: question.originalLang,
  };
  if (answered || options.revealWithoutAnswer) {
    view.reveal = {
      explanation: localized.explanation,
      ruleRefs: question.ruleRefs,
      corrections: Object.fromEntries(localized.parts.map((part) => [part.id, correctionOf(part)])),
      source: question.source,
      stats: question.stats,
      confirmations: question.confirmations,
    };
  }
  if (mine?.answer) {
    view.mine = {
      answers: mine.answer.answers,
      results: mine.answer.results,
      found: mine.answer.found,
      counted: mine.answer.counted,
      confirmed: mine.confirmed,
      contested: mine.contested,
    };
  }
  return view;
}

/** Part de réussite, en pour cent entier ; `null` tant que personne n'a répondu. */
export function successRate(stats: DailyQuestion["stats"]): number | null {
  if (!stats.answered) return null;
  return Math.round((stats.found / stats.answered) * 100);
}

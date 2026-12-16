import type { DailyAnswers, DailyAnswerValue, DailyPart, DailyQuestion } from "./types";

/**
 * Correction d'une question du jour. Module pur : le serveur corrige, le
 * client ne reçoit les bonnes réponses qu'une fois la sienne envoyée.
 */

function toNumber(answer: DailyAnswerValue | undefined): number | null {
  if (typeof answer === "number") return Number.isFinite(answer) ? answer : null;
  if (typeof answer !== "string") return null;
  const trimmed = answer.trim().replace(",", ".");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Les réponses texte admises : plusieurs, séparées par « | ». */
export function acceptedTexts(correctText: string | undefined): string[] {
  return (correctText ?? "")
    .split("|")
    .map(normalizeText)
    .filter(Boolean);
}

function toBoolean(answer: DailyAnswerValue | undefined): boolean | null {
  if (typeof answer === "boolean") return answer;
  if (answer === "true" || answer === "yes") return true;
  if (answer === "false" || answer === "no") return false;
  return null;
}

/** Une sous-question est juste ou fausse ; sans réponse, elle est fausse. */
export function isPartCorrect(part: DailyPart, answer: DailyAnswerValue | undefined, extraTexts: string[] = []): boolean {
  switch (part.type) {
    case "single": {
      const correct = part.correctOptionIds?.[0];
      return !!correct && answer === correct;
    }
    case "multiple": {
      const correctIds = part.correctOptionIds ?? [];
      const given = Array.isArray(answer) ? [...new Set(answer)] : [];
      return correctIds.length > 0 && correctIds.length === given.length && correctIds.every((id) => given.includes(id));
    }
    case "boolean": {
      if (part.correctBoolean === undefined) return false;
      return toBoolean(answer) === part.correctBoolean;
    }
    case "number": {
      if (part.correctNumber === undefined) return false;
      const given = toNumber(answer);
      return given !== null && given === part.correctNumber;
    }
    case "text": {
      // Toutes les langues comptent : un joueur répond dans la langue qu'on lui sert.
      const accepted = [part.correctText, ...extraTexts].flatMap(acceptedTexts);
      return typeof answer === "string" && accepted.length > 0 && accepted.includes(normalizeText(answer));
    }
    case "card": {
      const accepted = part.correctCardIds ?? [];
      return typeof answer === "string" && accepted.includes(answer);
    }
  }
}

export type DailyGrade = { results: Record<string, boolean>; found: boolean };

/** Corrige toutes les sous-questions : la situation est trouvée si tout est juste. */
export function gradeDailyQuestion(
  question: Pick<DailyQuestion, "parts"> & { translations?: DailyQuestion["translations"] },
  answers: DailyAnswers
): DailyGrade {
  const results: Record<string, boolean> = {};
  for (const part of question.parts) {
    const extraTexts =
      part.type === "text"
        ? (question.translations ?? []).map((translation) => translation.parts[part.id]?.correctText).filter((text): text is string => !!text)
        : [];
    results[part.id] = isPartCorrect(part, answers[part.id], extraTexts);
  }
  const found = question.parts.length > 0 && Object.values(results).every(Boolean);
  return { results, found };
}

/** Garde les réponses aux seules sous-questions de la question, dans la forme attendue. */
export function cleanAnswers(question: Pick<DailyQuestion, "parts">, answers: Record<string, unknown>): DailyAnswers {
  const clean: DailyAnswers = {};
  for (const part of question.parts) {
    const value = answers[part.id];
    if (value === undefined || value === null) continue;
    if (part.type === "multiple") {
      if (Array.isArray(value)) clean[part.id] = value.filter((v): v is string => typeof v === "string").slice(0, 20);
    } else if (part.type === "boolean") {
      const b = toBoolean(value as DailyAnswerValue);
      if (b !== null) clean[part.id] = b;
    } else if (part.type === "number") {
      const n = toNumber(value as DailyAnswerValue);
      if (n !== null) clean[part.id] = n;
    } else if (typeof value === "string") {
      clean[part.id] = value.slice(0, 300);
    }
  }
  return clean;
}

/** La bonne réponse d'une sous-question, en clair (pour Discord, les notifications et la contestation). */
export function correctAnswerText(part: DailyPart, cardNames: Record<string, string> = {}, yesNo = { yes: "Oui", no: "Non" }): string {
  switch (part.type) {
    case "single":
    case "multiple":
      return (part.options ?? [])
        .filter((option) => part.correctOptionIds?.includes(option.id))
        .map((option) => option.text)
        .join(", ");
    case "boolean":
      return part.correctBoolean ? yesNo.yes : yesNo.no;
    case "number":
      return String(part.correctNumber ?? "");
    case "text":
      return (part.correctText ?? "").split("|")[0]?.trim() ?? "";
    case "card": {
      const names = [...new Set((part.correctCardIds ?? []).map((id) => cardNames[id]).filter(Boolean))];
      return names.join(", ");
    }
  }
}

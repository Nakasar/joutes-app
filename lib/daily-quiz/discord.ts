import type { DailyQuestion } from "./types";
import { JOUTES_EMBED_COLOR } from "@/lib/notifications/discord-message";
import { dailyQuizMessages, type DailyQuizMessages } from "./messages";

/**
 * Le quiz du jour sur Discord : le message privé envoyé aux abonnés, et ses
 * boutons. Une question simple (une seule sous-question, oui/non ou un choix
 * parmi 5 au plus) se répond directement dans Discord ; les autres renvoient
 * vers Joutes.
 *
 * Module pur : `app/discord/route.ts` traite le clic.
 */

export const DISCORD_ANSWER_PREFIX = "dq:";

const BUTTON_STYLE_PRIMARY = 1;
const BUTTON_STYLE_SECONDARY = 2;
const BUTTON_STYLE_LINK = 5;

function truncate(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** Les réponses possibles d'une question qu'on peut répondre d'un bouton, ou `null`. */
export function discordChoices(question: Pick<DailyQuestion, "parts">, labels = { yes: "Oui", no: "Non" }): { value: string; label: string }[] | null {
  if (question.parts.length !== 1) return null;
  const [part] = question.parts;
  if (part.type === "boolean") return [{ value: "true", label: labels.yes }, { value: "false", label: labels.no }];
  if (part.type === "single" && (part.options?.length ?? 0) > 0 && (part.options?.length ?? 0) <= 4) {
    return part.options!.map((option) => ({ value: option.id, label: truncate(option.text, 80) }));
  }
  return null;
}

export function answerCustomId(questionId: string, value: string): string {
  return `${DISCORD_ANSWER_PREFIX}${questionId}:${value}`;
}

export function parseAnswerCustomId(customId: string): { questionId: string; value: string } | null {
  if (!customId.startsWith(DISCORD_ANSWER_PREFIX)) return null;
  const [questionId, value] = customId.slice(DISCORD_ANSWER_PREFIX.length).split(":");
  if (!questionId || !/^[0-9a-f]{24}$/.test(questionId) || !value) return null;
  return { questionId, value };
}

/** Le message privé de la question du jour. */
export function dailyQuestionDm(
  question: Pick<DailyQuestion, "id" | "title" | "situation" | "parts">,
  { gameName, url, streak, messages = dailyQuizMessages("fr") }: { gameName: string; url: string; streak: number; messages?: DailyQuizMessages }
) {
  const choices = discordChoices(question, { yes: messages.yes, no: messages.no });
  const prompt = question.parts.map((part) => `**${part.prompt}**`).join("\n");
  const description = truncate(`${question.situation}\n\n${prompt}`, 3800);
  const buttons = [
    ...(choices ?? []).map((choice) => ({
      type: 2,
      style: choices && choices.length === 2 ? BUTTON_STYLE_PRIMARY : BUTTON_STYLE_SECONDARY,
      label: choice.label,
      custom_id: answerCustomId(question.id, choice.value),
    })),
    { type: 2, style: BUTTON_STYLE_LINK, label: choices ? messages.openOnJoutes : messages.answerOnJoutes, url },
  ];
  return {
    embeds: [
      {
        title: truncate(messages.dmTitle(gameName, question.title), 256),
        description,
        url,
        color: JOUTES_EMBED_COLOR,
        footer: {
          text: streak > 0 ? messages.dmStreak(streak) : messages.dmUnsubscribe,
        },
      },
    ],
    components: [{ type: 1, components: buttons }],
  };
}

/** La réponse au clic, visible du seul joueur. */
export function dailyAnswerReply({
  found,
  already,
  explanation,
  correct,
  url,
  streak,
  messages = dailyQuizMessages("fr"),
}: {
  messages?: DailyQuizMessages;
  found: boolean;
  already: boolean;
  explanation: string;
  correct: string;
  url: string;
  streak: number | null;
}) {
  const head = already ? messages.alreadyAnswered : found ? messages.rightAnswer : messages.wrongAnswer(correct);
  const streakLine = !already && streak ? `\n${messages.streakLine(streak)}` : "";
  return {
    content: truncate(`${head}${streakLine}\n\n${explanation}`, 1900),
    flags: 64,
    components: [
      {
        type: 1,
        components: [{ type: 2, style: BUTTON_STYLE_LINK, label: messages.seeExplanation, url }],
      },
    ],
  };
}

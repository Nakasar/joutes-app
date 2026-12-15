import "server-only";

import { createNotification } from "@/lib/db/notifications";
import { sendPushToUsers } from "@/lib/push/send";
import { isDiscordDmConfigured, sendDiscordDm } from "@/lib/discord/dm";
import { findUserIdByDiscordId } from "@/lib/db/discord-notifications";
import { joutesBaseUrl } from "@/lib/notifications/discord-message";
import { discordIdsOf, listDueSubscriptions, markSent } from "@/lib/db/content-subscriptions";
import { getAnswersFor, getDay, getQuestion, listStreaks } from "@/lib/db/daily-quiz";
import { getGameById } from "@/lib/db/games";
import { dayOf, hourOf, liveStreak } from "./days";
import { correctAnswerText } from "./grade";
import { localizeQuestion } from "./view";
import { dailyAnswerReply, dailyQuestionDm, parseAnswerCustomId } from "./discord";
import { answerQuestion, DailyQuizError } from "./service";
import type { ContentSubscription } from "./subscriptions";

/**
 * Les envois du quiz du jour : chaque heure, les abonnés dont l'heure est
 * venue reçoivent la question du jour de leur jeu, sur les canaux choisis.
 * Celui qui a déjà répondu ne reçoit rien. Un abonnement n'est servi qu'une
 * fois par jour ; une heure manquée (cron en retard) est rattrapée à la
 * suivante.
 */

const BATCH = 500;
/** Plafond par passage, pour rester loin de la durée maximale d'une fonction. Le reste part l'heure suivante. */
const MAX_PER_RUN = 5000;

export type DeliverySummary = { subscriptions: number; push: number; discord: number; skipped: number };

export async function deliverDailyQuiz(now = new Date()): Promise<DeliverySummary> {
  const day = dayOf(now);
  const hour = hourOf(now);
  const summary: DeliverySummary = { subscriptions: 0, push: 0, discord: 0, skipped: 0 };
  const baseUrl = joutesBaseUrl().replace(/\/+$/, "");
  const discordReady = isDiscordDmConfigured();

  while (summary.subscriptions < MAX_PER_RUN) {
    const due = await listDueSubscriptions("daily-rules-quiz", { hour, day, limit: BATCH });
    if (!due.length) break;
    summary.subscriptions += due.length;

    const byGame = new Map<string, ContentSubscription[]>();
    for (const subscription of due) byGame.set(subscription.gameId, [...(byGame.get(subscription.gameId) ?? []), subscription]);

    for (const [gameId, subscriptions] of byGame) {
      try {
        await deliverGame(gameId, subscriptions, { day, baseUrl, discordReady, summary });
      } catch (error) {
        console.error(`Quiz du jour : envoi en échec pour le jeu ${gameId}`, error);
      }
      // Même en cas d'échec : un abonnement en erreur ne doit pas bloquer la file toute la journée.
      await markSent(subscriptions.map((subscription) => subscription.id), day);
    }
  }
  return summary;
}

async function deliverGame(
  gameId: string,
  subscriptions: ContentSubscription[],
  { day, baseUrl, discordReady, summary }: { day: string; baseUrl: string; discordReady: boolean; summary: DeliverySummary }
) {
  const game = await getGameById(gameId);
  if (!game?.features?.quizz) {
    summary.skipped += subscriptions.length;
    return;
  }
  const today = await getDay(gameId, day, day);
  const question = today.questionId ? await getQuestion(today.questionId) : null;
  if (!question || question.status === "retired") {
    summary.skipped += subscriptions.length;
    return;
  }

  const localized = localizeQuestion(question, "fr");
  const link = `/games/${game.slug ?? game.id}/quizz/du-jour`;
  const url = `${baseUrl}${link}`;

  for (const subscription of subscriptions) {
    const userId = subscription.userId;
    const answered = await getAnswersFor(userId, [question.id]);
    if (answered.size) {
      summary.skipped += 1;
      continue;
    }

    if (subscription.channels.push) {
      try {
        const notification = await createNotification({
          type: "user",
          userId,
          title: `Quiz du jour · ${game.name}`,
          description: localized.title,
          link,
          // Le push part d'ici, une fois : la notification rangée dans la cloche ne repart pas en Discord.
          silent: true,
        });
        await sendPushToUsers([userId], {
          title: notification.title,
          body: notification.description,
          link,
          notificationId: notification.id,
          collapseId: `daily-quiz-${gameId}`,
        });
        summary.push += 1;
      } catch (error) {
        console.error("Quiz du jour : notification en échec", error);
      }
    }

    if (subscription.channels.discord && discordReady) {
      const discordId = (await discordIdsOf([userId])).get(userId);
      if (discordId) {
        const streak = (await listStreaks(userId)).find((entry) => entry.gameId === gameId) ?? null;
        const result = await sendDiscordDm(
          discordId,
          dailyQuestionDm(localized, { gameName: game.name, url, streak: liveStreak(streak, day) })
        );
        if (result.ok) summary.discord += 1;
      }
    }
  }
}

/**
 * Un clic sur une réponse dans le message privé Discord. Rend le message à
 * montrer au joueur (visible de lui seul).
 */
export async function answerFromDiscord(customId: string, discordUserId: string | undefined) {
  const parsed = parseAnswerCustomId(customId);
  const baseUrl = joutesBaseUrl().replace(/\/+$/, "");
  if (!parsed) return { content: "Bouton inconnu.", flags: 64 };
  const userId = discordUserId ? await findUserIdByDiscordId(discordUserId) : null;
  if (!userId) {
    return { content: "Votre compte Discord n'est pas lié à un compte Joutes. Liez-le dans Mon compte › Sécurité sur joutes.app.", flags: 64 };
  }
  const question = await getQuestion(parsed.questionId);
  if (!question) return { content: "Cette question n'existe plus.", flags: 64 };
  const game = await getGameById(question.gameId);
  const url = `${baseUrl}/games/${game?.slug ?? question.gameId}/quizz/du-jour/${question.id}`;
  const part = question.parts[0];
  const value = part?.type === "boolean" ? parsed.value === "true" : parsed.value;
  try {
    const result = await answerQuestion(question.id, userId, { [part.id]: value }, "fr");
    const localized = localizeQuestion(question, "fr");
    return dailyAnswerReply({
      found: result.question.mine?.found ?? false,
      already: result.already,
      explanation: result.question.reveal?.explanation ?? "",
      correct: correctAnswerText(localized.parts[0]),
      url,
      streak: result.streak?.current ?? null,
    });
  } catch (error) {
    if (error instanceof DailyQuizError) return { content: error.message, flags: 64 };
    throw error;
  }
}

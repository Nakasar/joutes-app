import "server-only";

import { createNotification } from "@/lib/db/notifications";
import { sendPushToUsers } from "@/lib/push/send";
import { isDiscordDmConfigured, sendDiscordDm } from "@/lib/discord/dm";
import { findUserIdByDiscordId } from "@/lib/db/discord-notifications";
import { joutesBaseUrl } from "@/lib/notifications/discord-message";
import { claimSend, discordIdsOf, getUserSubscription, listDueSubscriptions, markSent } from "@/lib/db/content-subscriptions";
import { currentStreak, getDay, getQuestion, getStreaks, usersWhoAnswered } from "@/lib/db/daily-quiz";
import { getGameById } from "@/lib/db/games";
import { dayOf, hourOf } from "./days";
import { correctAnswerText } from "./grade";
import { localizeQuestion } from "./view";
import { dailyAnswerReply, dailyQuestionDm, discordChoices, parseAnswerCustomId } from "./discord";
import { dailyQuizMessages } from "./messages";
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
const MAX_PER_RUN = 3000;
/** Au-delà, le passage s'arrête entre deux lots : la suite part l'heure suivante. */
const TIME_BUDGET_MS = 200_000;
/** Envois menés de front dans un lot. */
const CONCURRENCY = 10;

export type DeliverySummary = { subscriptions: number; push: number; discord: number; skipped: number };

export async function deliverDailyQuiz(now = new Date()): Promise<DeliverySummary> {
  const day = dayOf(now);
  const hour = hourOf(now);
  const summary: DeliverySummary = { subscriptions: 0, push: 0, discord: 0, skipped: 0 };
  const baseUrl = joutesBaseUrl().replace(/\/+$/, "");
  const discordReady = isDiscordDmConfigured();
  const startedAt = Date.now();

  while (summary.subscriptions < MAX_PER_RUN && Date.now() - startedAt < TIME_BUDGET_MS) {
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
      // (Ceux déjà servis ont été marqués un à un, juste avant leur envoi.)
      await markSent(subscriptions.map((subscription) => subscription.id), day);
    }
  }
  return summary;
}

/** Mène `run` sur chaque élément, `limit` à la fois. */
async function eachLimited<T>(items: T[], limit: number, run: (item: T) => Promise<void>) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await run(item);
    }
  });
  await Promise.all(workers);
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

  const link = `/games/${game.slug ?? game.id}/quizz/du-jour`;
  const url = `${baseUrl}${link}`;

  // Tout ce qui se lit par joueur se lit d'un coup pour le lot.
  const userIds = subscriptions.map((subscription) => subscription.userId);
  const discordUsers = discordReady ? subscriptions.filter((subscription) => subscription.channels.discord).map((subscription) => subscription.userId) : [];
  const [answered, discordIds, streaks] = await Promise.all([
    usersWhoAnswered(question.id, userIds),
    discordIdsOf(discordUsers),
    getStreaks(discordUsers, gameId),
  ]);

  await eachLimited(subscriptions, CONCURRENCY, async (subscription) => {
    const userId = subscription.userId;
    if (answered.has(userId)) {
      summary.skipped += 1;
      return;
    }
    // Marqué avant l'envoi : un passage coupé ou un second cron ne l'enverra pas deux fois.
    if (!(await claimSend(subscription.id, day))) return;

    const messages = dailyQuizMessages(subscription.lang);
    const localized = localizeQuestion(question, subscription.lang ?? "fr");

    if (subscription.channels.push) {
      try {
        const notification = await createNotification({
          type: "user",
          userId,
          title: messages.pushTitle(game.name),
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

    const discordId = subscription.channels.discord ? discordIds.get(userId) : undefined;
    if (discordId) {
      try {
        const streak = await currentStreak(streaks.get(userId) ?? null, day);
        const result = await sendDiscordDm(discordId, dailyQuestionDm(localized, { gameName: game.name, url, streak, messages }));
        if (result.ok) summary.discord += 1;
      } catch (error) {
        console.error("Quiz du jour : message Discord en échec", error);
      }
    }
  });
}

/**
 * Un clic sur une réponse dans le message privé Discord. Rend le message à
 * montrer au joueur (visible de lui seul).
 */
export async function answerFromDiscord(customId: string, discordUserId: string | undefined) {
  const parsed = parseAnswerCustomId(customId);
  const baseUrl = joutesBaseUrl().replace(/\/+$/, "");
  const userId = discordUserId ? await findUserIdByDiscordId(discordUserId) : null;
  const question = parsed ? await getQuestion(parsed.questionId) : null;
  const subscription = userId && question ? await getUserSubscription(userId, "daily-rules-quiz", question.gameId) : null;
  const lang = subscription?.lang ?? "fr";
  const messages = dailyQuizMessages(lang);
  if (!parsed) return { content: messages.unknownButton, flags: 64 };
  if (!userId) return { content: messages.notLinked, flags: 64 };
  if (!question) return { content: messages.questionGone, flags: 64 };
  const game = await getGameById(question.gameId);
  const url = `${baseUrl}/games/${game?.slug ?? question.gameId}/quizz/du-jour/${question.id}`;
  // Retirée depuis l'envoi : on renvoie vers la question qui l'a remplacée.
  if (question.status === "retired") {
    const todayUrl = `${baseUrl}/games/${game?.slug ?? question.gameId}/quizz/du-jour`;
    return {
      content: messages.questionGone,
      flags: 64,
      components: [{ type: 1, components: [{ type: 2, style: 5, label: messages.openOnJoutes, url: todayUrl }] }],
    };
  }
  // La question a pu changer depuis l'envoi (sous-question ajoutée, proposition
  // retirée) : un bouton périmé enregistrerait une réponse fausse et définitive.
  const choices = discordChoices(question);
  if (!choices || !choices.some((choice) => choice.value === parsed.value)) {
    return {
      content: messages.answerOnSite,
      flags: 64,
      components: [{ type: 1, components: [{ type: 2, style: 5, label: messages.answerOnJoutes, url }] }],
    };
  }
  const part = question.parts[0];
  const value = part.type === "boolean" ? parsed.value === "true" : parsed.value;
  try {
    const result = await answerQuestion(question.id, userId, { [part.id]: value }, lang);
    const localized = localizeQuestion(question, lang);
    return dailyAnswerReply({
      found: result.question.mine?.found ?? false,
      already: result.already,
      explanation: result.question.reveal?.explanation ?? "",
      correct: correctAnswerText(localized.parts[0], {}, { yes: messages.yes, no: messages.no }),
      url,
      streak: result.streak?.current ?? null,
      messages,
    });
  } catch (error) {
    if (error instanceof DailyQuizError) return { content: error.message, flags: 64 };
    throw error;
  }
}

import "server-only";

import { ObjectId } from "mongodb";
import type { Locale } from "@/i18n/config";
import { queueAchievementCheck } from "@/lib/achievements/queue";
import { getCardsByIds, getCardsByNames } from "@/lib/db/cards";
import {
  cancelAnswers,
  closeContests,
  confirmQuestion,
  currentStreak,
  contestQuestion,
  getAnswer,
  getAnswersFor,
  getDay,
  getMyReactions,
  getQuestion,
  getQuestionsByIds,
  getStreak,
  listStreaks,
  recordAnswer,
  regradeQuestion,
  replaceInDay,
  setQuestionStatus,
  type DaySlot,
} from "@/lib/db/daily-quiz";
import { getUserSubscription, listUserSubscriptions, subscriptionLangs } from "@/lib/db/content-subscriptions";
import { getGameSummariesByIds } from "@/lib/db/games";
import { dailyQuizMessages } from "./messages";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { notifyUser } from "@/lib/services/notifications";
import { grantReputation } from "@/lib/contributions/service";
import { dayOf } from "./days";
import { cleanAnswers } from "./grade";
import { localizeQuestion, toQuestionView, type DailyQuestionView } from "./view";
import type { DailyAnswers, DailyQuestion } from "./types";
import type { ContentSubscription } from "./subscriptions";

/** Réputation donnée à chaque contestation retenue : le joueur a fait corriger le site. */
export const CONTEST_REWARD = 5;

export type DailyCard = { id: string; name: string; image: string };

export type DailyQuizToday = {
  day: string;
  question: DailyQuestionView | null;
  /** La question bonus Joutes Expert du jour : `locked` pour qui n'est pas abonné. */
  expert: { locked: true; title?: undefined } | { locked: false; question: DailyQuestionView } | null;
  streak: { current: number; best: number; answered: number; found: number } | null;
  subscription: ContentSubscription | null;
  cards: Record<string, DailyCard>;
  isExpert: boolean;
};

export class DailyQuizError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string
  ) {
    super(message);
  }
}

export async function isExpert(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  return userHasEntitlement(userId, "sub:daily-quiz");
}

/** Les cartes à montrer avec des questions : sélections proposées, et après réponse les bonnes et les choisies. */
export async function cardsFor(views: DailyQuestionView[], gameId: string): Promise<Record<string, DailyCard>> {
  const ids = new Set<string>();
  for (const view of views) {
    for (const part of view.parts) for (const id of part.cardIds ?? []) ids.add(id);
    for (const correction of Object.values(view.reveal?.corrections ?? {})) for (const id of correction.correctCardIds ?? []) ids.add(id);
    for (const value of Object.values(view.mine?.answers ?? {})) if (typeof value === "string" && view.parts.some((part) => part.type === "card")) ids.add(value);
  }
  if (!ids.size || !ObjectId.isValid(gameId)) return {};
  const cards = await getCardsByIds(new ObjectId(gameId), [...ids].slice(0, 300));
  return Object.fromEntries(cards.map((card) => [card.id, { id: card.id, name: card.name, image: card.image }]));
}

/**
 * Pour une sous-question « carte », la bonne réponse accepte toutes les
 * impressions du même nom : l'admin choisit une carte, le joueur peut en
 * désigner une autre impression.
 */
export async function expandCardAnswers(question: Pick<DailyQuestion, "gameId" | "parts">): Promise<DailyQuestion["parts"]> {
  if (!ObjectId.isValid(question.gameId) || !question.parts.some((part) => part.type === "card")) return question.parts;
  const gameId = new ObjectId(question.gameId);
  return Promise.all(
    question.parts.map(async (part) => {
      if (part.type !== "card" || !part.correctCardIds?.length) return part;
      const chosen = await getCardsByIds(gameId, part.correctCardIds);
      const printings = await getCardsByNames(gameId, [...new Set(chosen.map((card) => card.name))]);
      const accepted = [...new Set([...part.correctCardIds, ...printings.map((card) => card.id)])];
      return { ...part, correctCardIds: accepted.slice(0, 200) };
    })
  );
}

async function viewFor(question: DailyQuestion, userId: string | null, lang: Locale): Promise<DailyQuestionView> {
  if (!userId) return toQuestionView(question, lang, null);
  const [answer, reactions] = await Promise.all([getAnswer(userId, question.id), getMyReactions(userId, [question.id])]);
  return toQuestionView(question, lang, {
    answer,
    confirmed: reactions.confirmed.has(question.id),
    contested: reactions.contested.has(question.id),
  });
}

/** Le quiz du jour d'un jeu, tel que le voit un joueur (ou un visiteur). */
export async function getToday(gameId: string, userId: string | null, lang: Locale, now = new Date()): Promise<DailyQuizToday> {
  const today = dayOf(now);
  const [day, expert, streak, subscription] = await Promise.all([
    getDay(gameId, today, today),
    isExpert(userId),
    userId ? getStreak(userId, gameId) : null,
    userId ? getUserSubscription(userId, "daily-rules-quiz", gameId) : null,
  ]);
  const found = await getQuestionsByIds([day.questionId, day.expertQuestionId].filter((id): id is string => !!id));
  const free = found.find((question) => question.id === day.questionId && question.status !== "retired") ?? null;
  const bonus = found.find((question) => question.id === day.expertQuestionId && question.status !== "retired") ?? null;

  const question = free ? await viewFor(free, userId, lang) : null;
  const bonusView = bonus && expert ? await viewFor(bonus, userId, lang) : null;
  const cards = await cardsFor([question, bonusView].filter((view): view is DailyQuestionView => !!view), gameId);

  return {
    day: today,
    question,
    expert: bonus ? (bonusView ? { locked: false, question: bonusView } : { locked: true }) : null,
    streak: streak ? { current: await currentStreak(streak, today), best: streak.best, answered: streak.answered, found: streak.found } : null,
    subscription,
    cards,
    isExpert: expert,
  };
}

/** Une question du jour qui attend encore la réponse du joueur. */
export type PendingDailyQuestion = {
  id: string;
  title: string;
  difficulty: DailyQuestion["difficulty"];
  /** La question bonus Joutes Expert du jour. */
  expert: boolean;
};

/** Un jeu suivi dont le quiz du jour n'est pas encore fait. */
export type PendingDailyQuiz = {
  game: { id: string; slug: string | null; name: string; icon?: string };
  questions: PendingDailyQuestion[];
  /** La série en cours : elle tombe si le joueur laisse passer la journée. */
  streak: number;
};

/**
 * Les quiz du jour que le joueur n'a pas encore faits, pour les jeux auxquels
 * il est abonné : la question gratuite, et la bonus pour un abonné Expert.
 * Lire le jour tire sa question si personne ne l'a encore fait, comme la page
 * du quiz. Un jeu sans question aujourd'hui (réserve vide) ou déjà répondu
 * n'y figure pas.
 */
export async function getPendingToday(userId: string, lang: Locale, now = new Date()): Promise<{ day: string; items: PendingDailyQuiz[] }> {
  const today = dayOf(now);
  const subscriptions = await listUserSubscriptions(userId, "daily-rules-quiz");
  if (!subscriptions.length) return { day: today, items: [] };
  const gameIds = [...new Set(subscriptions.map((subscription) => subscription.gameId))];
  const [games, expert, streaks] = await Promise.all([getGameSummariesByIds(gameIds), isExpert(userId), listStreaks(userId)]);
  const open = games.filter((game) => game.features?.quizz);
  const days = await Promise.all(open.map((game) => getDay(game.id, today, today)));
  const ids = days.flatMap((day) => [day.questionId, expert ? day.expertQuestionId : null]).filter((id): id is string => !!id);
  const [questions, answers] = await Promise.all([getQuestionsByIds(ids), getAnswersFor(userId, ids)]);
  const byId = new Map(questions.filter((question) => question.status !== "retired").map((question) => [question.id, question]));

  const items = await Promise.all(
    open.map(async (game, index): Promise<PendingDailyQuiz | null> => {
      const day = days[index];
      const pending = [day.questionId, expert ? day.expertQuestionId : null]
        .map((id) => (id ? byId.get(id) : undefined))
        .filter((question): question is DailyQuestion => !!question && !answers.has(question.id))
        .map((question) => {
          const localized = localizeQuestion(question, lang);
          return { id: question.id, title: localized.title, difficulty: question.difficulty, expert: question.id === day.expertQuestionId };
        });
      if (!pending.length) return null;
      const streak = streaks.find((entry) => entry.gameId === game.id) ?? null;
      return {
        game: { id: game.id, slug: game.slug, name: game.name, ...(game.icon ? { icon: game.icon } : {}) },
        questions: pending,
        streak: await currentStreak(streak, today),
      };
    })
  );
  return {
    day: today,
    items: items.filter((item): item is PendingDailyQuiz => !!item).sort((a, b) => b.streak - a.streak || a.game.name.localeCompare(b.game.name)),
  };
}

function withdrawnError(): DailyQuizError {
  return new DailyQuizError("Cette question a été retirée : rechargez la page pour voir celle du jour.", 404, "retired");
}

/** Une question, si le joueur peut la voir : déjà posée, et pas réservée à Expert pour qui ne l'est pas. */
export async function getVisibleQuestion(questionId: string, userId: string | null, now = new Date()): Promise<DailyQuestion> {
  const question = await getQuestion(questionId);
  const today = dayOf(now);
  if (question?.status === "retired" && question.usedOn) throw withdrawnError();
  if (!question || question.status === "retired" || !question.usedOn || question.usedOn > today) {
    throw new DailyQuizError("Question introuvable", 404, "not-found");
  }
  if (question.expertOnly && !(await isExpert(userId))) {
    throw new DailyQuizError("Question réservée à Joutes Expert", 403, "expert-only");
  }
  return question;
}

export async function getQuestionView(questionId: string, userId: string | null, lang: Locale) {
  const question = await getVisibleQuestion(questionId, userId);
  const view = await viewFor(question, userId, lang);
  return { question: view, cards: await cardsFor([view], question.gameId) };
}

/**
 * Répond à une question. Compte pour la série si c'est la question (ou la
 * question bonus) du jour, le jour même. Une question passée se rejoue pour
 * réviser, sans compter.
 */
export async function answerQuestion(questionId: string, userId: string, rawAnswers: Record<string, unknown>, lang: Locale, now = new Date()) {
  const question = await getVisibleQuestion(questionId, userId, now);
  const given: DailyAnswers = cleanAnswers(question, rawAnswers);
  if (!Object.keys(given).length) throw new DailyQuizError("Aucune réponse", 400, "empty");
  const today = dayOf(now);
  const counted = question.usedOn === today;
  const recorded = await recordAnswer(question, userId, given, { day: today, counted });
  if (!recorded) throw withdrawnError();
  if (!recorded.already) queueAchievementCheck(userId, "quiz");
  const fresh = (await getQuestion(question.id)) ?? question;
  const view = await viewFor(fresh, userId, lang);
  return {
    already: recorded.already,
    question: view,
    streak: recorded.streak
      ? { current: await currentStreak(recorded.streak, today), best: recorded.streak.best, answered: recorded.streak.answered, found: recorded.streak.found }
      : null,
    cards: await cardsFor([view], question.gameId),
  };
}

async function requireAnswered(questionId: string, userId: string): Promise<DailyQuestion> {
  const question = await getVisibleQuestion(questionId, userId);
  if (!(await getAnswer(userId, question.id))) {
    throw new DailyQuizError("Répondez d'abord à la question", 409, "not-answered");
  }
  return question;
}

export async function confirm(questionId: string, userId: string) {
  const question = await requireAnswered(questionId, userId);
  const reactions = await getMyReactions(userId, [question.id]);
  if (reactions.contested.has(question.id)) throw new DailyQuizError("Vous avez contesté cette réponse", 409, "contested");
  const created = await confirmQuestion(userId, question.id);
  return { confirmed: true, created };
}

export async function contest(questionId: string, userId: string, input: { reason: string; proposed?: string }) {
  const question = await requireAnswered(questionId, userId);
  const reactions = await getMyReactions(userId, [question.id]);
  if (reactions.confirmed.has(question.id)) throw new DailyQuizError("Vous avez confirmé cette réponse", 409, "confirmed");
  const result = await contestQuestion(question, userId, input);
  return { contested: true, ...result };
}

/* ------------------------------------------------------------------ */
/* Décisions sur les contestations (admin)                             */
/* ------------------------------------------------------------------ */

export type ContestDecision = "maintain" | "correct" | "retire";

function questionLink(question: Pick<DailyQuestion, "id">, gameSlug: string): string {
  return `/games/${gameSlug}/quizz/du-jour/${question.id}`;
}

/**
 * Recorrige toutes les réponses d'une question dont une bonne réponse a changé,
 * et prévient ceux dont le résultat change (et les auteurs des contestations
 * retenues). Rend le nombre de joueurs dont le résultat a changé.
 */
export async function regradeAndNotify(
  question: DailyQuestion,
  gameSlug: string,
  { contesters = [], note }: { contesters?: string[]; note?: string } = {}
): Promise<number> {
  const link = questionLink(question, gameSlug);
  const { changed } = await regradeQuestion(question);
  const contesterSet = new Set(contesters);
  const affected = new Set(changed.map((entry) => entry.userId));
  const recipients = [...new Set([...contesterSet, ...affected])];
  const langs = await subscriptionLangs(recipients, question.gameId);
  await Promise.all(
    recipients.map((userId) => {
      const messages = dailyQuizMessages(langs.get(userId));
      const entry = changed.find((item) => item.userId === userId);
      const description = contesterSet.has(userId)
        ? `${messages.contestUpheld(CONTEST_REWARD)} ${note ?? ""}`.trim()
        : entry?.found
          ? messages.nowRight
          : messages.nowWrong;
      return notifyUser(userId, messages.correctedTitle(question.title), description, { link }).catch(() => undefined);
    })
  );
  for (const userId of affected) queueAchievementCheck(userId, "quiz");
  return changed.length;
}

/** La case du jour qu'occupe en ce moment une question, ou `null` si elle n'est pas posée aujourd'hui. */
export async function todaySlot(question: Pick<DailyQuestion, "id" | "gameId" | "usedOn">, now = new Date()): Promise<DaySlot | null> {
  const today = dayOf(now);
  if (question.usedOn !== today) return null;
  // Lecture seule : un « aujourd'hui » vide ne déclenche aucun tirage.
  const day = await getDay(question.gameId, today, "");
  if (day.questionId === question.id) return "questionId";
  return day.expertQuestionId === question.id ? "expertQuestionId" : null;
}

export type RetireOutcome = {
  /** La question était celle du jour : ses réponses sont annulées et une autre a pris sa place. */
  live: boolean;
  /** Joueurs dont la réponse est annulée. */
  cancelled: number;
  /** Contestations retenues. */
  closed: number;
  /** La question posée à la place ; `null` si la réserve est vide. */
  replacement: { id: string; title: string } | null;
};

/** Clôt les contestations ouvertes en les retenant, et récompense leurs auteurs. */
async function upholdContests(question: DailyQuestion, { adminId, note, now }: { adminId: string; note?: string; now: Date }): Promise<string[]> {
  const authors = await closeContests(question.id, "upheld", { by: adminId, note });
  for (const userId of authors) {
    await grantReputation(userId, CONTEST_REWARD, { type: "quiz-contest", byId: adminId, note: question.title }, now).catch(() => undefined);
  }
  return authors;
}

/**
 * Retire une question.
 *
 * Si c'est celle du jour, les réponses déjà données sont annulées, les
 * contestations ouvertes retenues, la prochaine question prête prend sa place
 * et les joueurs concernés sont prévenus. La case du jour n'est libérée qu'à la
 * fin : un retrait interrompu se relance. Sinon la question change seulement de
 * statut, et les réponses passées restent.
 */
export async function retireQuestion(
  question: DailyQuestion,
  { adminId, note, gameSlug, now = new Date() }: { adminId: string; note?: string; gameSlug: string; now?: Date }
): Promise<RetireOutcome> {
  // D'abord le statut : plus aucune réponse n'entre à partir d'ici.
  if (question.status !== "retired") await setQuestionStatus(question.id, "retired");
  const slot = await todaySlot(question, now);
  if (!slot) return { live: false, cancelled: 0, closed: 0, replacement: null };

  const players = await cancelAnswers(question);
  const contesters = await upholdContests(question, { adminId, note, now });
  const nextId = await replaceInDay(question.gameId, question.usedOn!, question.id, slot);
  const next = nextId ? await getQuestion(nextId) : null;

  const contesterSet = new Set(contesters);
  const recipients = [...new Set([...players, ...contesters])];
  const langs = await subscriptionLangs(recipients, question.gameId);
  await Promise.all(
    recipients.map((userId) => {
      const messages = dailyQuizMessages(langs.get(userId));
      const description = [
        contesterSet.has(userId) ? messages.contestUpheld(CONTEST_REWARD) : null,
        next ? messages.withdrawnReplaced : messages.withdrawnEmpty,
        note,
      ];
      return notifyUser(userId, messages.retiredTitle(localizeQuestion(question, langs.get(userId) ?? "fr").title), description.filter(Boolean).join(" "), {
        link: `/games/${gameSlug}/quizz/du-jour`,
      }).catch(() => undefined);
    })
  );
  return { live: true, cancelled: players.length, closed: contesters.length, replacement: next ? { id: next.id, title: next.title } : null };
}

/**
 * Tranche les contestations ouvertes d'une question.
 *  - `maintain` : la réponse est bonne, les contestations sont rejetées ;
 *  - `correct` : la réponse a été corrigée (dans l'éditeur, avant) ; toutes les
 *    réponses sont recorrigées, les contestations retenues rapportent de la
 *    Réputation, et chacun est prévenu ;
 *  - `retire` : la question est retirée ; les contestations sont retenues. Si
 *    c'est la question du jour, une autre la remplace (voir `retireQuestion`).
 */
export async function decideContests(
  questionId: string,
  decision: ContestDecision,
  { adminId, note, gameSlug }: { adminId: string; note?: string; gameSlug: string }
): Promise<{ closed: number; regraded: number; retired?: RetireOutcome }> {
  const question = await getQuestion(questionId);
  if (!question) throw new DailyQuizError("Question introuvable", 404, "not-found");
  // Une question retirée n'a plus de page : on renvoie vers le quiz du jour du jeu.
  const link = decision === "retire" ? `/games/${gameSlug}/quizz/du-jour` : questionLink(question, gameSlug);
  const now = new Date();

  if (decision === "maintain") {
    const authors = await closeContests(question.id, "rejected", { by: adminId, note });
    const langs = await subscriptionLangs(authors, question.gameId);
    await Promise.all(
      authors.map((userId) => {
        const messages = dailyQuizMessages(langs.get(userId));
        return notifyUser(userId, messages.maintainedTitle, note || messages.maintainedBody(question.title), { link }).catch(() => undefined);
      })
    );
    return { closed: authors.length, regraded: 0 };
  }

  if (decision === "retire") {
    const outcome = await retireQuestion(question, { adminId, note, gameSlug, now });
    if (outcome.live) return { closed: outcome.closed, regraded: 0, retired: outcome };
  }
  const authors = await upholdContests(question, { adminId, note, now });

  let regraded = 0;
  if (decision === "correct") {
    regraded = await regradeAndNotify(question, gameSlug, { contesters: authors, note });
  } else {
    const langs = await subscriptionLangs(authors, question.gameId);
    await Promise.all(
      authors.map((userId) => {
        const messages = dailyQuizMessages(langs.get(userId));
        return notifyUser(userId, messages.retiredTitle(question.title), messages.contestUpheld(CONTEST_REWARD), { link }).catch(() => undefined);
      })
    );
  }
  return { closed: authors.length, regraded };
}

export { getAnswersFor };

import type { IndexDefinition } from "./ensure";

/**
 * Le quiz du jour (`lib/db/daily-quiz.ts`) et les abonnements aux rendez-vous
 * (`lib/db/content-subscriptions.ts`).
 *
 * Exception à la règle du registre : quelques index sont uniques. Ce sont des
 * collections nouvelles (aucun doublon possible avant eux), et l'unicité y
 * porte la logique : un seul tirage par jeu et par jour, une seule réponse,
 * confirmation ou contestation par joueur et par question, un abonnement par
 * joueur, rendez-vous et jeu. Les écritures concurrentes retombent sur
 * l'erreur 11000 au lieu de compter deux fois.
 */
export const DAILY_QUIZ_INDEXES: IndexDefinition[] = [
  {
    collection: "dailyQuizDays",
    keys: { gameId: 1, day: 1 },
    options: { unique: true },
    why: "Le tirage d'un jeu pour un jour : un seul, même quand deux visiteurs arrivent à minuit en même temps",
  },
  {
    collection: "dailyQuestions",
    keys: { gameId: 1, status: 1, expertOnly: 1, usedOn: 1, scheduledFor: 1, createdAt: 1 },
    why: "Le tirage : la prochaine question prête d'un jeu, programmée ce jour-là ou la plus ancienne",
  },
  {
    collection: "dailyQuestions",
    keys: { gameId: 1, usedOn: -1, _id: -1 },
    why: "Les archives d'un jeu (questions déjà posées, plus récentes d'abord), par curseur",
  },
  {
    collection: "dailyQuestions",
    keys: { status: 1, updatedAt: -1, _id: -1 },
    why: "La banque de l'admin, par statut",
  },
  {
    collection: "dailyQuestions",
    keys: { "contests.total": 1, "contests.lastAt": -1, _id: -1 },
    why: "Les questions contestées, dernière contestation d'abord, par curseur",
  },
  {
    collection: "dailyQuestions",
    keys: { "source.errataId": 1 },
    options: { unique: true, partialFilterExpression: { "source.kind": "ruling" } },
    why: "Les rulings déjà convertis en question ; un ruling ne se convertit qu'une fois",
  },
  {
    collection: "dailyQuestionAnswers",
    keys: { userId: 1, questionId: 1 },
    options: { unique: true },
    why: "La réponse d'un joueur à une question : une seule",
  },
  {
    collection: "dailyQuestionAnswers",
    keys: { questionId: 1 },
    why: "Recorriger les réponses d'une question corrigée",
  },
  {
    collection: "dailyQuestionAnswers",
    keys: { userId: 1, found: 1 },
    why: "Les succès « Révisions » et « Arbitre en herbe »",
  },
  {
    collection: "dailyQuizStreaks",
    keys: { userId: 1, gameId: 1 },
    options: { unique: true },
    why: "La série d'un joueur sur un jeu",
  },
  {
    collection: "dailyQuestionConfirmations",
    keys: { userId: 1, questionId: 1 },
    options: { unique: true },
    why: "« Je confirme ce ruling » : une fois par joueur",
  },
  {
    collection: "dailyQuestionContests",
    keys: { userId: 1, questionId: 1 },
    options: { unique: true },
    why: "Une contestation par joueur et par question",
  },
  {
    collection: "dailyQuestionContests",
    keys: { questionId: 1, status: 1, createdAt: -1, _id: -1 },
    why: "Les arguments d'une question contestée, par curseur, et leurs comptes par statut",
  },
  {
    collection: "contentSubscriptions",
    keys: { userId: 1, kind: 1, gameId: 1 },
    options: { unique: true },
    why: "Les abonnements d'un joueur ; un seul par rendez-vous et par jeu",
  },
  {
    collection: "contentSubscriptions",
    keys: { kind: 1, lastSentDay: 1, hour: 1, gameId: 1, _id: 1 },
    why: "Le cron horaire : les abonnements de l'heure pas encore servis aujourd'hui",
  },
  {
    collection: "contentSubscriptions",
    keys: { kind: 1, gameId: 1 },
    why: "Le nombre d'abonnés d'un jeu",
  },
];

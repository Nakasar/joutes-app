import type { Locale } from "@/i18n/config";

/**
 * Le quiz du jour : une situation de règles par jeu et par jour, posée à tous
 * les abonnés, avec une réponse expliquée.
 *
 * Une question du jour est une **situation** (un texte, souvent tiré d'un
 * ruling) suivie d'une ou plusieurs **sous-questions**. La situation est
 * « trouvée » quand toutes les sous-questions sont justes.
 *
 * Les formes de réponse reprennent celles des quizz communautaires (un choix,
 * plusieurs choix, nombre, texte), avec deux de plus : oui/non, et une carte,
 * prise dans une sélection ou dans tout le catalogue du jeu.
 */

export type DailyPartType = "single" | "multiple" | "boolean" | "number" | "text" | "card";

export const DAILY_PART_TYPES: DailyPartType[] = ["single", "multiple", "boolean", "number", "text", "card"];

export type DailyPartOption = { id: string; text: string };

export type DailyPart = {
  id: string;
  type: DailyPartType;
  prompt: string;
  /** "single" et "multiple". */
  options?: DailyPartOption[];
  /** "single" (un seul) et "multiple" (un ou plus). */
  correctOptionIds?: string[];
  /** "boolean". */
  correctBoolean?: boolean;
  /** "number". */
  correctNumber?: number;
  /** "text" : comparé sans casse ni espaces autour. Plusieurs réponses admises, séparées par « | ». */
  correctText?: string;
  /**
   * "card" : les cartes proposées. Vide ou absent, le joueur cherche dans tout
   * le catalogue du jeu.
   */
  cardIds?: string[];
  /**
   * "card" : les cartes acceptées. Toutes les impressions d'une même carte
   * (même nom) y sont ajoutées à l'enregistrement, pour que la correction ne
   * dépende pas de l'impression que le joueur a choisie.
   */
  correctCardIds?: string[];
};

export type DailyQuestionStatus = "draft" | "review" | "ready" | "retired";

export const DAILY_QUESTION_STATUSES: DailyQuestionStatus[] = ["draft", "review", "ready", "retired"];

export type DailyQuestionSource = { kind: "manual" } | { kind: "ruling"; errataId: string };

/** Statut d'une traduction : produite par l'IA et pas encore relue, ou relue. */
export type DailyTranslationStatus = "ai" | "reviewed";

export type DailyTranslationPart = {
  prompt?: string;
  /** Textes des propositions, par identifiant. */
  options?: Record<string, string>;
  correctText?: string;
};

export type DailyTranslation = {
  lang: Locale;
  status: DailyTranslationStatus;
  title: string;
  situation: string;
  explanation: string;
  parts: Record<string, DailyTranslationPart>;
  updatedAt: Date;
};

export type DailyDifficulty = 1 | 2 | 3;

export type DailyQuestion = {
  id: string;
  gameId: string;
  status: DailyQuestionStatus;
  source: DailyQuestionSource;
  /** Titre court, pour les listes et les notifications. */
  title: string;
  /** La situation, en Markdown (les noms de cartes entre crochets sont annotés). */
  situation: string;
  parts: DailyPart[];
  /** L'explication montrée après la réponse, en Markdown. */
  explanation: string;
  /** Les règles citées, telles qu'écrites (« CR 466.2 »). */
  ruleRefs: string[];
  difficulty: DailyDifficulty;
  /** Réservée à Joutes Expert : posée en question bonus, et visible dans les archives des seuls abonnés Expert. */
  expertOnly: boolean;
  originalLang: Locale;
  translations: DailyTranslation[];
  /** Jour voulu (« 2026-12-24 », heure de Paris). Sans date, la question attend son tour. */
  scheduledFor?: string;
  /** Jour où elle a été posée. Une question n'est posée qu'une fois. */
  usedOn?: string;
  stats: { answered: number; found: number };
  confirmations: number;
  contests: { open: number; total: number; lastAt?: Date };
  /** Mise de côté par les contestations (3 ouvertes) : elle n'est plus tirée tant qu'un admin n'a pas tranché. */
  flagged: boolean;
  authorId: string;
  createdAt: Date;
  updatedAt: Date;
};

/** Une réponse donnée, par sous-question : identifiant(s), booléen, nombre, texte ou carte. */
export type DailyAnswerValue = string | string[] | number | boolean;

export type DailyAnswers = Record<string, DailyAnswerValue>;

export type DailyAnswer = {
  id: string;
  userId: string;
  questionId: string;
  gameId: string;
  answers: DailyAnswers;
  results: Record<string, boolean>;
  found: boolean;
  /** Jour de la réponse (Paris). */
  day: string;
  /** Réponse à la question du jour, le jour même : c'est elle qui compte pour la série. */
  counted: boolean;
  createdAt: Date;
};

export type DailyStreak = {
  userId: string;
  gameId: string;
  current: number;
  best: number;
  lastDay: string;
  answered: number;
  found: number;
};

export type DailyContestStatus = "open" | "upheld" | "rejected";

export type DailyContest = {
  id: string;
  questionId: string;
  gameId: string;
  userId: string;
  user?: { id: string; displayName?: string; discriminator?: string; reputation?: number };
  reason: string;
  /** La réponse que le joueur estime juste, en clair. */
  proposed?: string;
  status: DailyContestStatus;
  createdAt: Date;
  decidedAt?: Date;
  decidedBy?: string;
};

/** Le tirage d'un jour pour un jeu : la question gratuite, et la question bonus Joutes Expert s'il y en a une. */
export type DailyQuizDay = {
  gameId: string;
  day: string;
  questionId: string | null;
  expertQuestionId: string | null;
};

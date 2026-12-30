import "server-only";

import db from "@/lib/mongodb";
import { ObjectId, type AnyBulkWriteOperation, type Collection, type Document, type Filter } from "mongodb";
import { liveStreak, nextStreak, streakGapToCheck } from "@/lib/daily-quiz/days";
import { gradeDailyQuestion } from "@/lib/daily-quiz/grade";
import { encodeCursor, type Page, type PageCursor } from "@/lib/daily-quiz/cursor";
import type {
  DailyAnswer,
  DailyAnswers,
  DailyContest,
  DailyContestStatus,
  DailyQuestion,
  DailyQuizDay,
  DailyStreak,
} from "@/lib/daily-quiz/types";
import type { DailyQuestionInput } from "@/lib/daily-quiz/schema";

/**
 * Les données du quiz du jour : la banque de questions, le tirage de chaque
 * jour, les réponses, les séries, les confirmations et les contestations.
 * Les index sont déclarés dans `lib/db/indexes/daily-quiz.ts`.
 */

export const QUESTIONS = "dailyQuestions";
export const DAYS = "dailyQuizDays";
export const ANSWERS = "dailyQuestionAnswers";
export const STREAKS = "dailyQuizStreaks";
export const CONFIRMATIONS = "dailyQuestionConfirmations";
export const CONTESTS = "dailyQuestionContests";

/** Au-delà de ce nombre de contestations ouvertes, la question est mise de côté. */
export const FLAG_THRESHOLD = 3;

type QuestionDoc = Omit<DailyQuestion, "id"> & { _id: ObjectId };
type DayDoc = Omit<DailyQuizDay, "questionId" | "expertQuestionId"> & {
  _id: ObjectId;
  questionId: string | null;
  expertQuestionId: string | null;
  createdAt: Date;
  /** Dernière tentative de remplir une case restée vide (réserve épuisée). */
  triedAt?: Date;
};
type AnswerDoc = Omit<DailyAnswer, "id"> & { _id: ObjectId };
type StreakDoc = DailyStreak & { _id: ObjectId; updatedAt: Date };
type ConfirmationDoc = { _id: ObjectId; questionId: string; userId: string; createdAt: Date };
type ContestDoc = Omit<DailyContest, "id" | "user"> & { _id: ObjectId; note?: string };

const questions = () => db.collection<QuestionDoc>(QUESTIONS);
const days = () => db.collection<DayDoc>(DAYS);
const answers = () => db.collection<AnswerDoc>(ANSWERS);
const streaks = () => db.collection<StreakDoc>(STREAKS);
const confirmations = () => db.collection<ConfirmationDoc>(CONFIRMATIONS);
const contests = () => db.collection<ContestDoc>(CONTESTS);

function toObjectId(id: string): ObjectId | null {
  return ObjectId.isValid(id) && /^[0-9a-f]{24}$/i.test(id) ? new ObjectId(id) : null;
}

function isDuplicate(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

export function toQuestion(doc: QuestionDoc): DailyQuestion {
  const { _id, ...rest } = doc;
  return {
    ...rest,
    id: _id.toHexString(),
    translations: rest.translations ?? [],
    ruleRefs: rest.ruleRefs ?? [],
    stats: rest.stats ?? { answered: 0, found: 0 },
    contests: rest.contests ?? { open: 0, total: 0 },
    confirmations: rest.confirmations ?? 0,
    flagged: rest.flagged ?? false,
  };
}

function toAnswer(doc: AnswerDoc): DailyAnswer {
  const { _id, ...rest } = doc;
  return { ...rest, id: _id.toHexString() };
}

function toContest(doc: ContestDoc): DailyContest & { note?: string } {
  const { _id, ...rest } = doc;
  return { ...rest, id: _id.toHexString() };
}

/* ------------------------------------------------------------------ */
/* Pagination                                                          */
/* ------------------------------------------------------------------ */

/**
 * Une page triée sur `field` puis `_id`, par curseur. `before` relit la page
 * précédente à rebours puis la remet à l'endroit (même logique que les
 * propositions de contribution).
 */
async function pageOf<T extends { _id: ObjectId }>(
  collection: Collection<T>,
  base: Filter<T>,
  field: string,
  order: 1 | -1,
  { limit, after, before }: { limit: number; after?: PageCursor | null; before?: PageCursor | null }
): Promise<Page<T>> {
  const backwards = !after && Boolean(before);
  const cursor = after ?? before ?? null;
  const step: 1 | -1 = backwards ? (order === 1 ? -1 : 1) : order;

  const filter = (
    cursor
      ? {
          $and: [
            base,
            {
              $or: [
                { [field]: step > 0 ? { $gt: cursor.value } : { $lt: cursor.value } },
                { [field]: cursor.value, _id: step > 0 ? { $gt: new ObjectId(cursor.id) } : { $lt: new ObjectId(cursor.id) } },
              ],
            },
          ],
        }
      : base
  ) as Filter<T>;

  const [docs, total] = await Promise.all([
    collection
      .find(filter)
      .sort({ [field]: step, _id: step } as Document)
      .limit(limit + 1)
      .toArray(),
    collection.countDocuments(base),
  ]);

  const more = docs.length > limit;
  const page = docs.slice(0, limit) as T[];
  if (backwards) page.reverse();
  const first = page[0];
  const last = page[page.length - 1];
  const cursorOf = (doc: T): string => {
    const value = field.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], doc);
    return encodeCursor({ value: value instanceof Date ? value : String(value ?? ""), id: doc._id.toHexString() });
  };
  return {
    items: page,
    next: last && (backwards || more) ? cursorOf(last) : null,
    prev: first && (backwards ? more : Boolean(cursor)) ? cursorOf(first) : null,
    total,
  };
}

/* ------------------------------------------------------------------ */
/* Banque de questions                                                 */
/* ------------------------------------------------------------------ */

export async function getQuestion(id: string): Promise<DailyQuestion | null> {
  const _id = toObjectId(id);
  if (!_id) return null;
  const doc = await questions().findOne({ _id });
  return doc ? toQuestion(doc) : null;
}

export async function getQuestionsByIds(ids: string[]): Promise<DailyQuestion[]> {
  const objectIds = ids.map(toObjectId).filter((id): id is ObjectId => !!id);
  if (!objectIds.length) return [];
  const docs = await questions().find({ _id: { $in: objectIds } }).toArray();
  return docs.map(toQuestion);
}

function inputFields(input: DailyQuestionInput, now: Date) {
  return {
    gameId: input.gameId,
    status: input.status as DailyQuestion["status"],
    source: input.source,
    title: input.title,
    situation: input.situation,
    parts: input.parts as DailyQuestion["parts"],
    explanation: input.explanation,
    ruleRefs: input.ruleRefs,
    difficulty: input.difficulty,
    expertOnly: input.expertOnly,
    originalLang: input.originalLang,
    translations: input.translations.map((translation) => ({ ...translation, updatedAt: now })),
    updatedAt: now,
  };
}

export async function createQuestion(input: DailyQuestionInput, authorId: string): Promise<DailyQuestion> {
  const now = new Date();
  const doc: QuestionDoc = {
    _id: new ObjectId(),
    ...inputFields(input, now),
    ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
    stats: { answered: 0, found: 0 },
    confirmations: 0,
    contests: { open: 0, total: 0 },
    flagged: false,
    authorId,
    createdAt: now,
  };
  await questions().insertOne(doc);
  return toQuestion(doc);
}

/**
 * Enregistre une question modifiée. Une traduction dont le texte n'a pas
 * bougé garde sa date ; une question déjà posée garde son jour.
 */
export async function updateQuestion(id: string, input: DailyQuestionInput): Promise<DailyQuestion | null> {
  const _id = toObjectId(id);
  if (!_id) return null;
  const now = new Date();
  const fields = inputFields(input, now);
  const doc = await questions().findOneAndUpdate(
    { _id },
    input.scheduledFor ? { $set: { ...fields, scheduledFor: input.scheduledFor } } : { $set: fields, $unset: { scheduledFor: "" } },
    { returnDocument: "after" }
  );
  return doc ? toQuestion(doc) : null;
}

export async function setQuestionStatus(id: string, status: DailyQuestion["status"]): Promise<boolean> {
  const _id = toObjectId(id);
  if (!_id) return false;
  const result = await questions().updateOne({ _id }, { $set: { status, updatedAt: new Date() } });
  return result.matchedCount > 0;
}

export async function deleteQuestion(id: string): Promise<boolean> {
  const _id = toObjectId(id);
  if (!_id) return false;
  // Une question déjà posée a des réponses : on la retire, on ne l'efface pas.
  const result = await questions().deleteOne({ _id, usedOn: { $exists: false } });
  return result.deletedCount > 0;
}

export type BankView = "a-relire" | "brouillons" | "pretes" | "posees" | "traductions" | "retirees" | "contestees";

export const BANK_VIEWS: BankView[] = ["a-relire", "brouillons", "pretes", "posees", "traductions", "contestees", "retirees"];

function bankFilter(view: BankView, gameId?: string, search?: string): Filter<QuestionDoc> {
  const filter: Filter<QuestionDoc> = {};
  if (gameId) filter.gameId = gameId;
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ title: pattern }, { situation: pattern }];
  }
  switch (view) {
    case "a-relire":
      return { ...filter, status: "review" };
    case "brouillons":
      return { ...filter, status: "draft" };
    case "pretes":
      return { ...filter, status: "ready", usedOn: { $exists: false } };
    case "posees":
      return { ...filter, usedOn: { $exists: true } };
    case "traductions":
      return { ...filter, status: { $ne: "retired" }, "translations.status": "ai" };
    case "retirees":
      return { ...filter, status: "retired" };
    case "contestees":
      return { ...filter, "contests.total": { $gt: 0 } };
  }
}

function bankSort(view: BankView): { field: string; order: 1 | -1 } {
  switch (view) {
    case "posees":
      return { field: "usedOn", order: -1 };
    case "contestees":
      return { field: "contests.lastAt", order: -1 };
    case "pretes":
      return { field: "createdAt", order: 1 };
    default:
      return { field: "updatedAt", order: -1 };
  }
}

export async function listBank(
  query: { view: BankView; gameId?: string; search?: string; openOnly?: boolean },
  page: { limit: number; after?: PageCursor | null; before?: PageCursor | null }
): Promise<Page<DailyQuestion>> {
  const base = bankFilter(query.view, query.gameId, query.search);
  if (query.view === "contestees" && query.openOnly) Object.assign(base, { "contests.open": { $gt: 0 } });
  const { field, order } = bankSort(query.view);
  const result = await pageOf(questions(), base, field, order, page);
  return { ...result, items: result.items.map(toQuestion) };
}

export async function countBank(gameId?: string): Promise<Record<BankView, number> & { contestsOpen: number }> {
  // Tous les compteurs en un seul parcours des questions du jeu, plutôt qu'une
  // requête par onglet.
  const count = (filter: Filter<QuestionDoc>) => [{ $match: filter }, { $count: "n" }];
  const [row] = await questions()
    .aggregate<Record<string, { n: number }[]>>([
      { $match: gameId ? { gameId } : {} },
      {
        $facet: {
          ...Object.fromEntries(BANK_VIEWS.map((view) => [view, count(bankFilter(view))])),
          contestsOpen: count({ "contests.open": { $gt: 0 } }),
        },
      },
    ])
    .toArray();
  const read = (key: string) => row?.[key]?.[0]?.n ?? 0;
  const views = Object.fromEntries(BANK_VIEWS.map((view) => [view, read(view)])) as Record<BankView, number>;
  return { ...views, contestsOpen: read("contestsOpen") };
}

/** Le compteur du menu de l'admin : questions à relire et questions aux contestations ouvertes. */
export async function countDailyQuizAttention(): Promise<number> {
  return questions().countDocuments({ $or: [{ status: "review" }, { "contests.open": { $gt: 0 } }] });
}

/** Les questions déjà tirées d'un ruling, pour ne pas le convertir deux fois. */
export async function convertedErrataIds(errataIds: string[]): Promise<Set<string>> {
  if (!errataIds.length) return new Set();
  const docs = await questions()
    .find({ "source.kind": "ruling", "source.errataId": { $in: errataIds } }, { projection: { source: 1 } })
    .toArray();
  return new Set(docs.map((doc) => (doc.source.kind === "ruling" ? doc.source.errataId : "")).filter(Boolean));
}

/** Le prochain jour sans question programmée, à partir de `from`. */
export async function nextFreeDay(gameId: string, from: string, addDay: (day: string) => string): Promise<string> {
  const taken = new Set(
    (
      await questions()
        .find({ gameId, status: { $ne: "retired" }, expertOnly: false, scheduledFor: { $gte: from } }, { projection: { scheduledFor: 1 } })
        .toArray()
    ).map((doc) => doc.scheduledFor)
  );
  let day = from;
  for (let i = 0; i < 400 && taken.has(day); i++) day = addDay(day);
  return day;
}

/** Combien de questions prêtes attendent leur tour, par jeu (pour prévenir quand la banque se vide). */
export async function countReadyQueue(gameId: string, expertOnly: boolean): Promise<number> {
  return questions().countDocuments({ gameId, status: "ready", flagged: false, expertOnly, usedOn: { $exists: false } });
}

/* ------------------------------------------------------------------ */
/* Tirage du jour                                                      */
/* ------------------------------------------------------------------ */

export type DaySlot = "questionId" | "expertQuestionId";

/**
 * Réserve la prochaine question pour `day` : d'abord celle programmée ce
 * jour-là, sinon la plus ancienne prête sans date (ou dont la date est passée).
 * La réservation pose `usedOn` d'un seul geste : deux tirages concurrents ne
 * prennent jamais la même.
 */
async function reserveQuestion(gameId: string, day: string, expertOnly: boolean): Promise<QuestionDoc | null> {
  const base: Filter<QuestionDoc> = { gameId, status: "ready", flagged: false, expertOnly, usedOn: { $exists: false } };
  const scheduled = await questions().findOneAndUpdate(
    { ...base, scheduledFor: day },
    { $set: { usedOn: day } },
    { sort: { createdAt: 1, _id: 1 }, returnDocument: "after" }
  );
  if (scheduled) return scheduled;
  return questions().findOneAndUpdate(
    { ...base, $or: [{ scheduledFor: { $exists: false } }, { scheduledFor: { $lt: day } }] },
    { $set: { usedOn: day } },
    { sort: { createdAt: 1, _id: 1 }, returnDocument: "after" }
  );
}

async function fillSlot(doc: DayDoc, slot: DaySlot): Promise<DayDoc> {
  if (doc[slot]) return doc;
  const reserved = await reserveQuestion(doc.gameId, doc.day, slot === "expertQuestionId");
  if (!reserved) return doc;
  const id = reserved._id.toHexString();
  const updated = await days().findOneAndUpdate({ _id: doc._id, [slot]: null }, { $set: { [slot]: id } }, { returnDocument: "after" });
  if (updated) return updated;
  // Un autre tirage a rempli la case entre-temps : la question réservée retourne dans la banque.
  await questions().updateOne({ _id: reserved._id, usedOn: doc.day }, { $unset: { usedOn: "" } });
  return (await days().findOne({ _id: doc._id })) ?? doc;
}

/**
 * Le tirage d'un jeu pour un jour. Seul le jour courant se tire (au premier qui
 * le demande : site, application, cron) ; un jour passé jamais tiré reste vide.
 */
const FILL_RETRY_MS = 5 * 60_000;

/** Une question vient d'être prête : le tirage du jour peut retenter tout de suite. */
export async function clearFillAttempts(gameId: string): Promise<void> {
  await days().updateMany({ gameId, triedAt: { $exists: true } }, { $unset: { triedAt: "" } });
}

export async function getDay(gameId: string, day: string, today: string): Promise<DailyQuizDay> {
  let doc = await days().findOne({ gameId, day });
  // Réserve vide : on ne retente qu'après un délai, pas à chaque affichage.
  const recentlyTried = !!doc?.triedAt && Date.now() - doc.triedAt.getTime() < FILL_RETRY_MS;
  if (day === today && (!doc || !doc.questionId || !doc.expertQuestionId) && !recentlyTried) {
    if (!doc) {
      doc = await days().findOneAndUpdate(
        { gameId, day },
        { $setOnInsert: { gameId, day, questionId: null, expertQuestionId: null, createdAt: new Date() } },
        { upsert: true, returnDocument: "after" }
      );
    }
    if (doc) {
      doc = await fillSlot(doc, "questionId");
      doc = await fillSlot(doc, "expertQuestionId");
      if (doc && (!doc.questionId || !doc.expertQuestionId)) {
        await days().updateOne({ _id: doc._id }, { $set: { triedAt: new Date() } });
      }
    }
  }
  return { gameId, day, questionId: doc?.questionId ?? null, expertQuestionId: doc?.expertQuestionId ?? null };
}

/**
 * Les questions déjà posées d'un jeu, plus récentes d'abord. Les questions
 * réservées à Joutes Expert n'y figurent que pour les abonnés Expert.
 */
export async function listArchive(
  gameId: string,
  { today, includeExpert }: { today: string; includeExpert: boolean },
  page: { limit: number; after?: PageCursor | null; before?: PageCursor | null }
): Promise<Page<DailyQuestion>> {
  const base: Filter<QuestionDoc> = {
    gameId,
    status: { $ne: "retired" },
    usedOn: { $lte: today },
    ...(includeExpert ? {} : { expertOnly: false }),
  };
  const result = await pageOf(questions(), base, "usedOn", -1, page);
  return { ...result, items: result.items.map(toQuestion) };
}

/* ------------------------------------------------------------------ */
/* Réponses et séries                                                  */
/* ------------------------------------------------------------------ */

export async function getAnswer(userId: string, questionId: string): Promise<DailyAnswer | null> {
  const doc = await answers().findOne({ userId, questionId });
  return doc ? toAnswer(doc) : null;
}

export async function getAnswersFor(userId: string, questionIds: string[]): Promise<Map<string, DailyAnswer>> {
  if (!questionIds.length) return new Map();
  const docs = await answers().find({ userId, questionId: { $in: questionIds } }).toArray();
  return new Map(docs.map((doc) => [doc.questionId, toAnswer(doc)]));
}

/** Parmi ces joueurs, ceux qui ont déjà répondu à la question (une requête pour tout un lot). */
export async function usersWhoAnswered(questionId: string, userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const docs = await answers().find({ questionId, userId: { $in: userIds } }, { projection: { userId: 1 } }).toArray();
  return new Set(docs.map((doc) => doc.userId));
}

/** Les séries d'un lot de joueurs pour un jeu. */
export async function getStreaks(userIds: string[], gameId: string): Promise<Map<string, DailyStreak>> {
  if (!userIds.length) return new Map();
  const docs = await streaks().find({ userId: { $in: userIds }, gameId }).toArray();
  return new Map(docs.map(({ _id: _ignored, updatedAt: _updated, ...streak }) => [streak.userId, streak]));
}

export async function getStreak(userId: string, gameId: string): Promise<DailyStreak | null> {
  const doc = await streaks().findOne({ userId, gameId });
  if (!doc) return null;
  const { _id: _ignored, updatedAt: _updated, ...streak } = doc;
  return streak;
}

/**
 * Une question du jour (la gratuite) a-t-elle été posée pour ce jeu strictement
 * entre deux jours ? Un jour vide (réserve épuisée) ou jamais tiré ne compte pas.
 */
export async function questionPostedBetween(gameId: string, after: string, before: string): Promise<boolean> {
  if (!after || after >= before) return false;
  const found = await days().findOne(
    { gameId, day: { $gt: after, $lt: before }, questionId: { $ne: null } },
    { projection: { _id: 1 } }
  );
  return !!found;
}

/** La série affichée aujourd'hui, jours sans question compris. */
export async function currentStreak(streak: DailyStreak | null, today: string): Promise<number> {
  if (!streak) return 0;
  const posted = streakGapToCheck(streak, today) ? await questionPostedBetween(streak.gameId, streak.lastDay, today) : true;
  return liveStreak(streak, today, posted);
}

export async function listStreaks(userId: string): Promise<DailyStreak[]> {
  const docs = await streaks().find({ userId }).toArray();
  return docs.map(({ _id: _ignored, updatedAt: _updated, ...streak }) => streak);
}

/**
 * Vide la case du jour encore occupée par `questionId` et tire aussitôt la
 * suivante. Si un autre appel l'a déjà remplacée, rien ne bouge. Rend la
 * question désormais posée dans cette case, ou `null` si la réserve est vide.
 */
export async function replaceInDay(gameId: string, day: string, questionId: string, slot: DaySlot): Promise<string | null> {
  await days().updateOne({ gameId, day, [slot]: questionId }, { $set: { [slot]: null }, $unset: { triedAt: "" } });
  return (await getDay(gameId, day, day))[slot];
}

/**
 * Efface toutes les réponses à une question et remet ses statistiques à zéro.
 * Les compteurs des joueurs (réponses, bonnes réponses) reculent d'autant ;
 * leur série de jours, elle, ne bouge pas : ils ont bien joué ce jour-là. Rend
 * les joueurs concernés.
 */
export async function cancelAnswers(question: Pick<DailyQuestion, "id" | "gameId">): Promise<string[]> {
  const BATCH = 200;
  const cancelled: string[] = [];
  for (;;) {
    const batch = await answers().find({ questionId: question.id }, { projection: { _id: 1 } }).limit(BATCH).toArray();
    if (!batch.length) break;
    // Une à une : deux retraits simultanés ne décomptent pas deux fois la même réponse.
    const removed = (
      await Promise.all(batch.map((doc) => answers().findOneAndDelete({ _id: doc._id }, { projection: { userId: 1, found: 1 } })))
    ).filter((doc): doc is NonNullable<typeof doc> => doc !== null);
    if (removed.length) {
      await streaks().bulkWrite(
        removed.map((doc) => ({
          updateOne: {
            filter: { userId: doc.userId, gameId: question.gameId },
            update: { $inc: { answered: -1, found: doc.found ? -1 : 0 }, $set: { updatedAt: new Date() } },
          },
        })),
        { ordered: false }
      );
    }
    cancelled.push(...removed.map((doc) => doc.userId));
  }
  await questions().updateOne({ _id: new ObjectId(question.id) }, { $set: { stats: { answered: 0, found: 0 } } });
  return cancelled;
}

export type RecordedAnswer = { answer: DailyAnswer; streak: DailyStreak | null; already: boolean };

/**
 * Enregistre la réponse d'un joueur. Une seule par question : la seconde
 * renvoie la première (`already`), sans rien recompter. Rend `null` si la
 * question a été retirée entre-temps : la réponse n'est pas gardée.
 */
export async function recordAnswer(
  question: DailyQuestion,
  userId: string,
  given: DailyAnswers,
  { day, counted }: { day: string; counted: boolean }
): Promise<RecordedAnswer | null> {
  const grade = gradeDailyQuestion(question, given);
  const doc: AnswerDoc = {
    _id: new ObjectId(),
    userId,
    questionId: question.id,
    gameId: question.gameId,
    answers: given,
    results: grade.results,
    found: grade.found,
    day,
    counted,
    createdAt: new Date(),
  };
  try {
    await answers().insertOne(doc);
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    const existing = await getAnswer(userId, question.id);
    if (!existing) throw error;
    return { answer: existing, streak: await getStreak(userId, question.gameId), already: true };
  }

  const counting = await questions().updateOne(
    { _id: new ObjectId(question.id), status: { $ne: "retired" } },
    { $inc: { "stats.answered": 1, "stats.found": grade.found ? 1 : 0 } }
  );
  if (!counting.matchedCount) {
    // Retirée pendant la réponse, peut-être après l'effacement des autres réponses.
    await answers().deleteOne({ _id: doc._id });
    return null;
  }

  const previous = await getStreak(userId, question.gameId);
  const posted = counted && streakGapToCheck(previous, day) ? await questionPostedBetween(question.gameId, previous!.lastDay, day) : true;
  const next = counted ? nextStreak(previous, day, posted) : null;
  await streaks().updateOne(
    { userId, gameId: question.gameId },
    {
      $set: {
        ...(next ?? (previous ? {} : { current: 0, best: 0, lastDay: "" })),
        updatedAt: new Date(),
      },
      $inc: { answered: 1, found: grade.found ? 1 : 0 },
      $setOnInsert: { userId, gameId: question.gameId },
    },
    { upsert: true }
  );

  return { answer: toAnswer(doc), streak: await getStreak(userId, question.gameId), already: false };
}

/**
 * Recorrige toutes les réponses d'une question après une correction de sa
 * réponse : les statistiques de la question et les compteurs des séries
 * suivent. Rend les joueurs dont le résultat a changé.
 */
export async function regradeQuestion(question: DailyQuestion): Promise<{ changed: { userId: string; found: boolean }[] }> {
  const changed: { userId: string; found: boolean }[] = [];
  const cursor = answers().find({ questionId: question.id });
  const writes: AnyBulkWriteOperation<AnswerDoc>[] = [];
  const streakWrites: AnyBulkWriteOperation<StreakDoc>[] = [];
  for await (const doc of cursor) {
    const grade = gradeDailyQuestion(question, doc.answers);
    if (grade.found !== doc.found || JSON.stringify(grade.results) !== JSON.stringify(doc.results)) {
      writes.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { results: grade.results, found: grade.found } } } });
    }
    if (grade.found !== doc.found) {
      changed.push({ userId: doc.userId, found: grade.found });
      streakWrites.push({
        updateOne: { filter: { userId: doc.userId, gameId: question.gameId }, update: { $inc: { found: grade.found ? 1 : -1 } } },
      });
    }
  }
  if (writes.length) await answers().bulkWrite(writes, { ordered: false });
  if (streakWrites.length) await streaks().bulkWrite(streakWrites, { ordered: false });
  // Recompter après coup plutôt que reprendre les compteurs du parcours : une
  // réponse arrivée pendant la recorrection (son `$inc`) ne se perd pas.
  const [answeredNow, foundNow] = await Promise.all([
    answers().countDocuments({ questionId: question.id }),
    answers().countDocuments({ questionId: question.id, found: true }),
  ]);
  await questions().updateOne({ _id: new ObjectId(question.id) }, { $set: { stats: { answered: answeredNow, found: foundNow } } });
  return { changed };
}

/* ------------------------------------------------------------------ */
/* Confirmations et contestations                                      */
/* ------------------------------------------------------------------ */

export async function getMyReactions(userId: string, questionIds: string[]): Promise<{ confirmed: Set<string>; contested: Set<string> }> {
  if (!questionIds.length) return { confirmed: new Set(), contested: new Set() };
  const [confirmedDocs, contestDocs] = await Promise.all([
    confirmations().find({ userId, questionId: { $in: questionIds } }, { projection: { questionId: 1 } }).toArray(),
    contests().find({ userId, questionId: { $in: questionIds } }, { projection: { questionId: 1 } }).toArray(),
  ]);
  return {
    confirmed: new Set(confirmedDocs.map((doc) => doc.questionId)),
    contested: new Set(contestDocs.map((doc) => doc.questionId)),
  };
}

/** « Je confirme ce ruling » : une fois par joueur. Rend `false` si c'était déjà fait. */
export async function confirmQuestion(userId: string, questionId: string): Promise<boolean> {
  try {
    await confirmations().insertOne({ _id: new ObjectId(), userId, questionId, createdAt: new Date() });
  } catch (error) {
    if (isDuplicate(error)) return false;
    throw error;
  }
  await questions().updateOne({ _id: new ObjectId(questionId) }, { $inc: { confirmations: 1 } });
  return true;
}

/**
 * Conteste la réponse d'une question. Une contestation par joueur et par
 * question ; à la troisième ouverte, la question est mise de côté.
 */
export async function contestQuestion(
  question: DailyQuestion,
  userId: string,
  { reason, proposed }: { reason: string; proposed?: string }
): Promise<{ created: boolean; flagged: boolean }> {
  const now = new Date();
  try {
    await contests().insertOne({
      _id: new ObjectId(),
      questionId: question.id,
      gameId: question.gameId,
      userId,
      reason,
      ...(proposed ? { proposed } : {}),
      status: "open",
      createdAt: now,
    });
  } catch (error) {
    if (isDuplicate(error)) return { created: false, flagged: question.flagged };
    throw error;
  }
  const updated = await questions().findOneAndUpdate(
    { _id: new ObjectId(question.id) },
    { $inc: { "contests.open": 1, "contests.total": 1 }, $set: { "contests.lastAt": now } },
    { returnDocument: "after" }
  );
  let flagged = updated?.flagged ?? false;
  if (updated && !flagged && (updated.contests?.open ?? 0) >= FLAG_THRESHOLD) {
    await questions().updateOne({ _id: updated._id }, { $set: { flagged: true } });
    flagged = true;
  }
  return { created: true, flagged };
}

export async function listContests(
  questionId: string,
  status: DailyContestStatus | "all",
  page: { limit: number; after?: PageCursor | null; before?: PageCursor | null }
): Promise<Page<DailyContest & { note?: string }>> {
  const base: Filter<ContestDoc> = { questionId, ...(status === "all" ? {} : { status }) };
  const result = await pageOf(contests(), base, "createdAt", -1, page);
  return { ...result, items: result.items.map(toContest) };
}

export async function countContestsByStatus(questionId: string): Promise<Record<DailyContestStatus, number>> {
  const rows = await contests()
    .aggregate<{ _id: DailyContestStatus; n: number }>([{ $match: { questionId } }, { $group: { _id: "$status", n: { $sum: 1 } } }])
    .toArray();
  const counts: Record<DailyContestStatus, number> = { open: 0, upheld: 0, rejected: 0 };
  for (const row of rows) counts[row._id] = row.n;
  return counts;
}

/**
 * Clôt les contestations ouvertes d'une question : retenues (la réponse est
 * corrigée ou la question retirée) ou rejetées (le ruling est maintenu). Rend
 * les auteurs concernés.
 */
export async function closeContests(
  questionId: string,
  outcome: "upheld" | "rejected",
  { by, note }: { by: string; note?: string }
): Promise<string[]> {
  const open = await contests().find({ questionId, status: "open" }, { projection: { _id: 1 } }).toArray();
  const decidedAt = new Date();
  // Une à une, et seulement si elle est encore ouverte : deux décisions
  // simultanées ne récompensent pas deux fois, et une contestation arrivée
  // pendant la décision reste ouverte pour la suivante.
  const closed = await Promise.all(
    open.map((doc) =>
      contests().findOneAndUpdate(
        { _id: doc._id, status: "open" },
        { $set: { status: outcome, decidedAt, decidedBy: by, ...(note ? { note } : {}) } },
        { projection: { userId: 1 } }
      )
    )
  );
  const stillOpen = await contests().countDocuments({ questionId, status: "open" });
  await questions().updateOne(
    { _id: new ObjectId(questionId) },
    { $set: { "contests.open": stillOpen, ...(stillOpen === 0 ? { flagged: false } : {}), updatedAt: decidedAt } }
  );
  return closed.filter((doc): doc is NonNullable<typeof doc> => doc !== null).map((doc) => doc.userId);
}

/** Les joueurs qui ont répondu à une question (pour les prévenir d'une correction). */
export async function answerersOf(questionId: string): Promise<string[]> {
  return (await answers().find({ questionId }, { projection: { userId: 1 } }).toArray()).map((doc) => doc.userId);
}

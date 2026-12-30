import { DateTime } from "luxon";
import { ObjectId, type Db } from "mongodb";
import { expect, seedGame, test } from "./fixtures";

const today = () => DateTime.now().setZone("Europe/Paris").toISODate()!;

async function seedQuestion(db: Db, gameId: string, title: string, order: number, extra: Record<string, unknown> = {}) {
  const _id = new ObjectId();
  const createdAt = new Date(Date.UTC(2026, 0, order));
  await db.collection("dailyQuestions").insertOne({
    _id,
    gameId,
    status: "ready",
    source: { kind: "manual" },
    title,
    situation: `Situation de ${title}`,
    parts: [{ id: "p", type: "boolean", prompt: "Le coup est-il permis ?", correctBoolean: true }],
    explanation: "Parce que.",
    ruleRefs: [],
    difficulty: 1,
    expertOnly: false,
    originalLang: "fr",
    translations: [],
    stats: { answered: 0, found: 0 },
    confirmations: 0,
    contests: { open: 0, total: 0 },
    flagged: false,
    authorId: "e2e",
    createdAt,
    updatedAt: createdAt,
    ...extra,
  });
  return _id.toString();
}

test("retirer la question du jour annule les réponses et en pose une autre", async ({ page, db, newPlayer, browseAs }) => {
  const [admin, right, wrong] = [await newPlayer("admin@e2e.test"), await newPlayer("juste"), await newPlayer("faux")];
  const game = await seedGame(db);
  await db.collection("games").updateOne({ _id: new ObjectId(game.id) }, { $set: { features: { quizz: true } } });
  const [first, second] = [await seedQuestion(db, game.id, "Question fautive", 1), await seedQuestion(db, game.id, "Question suivante", 2)];
  // La série de ce joueur remonte à hier : elle doit survivre au retrait.
  const yesterday = DateTime.fromISO(today()).minus({ days: 1 }).toISODate();
  await db.collection("dailyQuizStreaks").insertOne({ userId: right.id, gameId: game.id, current: 4, best: 6, lastDay: yesterday, answered: 9, found: 5, updatedAt: new Date() });

  const read = async (client: typeof right.request) => (await client.get(`/api/games/${game.id}/daily-quiz`)).json();
  const answer = (client: typeof right.request, id: string, value: boolean) => client.post(`/api/daily-quiz/questions/${id}/answer`, { data: { answers: { p: value } } });
  expect((await read(right.request)).question.id).toBe(first);
  expect((await answer(right.request, first, true)).ok()).toBe(true);
  expect((await answer(wrong.request, first, false)).ok()).toBe(true);
  expect((await wrong.request.post(`/api/daily-quiz/questions/${first}/contest`, { data: { reason: "La règle dit le contraire." } })).ok()).toBe(true);
  expect((await read(right.request)).streak).toMatchObject({ current: 5, answered: 10, found: 6 });

  await browseAs(page, admin);
  await page.goto(`/admin/quiz-du-jour?jeu=${game.slug}`);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Retirer et remplacer" }).click();
  await expect(page.getByText("2 réponses annulées, remplacée par « Question suivante »")).toBeVisible();

  // Les réponses partent, la série reste, la suivante est posée et se joue.
  expect(await db.collection("dailyQuestionAnswers").countDocuments({ questionId: first })).toBe(0);
  expect(await db.collection("dailyQuestions").findOne({ _id: new ObjectId(first) })).toMatchObject({ status: "retired", stats: { answered: 0, found: 0 }, contests: { open: 0 } });
  const after = await read(right.request);
  expect(after.question).toMatchObject({ id: second });
  expect(after.question.mine).toBeFalsy();
  expect(after.streak).toMatchObject({ current: 5, answered: 9, found: 5 });
  expect((await answer(right.request, first, true)).status()).toBe(404);
  expect((await answer(right.request, second, true)).ok()).toBe(true);
  expect((await read(right.request)).streak).toMatchObject({ current: 5, answered: 10, found: 6 });

  // Chacun est prévenu, et l'auteur de la contestation l'est de sa récompense.
  const notified = await db.collection("notifications").find({ userId: { $in: [right.id, wrong.id] } }).toArray();
  expect(notified.map((entry) => entry.title)).toEqual(["Question retirée : Question fautive", "Question retirée : Question fautive"]);
  expect(notified.find((entry) => entry.userId === wrong.id)?.description).toContain("contestation est retenue");

  // Réserve vide : la journée reste sans question, la série tient toujours.
  await page.goto(`/admin/quiz-du-jour/${second}`);
  await page.getByRole("button", { name: "Retirer et remplacer" }).click();
  await expect(page.getByText("1 réponse annulée, aucune question prête")).toBeVisible();
  const empty = await read(right.request);
  expect(empty.question).toBeNull();
  expect(empty.streak).toMatchObject({ current: 5, answered: 9, found: 5 });
});

test("retirer une question passée garde ses réponses", async ({ page, db, newPlayer, browseAs }) => {
  const [admin, player] = [await newPlayer("admin@e2e.test"), await newPlayer("joueuse")];
  const game = await seedGame(db);
  await db.collection("games").updateOne({ _id: new ObjectId(game.id) }, { $set: { features: { quizz: true } } });
  const past = await seedQuestion(db, game.id, "Question d'hier", 1, { usedOn: "2026-01-02" });
  const current = await seedQuestion(db, game.id, "Question d'aujourd'hui", 2);
  expect((await player.request.post(`/api/daily-quiz/questions/${past}/answer`, { data: { answers: { p: true } } })).ok()).toBe(true);
  await player.request.get(`/api/games/${game.id}/daily-quiz`);

  await browseAs(page, admin);
  await page.goto(`/admin/quiz-du-jour/${past}`);
  await expect(page.getByRole("button", { name: "Retirer et remplacer" })).toHaveCount(0);
  await page.getByRole("button", { name: "Retirer", exact: true }).click();
  await expect(page.getByText("Question retirée", { exact: true })).toBeVisible();
  expect(await db.collection("dailyQuestionAnswers").countDocuments({ questionId: past })).toBe(1);
  expect((await (await player.request.get(`/api/games/${game.id}/daily-quiz`)).json()).question.id).toBe(current);
});

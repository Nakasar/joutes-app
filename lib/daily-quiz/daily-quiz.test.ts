import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, dayOf, liveStreak, nextStreak } from "@/lib/daily-quiz/days";
import { cleanAnswers, gradeDailyQuestion, isPartCorrect } from "@/lib/daily-quiz/grade";
import { toQuestionView } from "@/lib/daily-quiz/view";
import type { DailyPart, DailyQuestion } from "@/lib/daily-quiz/types";

/** Exécution : `npm run test`. */

describe("jours du quiz du jour", () => {
  it("change de jour à minuit, heure de Paris", () => {
    // 23 h 30 UTC le 15 décembre = 0 h 30 le 16 à Paris (hiver, UTC+1).
    assert.equal(dayOf(new Date("2026-12-15T23:30:00Z")), "2026-12-16");
    assert.equal(dayOf(new Date("2026-12-15T22:59:00Z")), "2026-12-15");
    // Été : UTC+2.
    assert.equal(dayOf(new Date("2026-07-01T22:30:00Z")), "2026-07-02");
  });

  it("ajoute des jours sans se tromper de mois", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  });
});

describe("série", () => {
  it("commence à 1, s'allonge le lendemain et retombe à 1 après un trou", () => {
    let streak = nextStreak(null, "2026-12-10");
    assert.deepEqual(streak, { current: 1, best: 1, lastDay: "2026-12-10" });
    streak = nextStreak(streak, "2026-12-11");
    assert.equal(streak.current, 2);
    streak = nextStreak(streak, "2026-12-11");
    assert.equal(streak.current, 2, "deux réponses le même jour ne comptent qu'une fois");
    streak = nextStreak(streak, "2026-12-13");
    assert.deepEqual(streak, { current: 1, best: 2, lastDay: "2026-12-13" });
  });

  it("s'affiche tant qu'on peut encore la prolonger", () => {
    const streak = { current: 4, lastDay: "2026-12-14" };
    assert.equal(liveStreak(streak, "2026-12-14"), 4);
    assert.equal(liveStreak(streak, "2026-12-15"), 4);
    assert.equal(liveStreak(streak, "2026-12-16"), 0);
    assert.equal(liveStreak(null, "2026-12-16"), 0);
  });

  it("tient et continue après des jours sans question (réserve épuisée)", () => {
    const streak = { current: 4, best: 4, lastDay: "2026-12-14" };
    assert.equal(liveStreak(streak, "2026-12-17", false), 4);
    assert.equal(nextStreak(streak, "2026-12-17", false).current, 5);
    assert.equal(nextStreak(streak, "2026-12-17", true).current, 1);
    assert.equal(nextStreak(null, "2026-12-17", false).current, 1);
  });
});

const part = (fields: Partial<DailyPart> & Pick<DailyPart, "type">): DailyPart => ({ id: "p", prompt: "?", ...fields });

describe("correction", () => {
  it("corrige chaque forme de réponse", () => {
    assert.equal(isPartCorrect(part({ type: "single", correctOptionIds: ["a"] }), "a"), true);
    assert.equal(isPartCorrect(part({ type: "single", correctOptionIds: ["a"] }), "b"), false);
    assert.equal(isPartCorrect(part({ type: "multiple", correctOptionIds: ["a", "b"] }), ["b", "a"]), true);
    assert.equal(isPartCorrect(part({ type: "multiple", correctOptionIds: ["a", "b"] }), ["a"]), false);
    assert.equal(isPartCorrect(part({ type: "multiple", correctOptionIds: [] }), []), false);
    assert.equal(isPartCorrect(part({ type: "boolean", correctBoolean: false }), false), true);
    assert.equal(isPartCorrect(part({ type: "boolean", correctBoolean: false }), undefined), false);
    assert.equal(isPartCorrect(part({ type: "number", correctNumber: 3 }), "3"), true);
    assert.equal(isPartCorrect(part({ type: "number", correctNumber: 1.5 }), "1,5"), true);
    assert.equal(isPartCorrect(part({ type: "text", correctText: "Défausse|cimetière" }), "  defausse "), true);
    assert.equal(isPartCorrect(part({ type: "text", correctText: "Défausse|cimetière" }), "Cimetière"), true);
    assert.equal(isPartCorrect(part({ type: "card", correctCardIds: ["c1", "c1-fr"] }), "c1-fr"), true);
    assert.equal(isPartCorrect(part({ type: "card", correctCardIds: ["c1"] }), "c2"), false);
  });

  it("ne trouve la situation que si tout est juste", () => {
    const question = {
      parts: [part({ id: "a", type: "boolean", correctBoolean: true }), part({ id: "b", type: "number", correctNumber: 2 })],
    };
    assert.equal(gradeDailyQuestion(question, { a: true, b: 2 }).found, true);
    const partial = gradeDailyQuestion(question, { a: true, b: 3 });
    assert.equal(partial.found, false);
    assert.deepEqual(partial.results, { a: true, b: false });
    assert.equal(gradeDailyQuestion({ parts: [] }, {}).found, false);
  });

  it("accepte une réponse texte dans la langue d'une traduction", () => {
    const question = {
      parts: [part({ id: "a", type: "text", correctText: "Défausse" })],
      translations: [
        { lang: "en" as const, status: "ai" as const, title: "", situation: "", explanation: "", updatedAt: new Date(), parts: { a: { correctText: "Trash|discard" } } },
      ],
    };
    assert.equal(gradeDailyQuestion(question, { a: "discard" }).found, true);
    assert.equal(gradeDailyQuestion(question, { a: "défausse" }).found, true);
    assert.equal(gradeDailyQuestion(question, { a: "deck" }).found, false);
  });

  it("écarte les réponses étrangères ou mal formées", () => {
    const question = { parts: [part({ id: "a", type: "boolean" }), part({ id: "b", type: "multiple" })] };
    assert.deepEqual(cleanAnswers(question, { a: "true", b: "x", z: 1 }), { a: true });
  });
});

describe("vue joueur", () => {
  const question: DailyQuestion = {
    id: "q1",
    gameId: "g",
    status: "ready",
    source: { kind: "manual" },
    title: "Title",
    situation: "Situation",
    parts: [{ id: "a", type: "single", prompt: "Q?", options: [{ id: "x", text: "X" }, { id: "y", text: "Y" }], correctOptionIds: ["x"] }],
    explanation: "Because",
    ruleRefs: ["CR 1"],
    difficulty: 2,
    expertOnly: false,
    originalLang: "en",
    translations: [
      { lang: "fr", status: "ai", title: "Titre", situation: "Situation FR", explanation: "Parce que", parts: { a: { prompt: "Q FR ?", options: { x: "X FR" } } }, updatedAt: new Date() },
    ],
    stats: { answered: 0, found: 0 },
    confirmations: 0,
    contests: { open: 0, total: 0 },
    flagged: false,
    authorId: "u",
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it("ne dévoile pas la réponse avant d'avoir répondu", () => {
    const view = toQuestionView(question, "fr", null);
    assert.equal(view.reveal, undefined);
    assert.equal(JSON.stringify(view).includes("correct"), false);
    assert.equal(view.title, "Titre");
    assert.equal(view.machineTranslated, true);
    assert.deepEqual(view.parts[0].options, [{ id: "x", text: "X FR" }, { id: "y", text: "Y" }]);
  });

  it("dévoile l'explication une fois la réponse donnée", () => {
    const answer = { id: "r", userId: "u", questionId: "q1", gameId: "g", answers: { a: "y" }, results: { a: false }, found: false, day: "2026-12-15", counted: true, createdAt: new Date() };
    const view = toQuestionView(question, "de", { answer, confirmed: false, contested: false });
    assert.equal(view.lang, "en");
    assert.deepEqual(view.reveal?.corrections.a, { correctOptionIds: ["x"] });
    assert.equal(view.mine?.found, false);
  });
});

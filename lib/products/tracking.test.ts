import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  communityStats,
  isEmptyTracking,
  playLog,
  statusAfterPlay,
  statusFromParts,
  trackingKey,
  trimmedMean,
  type CommunitySource,
  type Tracking,
} from "./tracking.ts";
import { formatRange, readEditorInfo, readRange } from "./editor-info.ts";
import { formatPlayDuration, fromMinutes, toMinutes } from "./play-format.ts";
import { playInputSchema, trackingPatchSchema } from "../schemas/product-tracking.schema.ts";
import { cardAttributeKeySchema } from "../schemas/card.schema.ts";
import { EDITOR_INFO_ATTRIBUTES } from "../constants/rpg-products.ts";
import { editorInfoAttributes, editorInfoDraft } from "./editor-info-form.ts";

const finished = (extra: Partial<CommunitySource["plays"][number]> = {}) => ({
  role: "player" as const,
  outcome: "finished" as const,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

describe("trackingKey", () => {
  it("suit le titre commun à la VF et à la VO", () => {
    assert.equal(trackingKey("ESCTH11FR", { work: "CTH11" }), "CTH11");
  });
  it("retombe sur l'identifiant du produit sans titre commun", () => {
    assert.equal(trackingKey("one-shot", {}), "one-shot");
  });
});

describe("statusAfterPlay", () => {
  it("une partie terminée rend le titre joué", () => {
    assert.equal(statusAfterPlay(undefined, "finished"), "done");
    assert.equal(statusAfterPlay("abandoned", "finished"), "done");
  });
  it("une partie en cours met le titre en cours", () => {
    assert.equal(statusAfterPlay("toPlay", "inProgress"), "inProgress");
  });
  it("une partie abandonnée ne défait pas un titre joué", () => {
    assert.equal(statusAfterPlay("done", "abandoned"), "done");
    assert.equal(statusAfterPlay("inProgress", "abandoned"), "abandoned");
  });
});

describe("statusFromParts", () => {
  const scenarios = ["A", "B", "C"];
  it("un recueil tout coché est joué", () => {
    assert.equal(statusFromParts("inProgress", ["A", "B", "C"], scenarios), "done");
  });
  it("un recueil entamé est en cours", () => {
    assert.equal(statusFromParts(undefined, ["B"], scenarios), "inProgress");
  });
  it("décocher le dernier scénario d'un recueil joué le remet en cours", () => {
    assert.equal(statusFromParts("done", [], scenarios), "inProgress");
  });
  it("ne touche à rien sans liste de scénarios", () => {
    assert.equal(statusFromParts("toPlay", ["A"], []), "toPlay");
  });
});

describe("trimmedMean", () => {
  it("écarte les valeurs extrêmes à partir de dix valeurs", () => {
    const values = [10, 10, 10, 10, 10, 10, 10, 10, 10, 12_000];
    assert.equal(trimmedMean(values), 10);
  });
  it("ne coupe rien sous dix valeurs", () => {
    assert.equal(trimmedMean([2, 4, 6]), 4);
  });
  it("ne dit rien sans valeur", () => {
    assert.equal(trimmedMean([]), undefined);
  });
});

describe("communityStats", () => {
  it("se tait sous trois parties et trois avis", () => {
    const stats = communityStats([
      { userId: "a", plays: [finished({ minutes: 600, rating: 5 })] },
      { userId: "b", plays: [finished({ minutes: 700, rating: 4 })] },
    ]);
    assert.equal(stats.members, 2);
    assert.equal(stats.minutes, undefined);
    assert.equal(stats.rating, undefined);
    assert.deepEqual(stats.tags, []);
  });

  it("compte un membre une fois et ne lui donne qu'une voix, la dernière", () => {
    const stats = communityStats([
      {
        userId: "mj",
        plays: [
          finished({ role: "gm", rating: 1, tags: ["tooLong"], endedAt: "2025-01-01" }),
          finished({ role: "gm", rating: 5, tags: ["replay"], endedAt: "2026-03-01" }),
        ],
      },
      { userId: "b", plays: [finished({ rating: 4, tags: ["replay", "atmosphere"] })] },
      { userId: "c", status: "done", plays: [finished({ rating: 3, tags: ["atmosphere"] })] },
    ]);
    assert.equal(stats.members, 3);
    assert.equal(stats.gms, 1);
    assert.equal(stats.plays, 4);
    assert.equal(stats.reviews, 3);
    assert.equal(stats.rating, 4);
    assert.deepEqual(stats.tags, [
      { tag: "replay", count: 2 },
      { tag: "atmosphere", count: 2 },
    ]);
  });

  it("moyenne les durées des seules parties terminées", () => {
    const stats = communityStats([
      { userId: "a", plays: [finished({ sessions: 3, minutes: 600 })] },
      { userId: "b", plays: [finished({ sessions: 2, minutes: 480 }), { ...finished({ minutes: 9000 }), outcome: "abandoned" }] },
      { userId: "c", plays: [finished({ sessions: 4, minutes: 720 })] },
    ]);
    assert.equal(stats.sessions, 3);
    assert.equal(stats.minutes, 600);
  });

  it("compte un statut « Joué » sans partie comme un membre", () => {
    assert.equal(communityStats([{ userId: "a", status: "done", plays: [] }]).members, 1);
  });
});

describe("playLog", () => {
  const works = [
    { key: "farce", adventure: true },
    { key: "yig", adventure: true },
    { key: "core", adventure: false },
  ];
  const tracking = (key: string, extra: Partial<Tracking>): Tracking => ({ key, parts: [], plays: [], ...extra });

  it("compte les aventures jouées, les livres lus et le temps de jeu", () => {
    const log = playLog(works, [
      tracking("farce", {
        status: "done",
        plays: [
          { id: "1", role: "gm", outcome: "finished", minutes: 660, sessions: 3, createdAt: "x" },
          { id: "2", role: "player", outcome: "finished", minutes: 480, sessions: 2, createdAt: "x" },
        ],
      }),
      tracking("yig", { status: "inProgress" }),
      tracking("core", { status: "done" }),
      tracking("gone", { status: "done" }),
    ]);
    assert.deepEqual(log, {
      adventuresTotal: 2,
      adventuresPlayed: 1,
      adventuresInProgress: 1,
      gmAdventures: 1,
      gmPlays: 1,
      minutes: 1140,
      sessions: 5,
      booksTotal: 1,
      booksRead: 1,
    });
  });
});

describe("isEmptyTracking", () => {
  it("un suivi sans statut, notes, cases ni parties ne dit plus rien", () => {
    assert.equal(isEmptyTracking({ parts: [], plays: [] }), true);
    assert.equal(isEmptyTracking({ parts: [], plays: [], notes: "x" }), false);
  });
});

describe("schémas du suivi", () => {
  it("refuse une fin avant le début", () => {
    const result = playInputSchema.safeParse({
      role: "player",
      outcome: "finished",
      startedAt: "2026-03-12",
      endedAt: "2026-03-01",
    });
    assert.equal(result.success, false);
  });
  it("refuse un avis sur une partie en cours", () => {
    assert.equal(playInputSchema.safeParse({ role: "gm", outcome: "inProgress", rating: 4 }).success, false);
  });
  it("accepte une partie complète", () => {
    const result = playInputSchema.safeParse({
      role: "gm",
      outcome: "finished",
      with: "Groupe du jeudi",
      sessions: 3,
      minutes: 660,
      players: 4,
      rating: 5,
      tags: ["replay", "atmosphere"],
    });
    assert.equal(result.success, true);
  });
  it("refuse une étiquette inconnue et un champ inconnu", () => {
    assert.equal(playInputSchema.safeParse({ role: "gm", outcome: "finished", tags: ["génial"] }).success, false);
    assert.equal(trackingPatchSchema.safeParse({ status: "done", userId: "x" }).success, false);
  });
});

describe("infos de l'éditeur", () => {
  it("relit les fourchettes, dans l'ordre même saisies à l'envers", () => {
    assert.deepEqual(readRange({ a: 3, b: 2 }, "a", "b"), { min: 2, max: 3 });
    assert.deepEqual(readRange({ a: 4 }, "a", "b"), { min: 4 });
    assert.equal(readRange({ a: "4" }, "a", "b"), undefined);
  });

  it("formate une fourchette et une valeur fixe", () => {
    assert.equal(formatRange({ min: 2, max: 3 }), "2–3");
    assert.equal(formatRange({ min: 2.5 }), "2,5");
  });

  it("relit thèmes et scénarios en liste, même saisis seuls", () => {
    const info = readEditorInfo({ themes: ["Enquête", " "], scenarios: "Fièvre de l'or", level: "Confirmé" });
    assert.deepEqual(info.themes, ["Enquête"]);
    assert.deepEqual(info.scenarios, ["Fièvre de l'or"]);
    assert.equal(info.level, "Confirmé");
  });

  it("n'emploie que des clés que le formulaire accepte", () => {
    for (const key of EDITOR_INFO_ATTRIBUTES) {
      assert.equal(cardAttributeKeySchema.safeParse(key).success, true, key);
    }
  });
});

describe("durées de jeu", () => {
  it("se lisent en heures et minutes", () => {
    assert.equal(formatPlayDuration(720), "12 h");
    assert.equal(formatPlayDuration(220), "3 h 40");
    assert.equal(formatPlayDuration(45), "45 min");
    assert.equal(toMinutes("3,5", ""), 210);
    assert.equal(toMinutes("", ""), undefined);
    assert.deepEqual(fromMinutes(220), { hours: "3", minutes: "40" });
  });
});

describe("saisie des infos de l'éditeur", () => {
  it("écrit une valeur fixe sur ses deux bornes, et ne la montre qu'une fois", () => {
    const attrs = editorInfoAttributes({ sessionsMin: "2", hoursMax: "4,5", playersMin: "3", playersMax: "5" });
    assert.deepEqual(
      { s: [attrs.sessionsMin, attrs.sessionsMax], h: [attrs.hoursMin, attrs.hoursMax], p: [attrs.playersMin, attrs.playersMax] },
      { s: [2, 2], h: [4.5, 4.5], p: [3, 5] },
    );
    const draft = editorInfoDraft(attrs, ["sessionsMin", "sessionsMax", "playersMin", "playersMax"]);
    assert.deepEqual(draft, { sessionsMin: "2", playersMin: "3", playersMax: "5" });
  });
  it("lit les scénarios un par ligne et les thèmes séparés par des virgules", () => {
    const attrs = editorInfoAttributes({ scenarios: "A\n\n B ", themes: "Enquête, , Horreur" });
    assert.deepEqual(attrs.scenarios, ["A", "B"]);
    assert.deepEqual(attrs.themes, ["Enquête", "Horreur"]);
  });
});

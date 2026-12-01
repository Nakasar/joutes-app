import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Achievement, UserAchievement } from "@/lib/types/Achievement";
import { buildBoard, showcaseOf } from "./board";
import { earnedFrom, isEvaluable } from "./evaluate";
import {
  ACHIEVEMENT_METRIC_KEYS,
  BUILTIN_ACHIEVEMENTS,
  LEGACY_ACHIEVEMENTS,
  defaultTiers,
  metricDefinition,
} from "./metrics-catalog";
import { isAchievementFamily, nextTier, normalizeTiers, progressTo, ranksReached, seasonWindow } from "./model";

/**
 * Les règles des succès qui se vérifient sans base : paliers, saisons, ce
 * qu'une lecture fait gagner, et ce que chaque lecteur voit du tableau.
 *
 * Exécution : `npm run test`.
 */

describe("paliers", () => {
  it("trie et accepte une série propre", () => {
    const tiers = normalizeTiers([
      { rank: "silver", threshold: 100, points: 15 },
      { rank: "bronze", threshold: 1, points: 5 },
    ]);
    assert.deepEqual(tiers?.map((tier) => tier.rank), ["bronze", "silver"]);
  });

  it("refuse des seuils qui ne montent pas, un rang en double ou une série vide", () => {
    assert.equal(normalizeTiers([]), null);
    assert.equal(normalizeTiers([{ rank: "bronze", threshold: 10, points: 5 }, { rank: "silver", threshold: 10, points: 15 }]), null);
    assert.equal(normalizeTiers([{ rank: "bronze", threshold: 1, points: 5 }, { rank: "bronze", threshold: 2, points: 5 }]), null);
    assert.equal(normalizeTiers([{ rank: "bronze", threshold: 0, points: 5 }]), null);
  });

  it("dit les rangs atteints et le prochain", () => {
    const tiers = defaultTiers([1, 100, 1000]);
    assert.deepEqual(ranksReached(150, tiers).map((tier) => tier.rank), ["bronze", "silver"]);
    assert.equal(nextTier(150, tiers)?.rank, "gold");
    assert.equal(nextTier(5000, tiers), null);
    assert.equal(progressTo(870, tiers[2]), 0.87);
    assert.equal(progressTo(10, null), 1);
  });
});

describe("saisons", () => {
  const halloween = { month: 10, fromDay: 1, toDay: 31 };

  it("ouvre la saison à Paris, pas en UTC", () => {
    // 30 septembre 23 h 30 UTC = 1er octobre 1 h 30 à Paris.
    assert.equal(seasonWindow(halloween, new Date("2026-09-30T23:30:00Z"))?.year, 2026);
    assert.equal(seasonWindow(halloween, new Date("2026-09-30T21:00:00Z")), null);
  });

  it("est fermée hors du mois", () => {
    assert.equal(seasonWindow(halloween, new Date("2026-12-01T12:00:00Z")), null);
  });
});

describe("catalogue", () => {
  it("livre des succès valides, à clé unique", () => {
    const keys = new Set<string>();
    for (const builtin of BUILTIN_ACHIEVEMENTS) {
      assert.ok(!keys.has(builtin.key), builtin.key);
      keys.add(builtin.key);
      assert.ok(ACHIEVEMENT_METRIC_KEYS.includes(builtin.metric), builtin.key);
      assert.ok(isAchievementFamily(builtin.family), builtin.key);
      assert.deepEqual(normalizeTiers(builtin.tiers), builtin.tiers, builtin.key);
      if (metricDefinition(builtin.metric).seasonal) assert.ok(builtin.season, builtin.key);
    }
  });

  it("migre les 13 succès d'avant la refonte vers des clés distinctes", () => {
    const legacy = Object.values(LEGACY_ACHIEVEMENTS);
    assert.equal(legacy.length, 13);
    assert.equal(new Set(legacy.map((entry) => entry.key)).size, 13);
  });
});

const collector: Achievement = {
  id: "a1",
  key: "collection.cards",
  name: "Collectionneur",
  description: "",
  points: 5,
  family: "collection",
  mode: "auto",
  metric: "collection.cards",
  tiers: defaultTiers([1, 100, 1000]),
};

const playset: Achievement = {
  id: "a2",
  key: "collection.playset",
  name: "Play Set",
  description: "",
  points: 40,
  family: "collection",
  mode: "auto",
  metric: "collection.playset",
  tiers: defaultTiers([1], "gold"),
};

describe("ce qu'une lecture fait gagner", () => {
  it("donne chaque palier passé", () => {
    assert.deepEqual(earnedFrom(collector, [{ value: 150 }]).map((earned) => earned.rank), ["bronze", "silver"]);
  });

  it("ne donne une complétion que quand tout est possédé, par périmètre", () => {
    const earned = earnedFrom(playset, [
      { value: 221, target: 221, scope: "riftbound:OGN", scopeLabel: "OGN" },
      { value: 207, target: 221, scope: "riftbound:SFD", scopeLabel: "SFD" },
    ]);
    assert.deepEqual(earned.map((entry) => [entry.rank, entry.scope]), [["gold", "riftbound:OGN"]]);
  });

  it("met l'année en périmètre d'un succès de saison", () => {
    const season: Achievement = { ...collector, id: "a3", metric: "events.season", tiers: defaultTiers([3], "gold"), season: { month: 10, fromDay: 1, toDay: 31 } };
    assert.deepEqual(earnedFrom(season, [{ value: 3 }], 2026).map((entry) => entry.scope), ["2026"]);
  });

  it("n'évalue ni un succès manuel ni un succès retiré", () => {
    assert.equal(isEvaluable({ ...collector, mode: "manual" }), false);
    assert.equal(isEvaluable({ ...collector, retired: true }), false);
    assert.equal(earnedFrom({ ...collector, retired: true }, [{ value: 5000 }]).length, 0);
  });
});

describe("tableau des succès", () => {
  const hidden: Achievement = { id: "h1", name: "Chasseur de bugs", description: "Trouver un bug.", points: 15, isHidden: true, mode: "manual", rank: "silver", family: "joutes" };
  const legacy: Achievement = { id: "l1", name: "Profil complet", description: "", points: 10, mode: "manual", category: "Joutes" };
  const unlock = (achievementId: string, extra: Partial<UserAchievement> = {}): UserAchievement => ({
    id: `${achievementId}-${extra.rank ?? "x"}-${extra.scope ?? ""}`,
    userId: "u1",
    achievementId,
    unlockedAt: new Date("2026-11-20T10:00:00Z"),
    ...extra,
  });
  const base = {
    achievements: [collector, playset, hidden, legacy],
    holders: new Map([["a1|bronze", 50], ["a2|gold", 5], ["l1|bronze", 20]]),
    accounts: 100,
    now: new Date("2026-12-01T12:00:00Z"),
  };

  it("montre au joueur ses succès cachés en secret, sans nom", () => {
    const board = buildBoard({ ...base, unlocks: [], progress: [], viewer: "owner" });
    const secret = board.entries.find((entry) => entry.id === "h1");
    assert.equal(secret?.secret, true);
    assert.equal(secret?.name, "");
    assert.equal(secret?.description, "");
  });

  it("ne montre à un visiteur que ce qui est gagné", () => {
    const board = buildBoard({ ...base, unlocks: [unlock("a1", { rank: "bronze", points: 5 })], progress: [], viewer: "visitor" });
    assert.deepEqual(board.entries.map((entry) => entry.id), ["a1"]);
    assert.equal(board.nearby.length, 0);
    assert.equal(board.entries[0].progress, null);
  });

  it("additionne la Renommée de chaque déblocage, points figés ou repris du succès", () => {
    const board = buildBoard({
      ...base,
      unlocks: [
        unlock("a1", { rank: "bronze", points: 5 }),
        unlock("a1", { rank: "silver", points: 15 }),
        unlock("a2", { rank: "gold", points: 40, scope: "riftbound:OGN", scopeLabel: "OGN" }),
        unlock("a2", { rank: "gold", points: 40, scope: "riftbound:SFD", scopeLabel: "SFD" }),
        unlock("l1"),
      ],
      progress: [],
      viewer: "owner",
    });
    assert.equal(board.renown, 5 + 15 + 40 + 40 + 10);
    assert.equal(board.rankCounts.gold, 2);
    assert.equal(board.rankCounts.bronze, 2);
    const ps = board.entries.find((entry) => entry.id === "a2")!;
    assert.equal(ps.scopes.length, 2);
    assert.equal(ps.topRank, "gold");
    assert.equal(ps.rarity, 0.05);
  });

  it("vise le prochain palier pas encore gagné, et le périmètre le plus avancé", () => {
    const board = buildBoard({
      ...base,
      unlocks: [unlock("a1", { rank: "bronze", points: 5 })],
      progress: [
        { metric: "collection.cards", value: 87 },
        { metric: "collection.playset", scope: "riftbound:SFD", scopeLabel: "SFD", value: 207, target: 221 },
        { metric: "collection.playset", scope: "riftbound:UNL", scopeLabel: "UNL", value: 10, target: 200 },
      ],
      viewer: "owner",
    });
    const cards = board.entries.find((entry) => entry.id === "a1")!;
    assert.deepEqual(cards.progress, { value: 87, target: 100, rank: "silver", points: 15 });
    const ps = board.entries.find((entry) => entry.id === "a2")!;
    assert.equal(ps.progress?.scopeLabel, "SFD");
    assert.deepEqual(board.nearby.map((entry) => entry.id), ["a2", "a1"]);
  });

  it("ne dit pas « 0 » d'une mesure jamais lue", () => {
    const board = buildBoard({ ...base, unlocks: [], progress: [], viewer: "owner" });
    const cards = board.entries.find((entry) => entry.id === "a1")!;
    assert.equal(cards.progress?.value, undefined);
    assert.equal(cards.progress?.target, 1);
  });

  it("compte un vieux déblocage sans rang au rang du succès", () => {
    const board = buildBoard({ ...base, unlocks: [unlock("h1")], progress: [], viewer: "visitor" });
    assert.equal(board.entries[0].topRank, "silver");
    assert.equal(board.entries[0].tiers[0].won, true);
  });

  it("met en vitrine les plus rares, ou le choix du joueur", () => {
    const board = buildBoard({
      ...base,
      unlocks: [unlock("a1", { rank: "bronze" }), unlock("a2", { rank: "gold", scope: "s" }), unlock("l1")],
      progress: [],
      viewer: "visitor",
    });
    assert.deepEqual(showcaseOf(board, undefined).map((entry) => entry.id), ["a2", "l1", "a1"]);
    assert.deepEqual(showcaseOf(board, ["l1", "zz"]).map((entry) => entry.id), ["l1"]);
  });
});

describe("saisie de l'administration", () => {
  it("donne à un succès automatique les points de son premier palier, sans rang", async () => {
    const { readAchievementInput } = await import("./admin-input");
    const result = readAchievementInput({
      name: "Collectionneur",
      description: "Des cartes.",
      family: "collection",
      mode: "auto",
      metric: "collection.cards",
      tiers: [{ rank: "silver", threshold: 100 }, { rank: "bronze", threshold: 1 }],
    });
    assert.ok(result.ok);
    assert.equal(result.write.set.points, 5);
    assert.deepEqual(result.write.set.tiers?.map((tier) => tier.points), [5, 15]);
    assert.equal(result.write.set.category, "Collection");
  });

  it("met un succès manuel au barème de son rang, et un statut à zéro", async () => {
    const { readAchievementInput } = await import("./admin-input");
    const gold = readAchievementInput({ name: "Développeur", description: "Code.", mode: "manual", rank: "gold" });
    assert.ok(gold.ok && gold.write.set.points === 40);
    const status = readAchievementInput({ name: "Modérateur", description: "Modère.", rank: "gold", isStatus: true });
    assert.ok(status.ok && status.write.set.points === 0);
  });

  it("refuse une saison absente, une clé changée et des paliers qui ne montent pas", async () => {
    const { readAchievementInput } = await import("./admin-input");
    assert.equal(readAchievementInput({ name: "N", description: "D", mode: "auto", metric: "events.season", tiers: [{ rank: "gold", threshold: 3 }] }).ok, false);
    assert.equal(readAchievementInput({ name: "N", description: "D", mode: "auto", metric: "play.wins", tiers: [{ rank: "bronze", threshold: 5 }, { rank: "silver", threshold: 2 }] }).ok, false);
    const existing: Achievement = { id: "x", key: "a.b", name: "N", description: "D", points: 5 };
    assert.equal(readAchievementInput({ key: "c.d" }, existing).ok, false);
    assert.equal(readAchievementInput({ name: "Nouveau nom" }, existing).ok, true);
  });
});

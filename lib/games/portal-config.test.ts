import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  availableBentoTools,
  availablePortalTools,
  resolveBentoSpotlights,
  resolveQuickDock,
} from "./portal-config.ts";

describe("portal-config", () => {
  const riftboundLike = {
    slug: "riftbound",
    features: {
      cards: true,
      decks: true,
      meta: true,
      play: true,
      rules: true,
      quizz: true,
      tournaments: true,
    },
  };

  it("falls back to default quick dock and bento spotlights when unconfigured", () => {
    const dock = resolveQuickDock(riftboundLike);
    assert.equal(dock.primary, "play");
    assert.deepEqual(dock.shortcuts, ["cards", "meta", "decks"]);

    const spotlights = resolveBentoSpotlights(riftboundLike);
    assert.deepEqual([...spotlights], ["cards", "meta"]);
  });

  it("respects custom quickDockPrimary, quickDockShortcuts, and bentoSpotlights", () => {
    const configured = {
      ...riftboundLike,
      portalConfig: {
        quickDockPrimary: "decks" as const,
        quickDockShortcuts: ["quizz", "tournaments", "rules", "cards"] as const,
        bentoSpotlights: ["play", "quizz", "rules"] as const,
      },
    };

    const dock = resolveQuickDock({
      ...configured,
      portalConfig: {
        quickDockPrimary: "decks",
        quickDockShortcuts: ["quizz", "tournaments", "rules", "cards"],
        bentoSpotlights: ["play", "quizz", "rules"],
      },
    });
    assert.equal(dock.primary, "decks");
    assert.deepEqual(dock.shortcuts, ["quizz", "tournaments", "rules"]);

    const spotlights = resolveBentoSpotlights({
      ...configured,
      portalConfig: {
        bentoSpotlights: ["play", "quizz", "rules"],
      },
    });
    assert.deepEqual([...spotlights], ["play", "quizz"]);
  });

  it("ignores disabled tools and excludes primary from shortcuts", () => {
    const dock = resolveQuickDock({
      slug: "minimal",
      features: { rules: true, quizz: true, tournaments: true },
      portalConfig: {
        quickDockPrimary: "play", // disabled -> fallback to rules
        quickDockShortcuts: ["rules", "cards", "quizz", "quizz"], // rules is primary, cards disabled
      },
    });
    assert.equal(dock.primary, "rules");
    assert.deepEqual(dock.shortcuts, ["quizz"]);

    const spotlights = resolveBentoSpotlights({
      slug: "minimal",
      features: { rules: true, quizz: true },
      portalConfig: { bentoSpotlights: ["cards", "quizz"] },
    });
    assert.deepEqual([...spotlights], ["quizz"]);
  });

  it("separates RPG table tools from Bento tools", () => {
    const rpg = {
      slug: "dnd",
      features: { characters: true, campaigns: true, library: true, rules: true },
    };
    assert.deepEqual(availablePortalTools(rpg), ["characters", "campaigns", "library", "rules"]);
    assert.deepEqual(availableBentoTools(rpg), ["rules"]);

    const dock = resolveQuickDock(rpg);
    assert.equal(dock.primary, "characters");
    assert.deepEqual(dock.shortcuts, ["campaigns", "library", "rules"]);
  });
});

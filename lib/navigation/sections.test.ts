import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { gameOfPath, sectionOfPath } from "./sections";

describe("sectionOfPath", () => {
  it("range chaque page dans sa rubrique", () => {
    const expected = {
      "/": "home",
      "/games": "games",
      "/games/riftbound/cards": "games",
      "/library/abc": "games",
      "/events/new": "events",
      "/tournaments/123/player": "events",
      "/affiches": "events",
      "/lairs/abc": "lairs",
      "/collection/riftbound": "space",
      "/decks/123": "space",
      "/play-groups/abc": "social",
      "/users": "social",
      "/features": "discover",
    };
    for (const [path, section] of Object.entries(expected)) {
      assert.equal(sectionOfPath(path), section, path);
    }
  });

  it("fait passer les exceptions avant la règle", () => {
    assert.equal(sectionOfPath("/decks/library"), "games");
    assert.equal(sectionOfPath("/features/organizers"), "events");
  });

  it("ne confond pas deux adresses qui commencent pareil", () => {
    assert.equal(sectionOfPath("/games-night"), null);
    assert.equal(sectionOfPath("/account"), null);
  });
});

describe("gameOfPath", () => {
  it("reconnaît les pages d'un jeu et sa collection", () => {
    assert.equal(gameOfPath("/games/riftbound"), "riftbound");
    assert.equal(gameOfPath("/games/te-deum/characters/new"), "te-deum");
    assert.equal(gameOfPath("/collection/swu"), "swu");
  });

  it("ne voit pas de jeu ailleurs", () => {
    for (const path of ["/", "/games", "/collection", "/collection/loans", "/events/riftbound"]) {
      assert.equal(gameOfPath(path), null, path);
    }
  });
});

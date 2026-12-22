import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as cyberpunk from "./cyberpunk/pkg/joutes_cyberpunk.js";
import * as dnp from "./dnp/pkg/joutes_dnp.js";
import { drawForgedDeck } from "./forged.ts";
import * as neuro from "./neuro/pkg/joutes_neuro.js";
import * as riftbound from "./pkg/joutes.js";
import * as swu from "./swu/pkg/joutes_swu.js";

const wasm = (path: string) => ({ module: readFileSync(new URL(path, import.meta.url)) });

test("un deck optimisé est tiré parmi ceux du moteur", () => {
  const json = JSON.stringify([{ name: "A", deck: "a" }, { name: "B", deck: "b" }]);
  assert.equal(drawForgedDeck(json, () => 0), "a");
  assert.equal(drawForgedDeck(json, () => 0.99), "b");
  assert.equal(drawForgedDeck("[]"), null);
});

test("chaque jeu livre des decks optimisés que son moteur accepte", () => {
  riftbound.initSync(wasm("./pkg/joutes_bg.wasm"));
  swu.initSync(wasm("./swu/pkg/joutes_swu_bg.wasm"));
  cyberpunk.initSync(wasm("./cyberpunk/pkg/joutes_cyberpunk_bg.wasm"));
  dnp.initSync(wasm("./dnp/pkg/joutes_dnp_bg.wasm"));
  neuro.initSync(wasm("./neuro/pkg/joutes_neuro_bg.wasm"));
  const games: [string, string, (deck: string) => string][] = [
    ["riftbound", riftbound.forged_decks(), (deck) => riftbound.validate_deck(deck)],
    ["swu", swu.swu_forged_decks(), (deck) => swu.swu_validate_deck(deck)],
    ["cyberpunk", cyberpunk.cp_forged_decks(), (deck) => cyberpunk.cp_validate_deck(deck)],
    ["dnp", dnp.dnp_forged_decks(), (deck) => dnp.dnp_validate_deck(deck, "constructed")],
    ["neuro", neuro.neuro_forged_decks(), (deck) => neuro.neuro_validate_deck(deck)],
  ];
  for (const [game, json, validate] of games) {
    const decks = JSON.parse(json) as { name: string; deck: unknown }[];
    assert.ok(decks.length >= 4, game);
    // Le simulateur range un deck optimisé sous son nom : deux homonymes n'en feraient qu'un.
    assert.equal(new Set(decks.map((deck) => deck.name)).size, decks.length, game);
    for (const { name, deck } of decks) {
      assert.deepEqual(JSON.parse(validate(JSON.stringify(deck))), [], `${game} : ${name}`);
    }
  }
});

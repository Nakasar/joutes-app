import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CardGlossaryEntry } from "@/lib/cards/translations";
import { MAX_VOCABULARY_PAIRS, vocabularyInstructions, vocabularyPairs } from "./vocabulary";

/**
 * Le vocabulaire imposé aux traductions par IA. Les termes sont ceux de
 * Riftbound (règles officielles EN et FR).
 *
 * Exécution : `npm run test`.
 */

const fr: CardGlossaryEntry[] = [
  { field: "keyword", en: "Deathknell", value: "Agonie", reminder: "Quand je meurs…" },
  { field: "keyword", en: "Tank", value: "Tank" },
  { field: "type", en: "Unit", value: "Unité" },
  { field: "types", en: "Unit", value: "Unité" },
  { field: "rulesTerm", en: "Exhaust", value: "Épuiser" },
];
const de: CardGlossaryEntry[] = [
  { field: "keyword", en: "Deathknell", value: "Todesgeläut" },
  { field: "type", en: "Unit", value: "Einheit" },
];

describe("vocabularyPairs", () => {
  it("de l'anglais : chaque terme du glossaire de la langue cible", () => {
    assert.deepEqual(vocabularyPairs("en", "fr", { fr }), [
      { from: "Deathknell", to: "Agonie", field: "keyword" },
      { from: "Tank", to: "Tank", field: "keyword" },
      { from: "Exhaust", to: "Épuiser", field: "rulesTerm" },
      { from: "Unit", to: "Unité", field: "type" },
    ]);
  });

  it("vers l'anglais : le glossaire lu à l'envers", () => {
    const pairs = vocabularyPairs("fr", "en", { fr });
    assert.ok(pairs.some((pair) => pair.from === "Agonie" && pair.to === "Deathknell"));
    assert.ok(pairs.some((pair) => pair.from === "Épuiser" && pair.to === "Exhaust"));
  });

  it("entre deux autres langues : par l'anglais, seulement les termes connus des deux côtés", () => {
    assert.deepEqual(vocabularyPairs("fr", "de", { fr, de }), [
      { from: "Agonie", to: "Todesgeläut", field: "keyword" },
      { from: "Unité", to: "Einheit", field: "type" },
    ]);
  });

  it("les règles importées servent de base, le glossaire les corrige", () => {
    const pairs = vocabularyPairs("en", "fr", { fr: [{ field: "rulesTerm", en: "Stun", value: "Étourdir" }] }, {
      fr: [
        { en: "Stun", value: "Étourdissement" },
        { en: "Ready", value: "Préparer" },
      ],
    });
    assert.deepEqual(pairs, [
      { from: "Ready", to: "Préparer", field: "rulesTerm" },
      { from: "Stun", to: "Étourdir", field: "rulesTerm" },
    ]);
  });

  it("rien entre une langue et elle-même, ni sans glossaire", () => {
    assert.deepEqual(vocabularyPairs("fr", "fr", { fr }), []);
    assert.deepEqual(vocabularyPairs("en", "it", { fr }), []);
  });

  it("un terme vide n'est pas proposé", () => {
    assert.deepEqual(vocabularyPairs("en", "fr", { fr: [{ field: "tags", en: "Ionia", value: "" }] }), []);
  });
});

describe("vocabularyInstructions", () => {
  it("une ligne par paire, après la consigne", () => {
    const text = vocabularyInstructions(vocabularyPairs("en", "fr", { fr }), { source: "English", target: "Français" });
    assert.match(text, /^Official game vocabulary \(English => Français\)/);
    assert.ok(text.includes("\nDeathknell => Agonie\n"));
    assert.ok(text.endsWith("\nUnit => Unité"));
  });

  it("rien sans vocabulaire", () => {
    assert.equal(vocabularyInstructions([], { source: "English", target: "Français" }), "");
  });

  it("une liste bornée", () => {
    const many = Array.from({ length: MAX_VOCABULARY_PAIRS + 50 }, (_, i) => ({ from: `t${i}`, to: `u${i}`, field: "rulesTerm" }));
    const text = vocabularyInstructions(many, { source: "English", target: "Français" });
    assert.equal(text.split("\n").length, MAX_VOCABULARY_PAIRS + 1);
  });
});

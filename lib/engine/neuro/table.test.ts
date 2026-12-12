import assert from "node:assert/strict";
import { test } from "node:test";

import { groupKitChoices } from "../kit/choices.ts";
import { toNeuroDeck } from "./deck.ts";
import { itemKey, neuroBoard, neuroClickable, neuroSubjectOf, objKey, playerKey } from "./table.ts";
import type { NeuroAction, NeuroPerm, NeuroPlayer, NeuroView } from "./types.ts";

const perm = (id: number, over: Partial<NeuroPerm> = {}): NeuroPerm => ({
  id,
  code: "GEN1",
  owner: 0,
  controller: 0,
  zone: "Arena",
  face_down: false,
  running: false,
  used: false,
  atk: 1,
  def: 1,
  damage: 0,
  dmg: "Mf",
  psychosis: 0,
  keywords: [],
  counters: [],
  committed: 0,
  attached_to: [],
  host: null,
  token: false,
  attacking: false,
  blocking: null,
  ...over,
});

const player = (over: Partial<NeuroPlayer> = {}): NeuroPlayer => ({
  mf: 20,
  bf: 20,
  mainframe: "GEN236",
  tiers: 0,
  corruption: 0,
  ram_deck: 20,
  ram_ready: 2,
  ram_used: 0,
  ram_committed: 0,
  ram_bin: 0,
  hand_count: 1,
  hand: null,
  deck_count: 40,
  deck_top: null,
  bin: [],
  purge: [],
  synergy: [],
  ...over,
});

const view: NeuroView = {
  turn: 3,
  active: 0,
  phase: "Deploy",
  step: "Deploy",
  players: [player({ hand: [{ id: 7, code: "GEN16" }] }), player()],
  table: [
    perm(1),
    perm(2, { controller: 1, owner: 1 }),
    // Un équipement malveillant : à moi, attaché au personnage adverse.
    perm(3, { attached_to: [2], code: "GEN27" }),
    perm(4, { zone: "Slots", host: 1, code: "GEN17" }),
    perm(5, { zone: "Env", code: "GEN19" }),
  ],
  cache: [{ id: 9, ctrl: 1, code: "GEN192", src: null, ab: null, is_card: true, reversed: false, targets: [], x: 0 }],
  decision: null,
  waiting: 0,
  result: null,
};

test("chaque action désigne ce qu'on clique", () => {
  assert.equal(neuroSubjectOf({ Play: { card: 7, reversed: false } }), objKey(7));
  assert.equal(neuroSubjectOf({ Activate: { obj: 1, from: 3, ab: 0 } }), objKey(1));
  assert.equal(neuroSubjectOf({ Block: { blocker: 1, attacker: 2 } }), objKey(1));
  assert.equal(neuroSubjectOf({ Target: { Player: 1 } }), playerKey(1));
  assert.equal(neuroSubjectOf({ Target: { Item: 9 } }), itemKey(9));
  assert.equal(neuroSubjectOf({ Target: { Ram: [0, "Running"] } }), null);
  assert.equal(neuroSubjectOf("Pass"), null);
});

test("les choix se rangent sur la table ou en boutons", () => {
  const prompt = {
    kind: "Deploy",
    text: "",
    choices: [
      { action: { Play: { card: 7, reversed: false } } as NeuroAction, label: "Jouer" },
      { action: { Play: { card: 7, reversed: true } } as NeuroAction, label: "Jouer inversé" },
      { action: { Card: 50 } as NeuroAction, label: "Carte du deck" },
      { action: "Pass" as NeuroAction, label: "Passer" },
    ],
  };
  const { bySubject, loose } = groupKitChoices(prompt, neuroSubjectOf, neuroClickable(view, 0));
  assert.equal(bySubject.get(objKey(7))?.length, 2);
  assert.deepEqual(loose.map((choice) => choice.label), ["Carte du deck", "Passer"]);
});

test("le plateau range une carte attachée sous son hôte", () => {
  const mine = neuroBoard(view, 0);
  assert.deepEqual(mine.characters.map((card) => card.id), [1]);
  assert.deepEqual(mine.mainframe.map((card) => card.id), [5]);
  const theirs = neuroBoard(view, 1);
  assert.deepEqual(theirs.characters.map((card) => card.id), [2]);
  assert.deepEqual(theirs.attached.get(2)?.map((card) => card.id), [3]);
  assert.deepEqual(theirs.mainframe.map((card) => card.id), [4]);
});

test("un deck se traduit : le Mainframe à part, les RAM ignorées", () => {
  const kindOf = (code: string) =>
    code === "GEN236" ? ("Mainframe" as const) : code === "GEN256" ? ("Ram" as const) : code.startsWith("GEN") ? ("Character" as const) : undefined;
  const ok = toNeuroDeck(
    { maindeck: [{ cardId: "GEN1", quantity: 2 }, { cardId: "GEN236", quantity: 1 }, { cardId: "GEN256", quantity: 25 }] },
    kindOf,
  );
  assert.deepEqual(ok, { list: { mainframe: "GEN236", cards: ["GEN1", "GEN1"] }, problems: [] });
  assert.deepEqual(toNeuroDeck({ maindeck: [{ cardId: "GEN1", quantity: 1 }] }, kindOf).problems, ["noMainframe"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { groupKitChoices } from "../kit/choices.ts";
import { eventKind, eventSeat, nameSplitter, tellKitEvents } from "../kit/solo.ts";
import { toDnpDeck } from "./deck.ts";
import { cardKey, dieKey, dnpClickable, dnpStage, dnpSubjectOf, dominant, ESBROUFE_KEY } from "./table.ts";
import type { DnpAction, DnpPlayer, DnpView } from "./types.ts";

const player = (over: Partial<DnpPlayer> = {}): DnpPlayer => ({
  name: "J",
  hand_count: 0,
  hand: null,
  deck_count: 0,
  field: [],
  score: [],
  discard: [],
  destroyed: [],
  esbroufe: "S1-00",
  dice: [],
  total: 0,
  points: 0,
  versus: 0,
  no_more_plays: false,
  no_support: false,
  immune: false,
  muted: false,
  ...over,
});

const view: DnpView = {
  round: 1,
  phase: "support",
  players: [
    player({ hand: [{ id: 4, code: "S1-17", value: -2 }], dice: [{ face: 2, cancelled: false }] }),
    player({ field: [{ id: null, code: null, role: "fighter", face_up: false, value: null, doubled: false }] }),
  ],
  one_die_max: false,
  waiting: 0,
  result: null,
};

test("une carte de la main porte son choix, une carte hors de la table devient un bouton", () => {
  const prompt = {
    kind: "support",
    text: "",
    choices: [
      { action: { type: "support", card: 4 } as DnpAction, label: "Renfort" },
      { action: { type: "bluff" } as DnpAction, label: "Esbroufe" },
      { action: { type: "pick", card: 99 } as DnpAction, label: "Carte du deck" },
      { action: { type: "done" } as DnpAction, label: "Terminer" },
    ],
  };
  const { bySubject, loose } = groupKitChoices(prompt, dnpSubjectOf, dnpClickable(view, 0));
  assert.deepEqual([...bySubject.keys()], [cardKey(4), ESBROUFE_KEY]);
  assert.deepEqual(loose.map((choice) => choice.label), ["Carte du deck", "Terminer"]);
});

test("un dé se désigne par son siège et son rang", () => {
  assert.equal(dnpSubjectOf({ type: "die", seat: 0, index: 0 }), dieKey(0, 0));
  assert.ok(dnpClickable(view, 0).has(dieKey(0, 0)));
});

test("la roue de dominance", () => {
  assert.equal(dominant("force", "agilite"), "force");
  assert.equal(dominant("magie", "agilite"), "agilite");
  assert.equal(dominant("force", "magie"), "magie");
  assert.equal(dominant("force", "force"), null);
  assert.equal(dominant("soutien", "force"), null);
});

test("un deck se traduit : l'Esbroufe à part, la réserve ignorée", () => {
  const classOf = (code: string) =>
    code === "S1-00" ? ("esbroufe" as const) : code.startsWith("S1-") ? ("force" as const) : undefined;
  const ok = toDnpDeck(
    { maindeck: [{ cardId: "S1-15", quantity: 2 }, { cardId: "S1-00", quantity: 1 }], sideboard: [{ cardId: "S1-20", quantity: 1 }] },
    classOf,
  );
  assert.deepEqual(ok, { list: { cards: ["S1-15", "S1-15"], esbroufe: "S1-00" }, problems: [] });
  assert.deepEqual(toDnpDeck({ maindeck: [{ cardId: "S1-15", quantity: 1 }] }, classOf).problems, ["noEsbroufe"]);
  assert.deepEqual(toDnpDeck({ maindeck: [{ cardId: "ZZ-1", quantity: 1 }, { cardId: "S1-00", quantity: 1 }] }, classOf).problems, ["unknownCard"]);
});

test("le récit lit les deux écritures d'évènement et découpe les noms de cartes", () => {
  assert.equal(eventKind({ type: "drew", seat: 1 }), "drew");
  assert.equal(eventKind({ Moved: { obj: 1 } }), "Moved");
  assert.equal(eventSeat({ Passed: { seat: 1 } }), 1);
  const told = tellKitEvents(
    [
      { event: { type: "drew", seat: 0 }, text: "Joueur pioche Roi Kraken." },
      { event: { type: "x" }, text: null },
    ],
    10,
  );
  assert.deepEqual(told, [
    { key: 10, text: "Joueur pioche Roi Kraken.", kind: "drew", seat: 0, event: { type: "drew", seat: 0 } },
  ]);
  const split = nameSplitter([
    ["Roi Kraken", "S1-23"],
    ["Roi", "X"],
  ]);
  assert.deepEqual(split("Joueur pioche Roi Kraken."), [
    { text: "Joueur pioche " },
    { text: "Roi Kraken", card: "S1-23" },
    { text: "." },
  ]);
});

test("la manche se rejoue depuis ses évènements, jusqu'où le récit en est", () => {
  const codeOf = (def: number) => `C${def}`;
  const events = [
    { type: "round_started", round: 1, versus: [1, 0] },
    { type: "placed", seat: 0, role: "fighter", card: { id: 2, def: 7 } },
    { type: "placed", seat: 1, role: "fighter", card: null },
    { type: "revealed", seat: 1, role: "fighter", card: { id: 9, def: 3 } },
    { type: "rolled", seat: 0, faces: [6, 2] },
    { type: "die_changed", seat: 0, index: 0, from: 6, to: 4 },
    { type: "die_cancelled", seat: 0, index: 1 },
    { type: "totals", totals: [8, 5] },
  ];
  const stage = dnpStage(events, 2, codeOf);
  assert.equal(stage?.round, 1);
  assert.deepEqual(stage?.sides[0].field.map((card) => [card.id, card.code, card.face_up]), [[2, "C7", false]]);
  // La carte posée sans être connue prend son identité à la révélation.
  assert.deepEqual(stage?.sides[1].field.map((card) => [card.id, card.code, card.face_up]), [[9, "C3", true]]);
  assert.deepEqual(stage?.sides[0].dice, [
    { face: 4, cancelled: false },
    { face: 2, cancelled: true },
  ]);
  assert.deepEqual(stage?.sides.map((side) => side.total), [8, 5]);
  // Les cartes quittent le terrain à la fin de la manche ; rien avant la première manche.
  const after = dnpStage([...events, { type: "won", seat: 0, cards: [{ id: 2, def: 7 }] }, { type: "lost", seat: 1, cards: [{ id: 9, def: 3 }] }], 2, codeOf);
  assert.deepEqual(after?.sides.map((side) => side.field.length), [0, 0]);
  assert.equal(dnpStage([{ type: "drew", seat: 0 }], 2, codeOf), null);
});

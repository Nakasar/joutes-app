import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { marksWithin, noteMove, opensMove, questionName, undoPoint, type RecordedAction } from "./undo";

describe("undo", () => {
  it("lit le nom des questions de chaque moteur", () => {
    assert.equal(questionName({ priority: "main" }), "priority");
    assert.equal(questionName("play_location"), "playlocation");
    assert.equal(questionName("DrawInstall"), "drawinstall");
    assert.equal(questionName(null), null);
    assert.equal(opensMove("riftbound", { priority: "main" }), true);
    assert.equal(opensMove("riftbound", "pay"), false);
    assert.equal(opensMove("neuro", "Swift"), true);
    assert.equal(opensMove("cyberpunk", "roll_in"), true);
  });

  it("revient au début du dernier coup, réponses des robots comprises", () => {
    // 0 : le joueur garde sa main ; 1 : le robot aussi ; 2-4 : le joueur joue une carte,
    // choisit une cible et paie ; 5 : le robot passe.
    const actions: RecordedAction[] = [
      [0, "keep"],
      [1, "keep"],
      [0, "play"],
      [0, "target"],
      [0, "pay"],
      [1, "pass"],
    ];
    let marks: number[] = [];
    marks = noteMove(marks, 0, true);
    marks = noteMove(marks, 2, true);
    marks = noteMove(marks, 3, false);
    marks = noteMove(marks, 4, false);
    assert.deepEqual(marks, [0, 2]);
    assert.equal(undoPoint(actions, 0, marks), 2);
    // Une seconde annulation recule d'un coup de plus.
    const cut = actions.slice(0, 2);
    assert.equal(undoPoint(cut, 0, marksWithin(marks, 2)), 0);
    assert.equal(undoPoint([[1, "keep"]], 0, []), null);
  });

  it("recule d'une réponse à la fois sans repère", () => {
    const actions: RecordedAction[] = [
      [0, "a"],
      [0, "b"],
      [1, "c"],
    ];
    assert.equal(undoPoint(actions, 0), 1);
  });

  it("oublie les repères au-delà d'un journal coupé", () => {
    assert.deepEqual(marksWithin([0, 4, 9], 5), [0, 4]);
    assert.deepEqual(noteMove([0, 4, 9], 4, true), [0, 4]);
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { canRemind, dueDateRefusal, entryDetail, lendRefusal, overdueDays, reminderDueDate } from "./rules";

test("un exemplaire déjà prêté ou un PDF ne se prête pas", () => {
  assert.equal(lendRefusal("card", {}), null);
  assert.match(lendRefusal("card", { borrowedBy: "Léa" })!, /déjà prêté/);
  assert.match(lendRefusal("product", { format: "pdf" })!, /PDF/);
  assert.equal(lendRefusal("product", { format: "printAndPdf" }), null);
  // Le format n'a de sens que pour un produit.
  assert.equal(lendRefusal("card", { format: "pdf" }), null);
});

test("le détail d'un exemplaire", () => {
  assert.equal(entryDetail("card", { setCode: "OGN", collectorNumber: "202", foil: true }), "OGN-202 · Foil");
  assert.equal(entryDetail("product", { format: "print", condition: "veryGood" }), "Papier · Très bon");
  assert.equal(entryDetail("product", {}), undefined);
});

test("la date de retour", () => {
  assert.equal(dueDateRefusal("2026-12-10", undefined), null);
  assert.equal(dueDateRefusal("2026-12-10", "2026-12-10"), null);
  assert.match(dueDateRefusal("2026-12-10", "2026-12-09")!, /précéder/);
  assert.match(dueDateRefusal("2026-12-10", "2026-13-01")!, /invalide/);
});

test("le rappel vise les retours de demain, à l'heure de Paris", () => {
  // 23 h 30 UTC le 10 = 00 h 30 à Paris le 11 : demain est le 12.
  assert.equal(reminderDueDate(new Date("2026-12-10T23:30:00Z")), "2026-12-12");
  assert.equal(reminderDueDate(new Date("2026-12-10T08:00:00Z")), "2026-12-11");
});

test("retard et relances", () => {
  assert.equal(overdueDays("2026-11-01", "2026-12-10"), 39);
  assert.equal(overdueDays("2026-12-10", "2026-12-10"), 0);
  assert.equal(overdueDays(undefined, "2026-12-10"), 0);
  const now = new Date("2026-12-10T12:00:00Z");
  assert.equal(canRemind(undefined, now), true);
  assert.equal(canRemind(new Date("2026-12-10T00:00:00Z"), now), false);
  assert.equal(canRemind(new Date("2026-12-09T11:00:00Z"), now), true);
});

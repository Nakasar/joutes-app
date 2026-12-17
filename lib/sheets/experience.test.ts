import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeSheet, type SheetValues, type TableRow } from "./compute.ts";
import { gracePlan, lastSpend, skillRaise, spendOnGrace, spendOnSkill, spendOnStat, statRaise, undoLastSpend } from "./experience.ts";
import { applySheetOps, type SheetState } from "./ops.ts";
import { templateFields, type SheetField } from "./template.ts";
import { getOfficialTemplate, officialBody } from "./templates/index.ts";

const body = officialBody(getOfficialTemplate("official:te-deum")!, "fr");
const rules = body.experience!;
const fields = new Map(templateFields(body).map((field) => [field.key, field]));
const stat = (key: string) => fields.get(key) as Extract<SheetField, { type: "stat" }>;
const skills = fields.get("competences") as Extract<SheetField, { type: "skills" }>;
const labels = { what: "test", pool: "Savoir", when: "16/12/2026" };

const play = (state: SheetState, ops: Parameters<typeof applySheetOps>[2]) => applySheetOps(body, state, ops);

describe("mode expérience (Te Deum, livre p. 291-292)", () => {
  it("une caractéristique monte d'un niveau au prix de la table", () => {
    const values: SheetValues = { savoir: 3, xp_savoir: 12 };
    const raise = statRaise(rules, stat("savoir"), 3, values)!;
    assert.deepEqual([raise.to, raise.cost, raise.affordable], [4, 10, true]);
    assert.deepEqual([statRaise(rules, stat("savoir"), 5, values)!.to, statRaise(rules, stat("savoir"), 5, values)!.cost], [7, 30]);
    assert.deepEqual([statRaise(rules, stat("savoir"), 8, values)!.to, statRaise(rules, stat("savoir"), 8, values)!.cost], [12, 50]);
    assert.equal(statRaise(rules, stat("savoir"), 12, values), null);
    assert.equal(statRaise(rules, stat("savoir"), 4, { xp_savoir: 29 })!.affordable, false);

    const after = play({ values, overrides: {} }, spendOnStat(rules, "savoir", raise, values, labels));
    assert.equal(after.values.savoir, 4);
    assert.equal(after.values.xp_savoir, 2);
    assert.equal(computeSheet(body, after.values, {}).skill("competences", "memoriser").total, 4);
    const undone = play(after, undoLastSpend(rules, after.values));
    assert.deepEqual([undone.values.savoir, undone.values.xp_savoir, undone.values.journal_experience], [3, 12, []]);
  });

  it("une compétence coûte le score à atteindre, dans l'expérience de sa caractéristique", () => {
    const values: SheetValues = { xp_entregent: 5, competences: { ranks: { baratin: 2 } } };
    const computed = computeSheet(body, values, {});
    const raise = skillRaise(rules, skills, "baratin", computed, values)!;
    assert.deepEqual([raise.from, raise.to, raise.cost, raise.pool], [2, 3, 3, "xp_entregent"]);
    assert.equal(skillRaise(rules, skills, "charme", computed, values), null, "compétence de base : suit la caractéristique");
    const after = play({ values, overrides: {} }, spendOnSkill(rules, "competences", "baratin", raise, values, labels));
    assert.equal(computeSheet(body, after.values, {}).skill("competences", "baratin").rank, 3);
    assert.equal(after.values.xp_entregent, 2);
    assert.equal(lastSpend(rules, after.values)!.length, 1);
    const undone = play(after, undoLastSpend(rules, after.values));
    assert.equal(computeSheet(body, undone.values, {}).skill("competences", "baratin").rank, 2);
    assert.equal(undone.values.xp_entregent, 5);
  });

  it("une Grâce se paie dans plusieurs réserves, et s'annule d'un coup", () => {
    const values: SheetValues = { graces_nombre: 2, xp_savoir: 12, xp_adresse: 9, xp_puissance: 1 };
    const plan = gracePlan(rules, values)!;
    assert.deepEqual([plan.cost, plan.affordable], [20, true]);
    assert.deepEqual(plan.take, [{ pool: "xp_savoir", amount: 12 }, { pool: "xp_adresse", amount: 8 }]);
    const after = play({ values, overrides: {} }, spendOnGrace(rules, plan, values, { ...labels, pool: (pool) => pool }));
    assert.deepEqual([after.values.graces_nombre, after.values.xp_savoir, after.values.xp_adresse], [3, 0, 1]);
    const undone = play(after, undoLastSpend(rules, after.values));
    assert.deepEqual([undone.values.graces_nombre, undone.values.xp_savoir, undone.values.xp_adresse], [2, 12, 9]);
    assert.equal(gracePlan(rules, { graces_nombre: 3, xp_savoir: 29 })!.affordable, false);
  });

  it("annule exactement : rang jamais saisi, lignes ajoutées à la main, compétence retirée", () => {
    const values: SheetValues = { xp_entregent: 5, journal_experience: [{ id: "m1", quoi: "note du joueur" }] };
    const computed = computeSheet(body, values, {});
    const raise = skillRaise(rules, skills, "baratin", computed, values)!;
    const after = play({ values, overrides: {} }, spendOnSkill(rules, "competences", "baratin", raise, values, labels));
    assert.equal(lastSpend(rules, after.values)!.length, 1);
    const undone = play(after, undoLastSpend(rules, after.values));
    assert.equal("baratin" in ((undone.values.competences as { ranks: Record<string, number> }).ranks), false, "le rang redevient absent");
    assert.deepEqual((undone.values.journal_experience as TableRow[]).map((row) => row.quoi), ["note du joueur"], "la note manuelle reste");
    assert.equal(lastSpend(rules, undone.values), null, "une note manuelle ne s'annule pas");
    // Une compétence retirée depuis : l'expérience revient quand même.
    const gone = undoLastSpend(rules, after.values, () => false);
    assert.ok(!gone.some((op) => op.op === "rank"));
    assert.equal(play(after, gone).values.xp_entregent, 5);
  });

  it("sous 1, une caractéristique n'a pas de niveau à acheter", () => {
    assert.equal(statRaise(rules, stat("savoir"), 0, { xp_savoir: 50 }), null);
  });

  it("en mode point par point, chaque point coûte le prix du niveau suivant", () => {
    const pointRules = { ...rules, statMode: "point" as const };
    assert.deepEqual([statRaise(pointRules, stat("savoir"), 5, {})!.to, statRaise(pointRules, stat("savoir"), 5, {})!.cost], [6, 30]);
    assert.deepEqual([statRaise(pointRules, stat("savoir"), 3, {})!.to, statRaise(pointRules, stat("savoir"), 3, {})!.cost], [4, 10]);
  });
});

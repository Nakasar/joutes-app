import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TE_DEUM_DATA as data } from "./data.ts";
import { autoBonus, emptyDraft, evaluateDraft, formatPurse, questionnaireFor, randomStage, statDice, statLevel, type TeDeumDraft } from "./engine.ts";
import { customSkillProblem, teDeumSheetValues, TE_DEUM_SHEET_ROWS, TE_DEUM_TEMPLATE_ID } from "./sheet.ts";
import type { Sex, SkillEntry } from "./types.ts";
import { computeSheet } from "../../compute.ts";
import { cleanFieldValue } from "../../ops.ts";
import { templateFields } from "../../template.ts";
import { getOfficialTemplate, officialBody } from "../../templates/index.ts";

/** Générateur pseudo-aléatoire reproductible. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

const names = (entry: SkillEntry) => (typeof entry === "string" ? [entry] : "bySex" in entry ? [entry.bySex.H, entry.bySex.F] : entry.from);

describe("données Te Deum", () => {
  it("chaque compétence citée existe, avec sa caractéristique", () => {
    const missing = new Set<string>();
    const check = (entry: SkillEntry) => names(entry).forEach((name) => data.skills[name] || missing.add(name));
    for (const questionnaire of Object.values(data.questionnaires)) {
      questionnaire.skills.forEach(check);
      questionnaire.questions.forEach((question) => question.options.forEach((option) => check(option.skill)));
    }
    Object.values(data.jobs).forEach((job) => job.skills.forEach(check));
    data.commonSkills.forEach((name) => check(name));
    assert.deepEqual([...missing], []);
    for (const info of Object.values(data.skills)) assert.ok(data.stats.includes(info.stat));
  });

  it("chaque question a six réponses et chaque métier neuf compétences", () => {
    for (const questionnaire of Object.values(data.questionnaires)) {
      assert.equal(questionnaire.stats.length, 3, questionnaire.id);
      for (const question of questionnaire.questions) assert.equal(question.options.length, 6, `${questionnaire.id} : ${question.text}`);
    }
    for (const [name, job] of Object.entries(data.jobs)) {
      const count = job.skills.reduce((sum, entry) => sum + (typeof entry === "object" && "pick" in entry ? entry.pick : 1), 0);
      assert.equal(count, 9, name);
    }
  });

  it("tous les parcours et métiers proposés existent", () => {
    for (const origin of data.origins) {
      for (const path of origin.paths.flat()) assert.ok(questionnaireFor(path, "H") && questionnaireFor(path, "F"), `${origin.name} : ${path}`);
    }
    for (const [path, list] of Object.entries(data.jobsAfter)) {
      for (const item of list) assert.ok(data.jobs[item.job], `${path} : ${item.job}`);
    }
  });

  it("les descriptions corrigées sont à leur place", () => {
    assert.match(data.skills.Arabe.description, /arabe/);
    assert.match(data.skills["Jeux de table"].description, /dames/);
    assert.match(data.skills["Langue étrangère"].description, /langue étrangère/);
    assert.match(data.skills["Dive bouteille"].trousseau, /flasque/);
    assert.equal(data.skills.Canotage.trousseau, "");
    assert.ok(data.jobs.Astrologue.skills.includes("Astrologie"));
    assert.ok(data.jobsAfter.Noviciat.some((item) => item.job === "Écrivain public"));
  });
});

function playAll(originId: string, sex: Sex, seed: number, restricted = true): TeDeumDraft {
  const random = seeded(seed);
  let draft: TeDeumDraft = { ...emptyDraft(), name: "Essai", sex, restricted, origin: originId };
  for (let index = 0; index < 3; index++) draft = randomStage(draft, index, random);
  const result = evaluateDraft(draft);
  const jobs = result.jobs.filter((item) => item.open);
  assert.ok(jobs.length, `${originId} ${sex} : aucun métier`);
  const job = jobs[Math.floor(random() * jobs.length)].job;
  const jobPicks: Record<string, string[]> = {};
  data.jobs[job].skills.forEach((entry, position) => {
    if (typeof entry === "object" && "pick" in entry) jobPicks[String(position)] = entry.from.slice(0, entry.pick);
  });
  draft = { ...draft, job, jobPicks };
  return { ...draft, bonus: autoBonus(draft, random) };
}

describe("parcours complets", () => {
  it("toutes les origines mènent à une fiche, en homme comme en femme", () => {
    for (const origin of data.origins) {
      for (const sex of ["H", "F"] as Sex[]) {
        for (let seed = 1; seed <= 6; seed++) {
          const draft = playAll(origin.id, sex, seed * 31 + origin.purse);
          const result = evaluateDraft(draft);
          assert.equal(result.current, "sheet", `${origin.name} ${sex} graine ${seed} : bloqué à ${result.current}`);
          for (const stat of data.stats) assert.ok(result.stats[stat] >= 1 && result.stats[stat] <= 6, `${stat} = ${result.stats[stat]}`);
          for (const [name, rank] of Object.entries(result.skills)) {
            if (rank > (result.beforeBonus[name] ?? 0)) assert.ok(rank <= 5, `${name} passe ${rank} avec les points bonus`);
          }
        }
      }
    }
  });

  it("les restrictions ferment les parcours réservés, et s'ouvrent sur demande", () => {
    const draft: TeDeumDraft = { ...emptyDraft(), name: "Anne", sex: "F", origin: "noblesse-de-cloche" };
    const withStage0 = randomStage(draft, 0, seeded(3));
    const closed = evaluateDraft(withStage0).stages[1].paths.find((item) => item.path === "Collège");
    assert.equal(closed?.open, false);
    const opened = evaluateDraft({ ...withStage0, restricted: false }).stages[1].paths.find((item) => item.path === "Collège");
    assert.equal(opened?.open, true);
  });

  it("une réponse qui dépasserait 4 est refusée à partir des petits grimauds", () => {
    const random = seeded(11);
    let draft: TeDeumDraft = { ...emptyDraft(), name: "Jeanne", sex: "F", origin: "artisans" };
    draft = randomStage(draft, 0, random);
    draft = randomStage(draft, 1, random);
    const result = evaluateDraft(draft);
    const view = result.stages[1];
    view.questionnaire!.questions.forEach((question, position) => {
      question.options.forEach((option, index) => {
        if (typeof option.skill === "string" && (result.beforeBonus[option.skill] ?? 0) >= 6) assert.equal(view.checks[position][index].allowed, false);
      });
    });
    // Forcer une compétence à 4 avant la question : la réponse qui la donne devient impossible.
    const stage = draft.stages[1];
    const question = view.questionnaire!.questions[0];
    const target = question.options.findIndex((option) => typeof option.skill === "string");
    const skill = question.options[target].skill as string;
    const boosted = evaluateDraft({ ...draft, stages: [draft.stages[0], { ...stage, answers: [] }] });
    if ((boosted.skills[skill] ?? 0) >= 4) assert.equal(boosted.stages[1].checks[0][target].allowed, false);
    else assert.equal(boosted.stages[1].checks[0][target].allowed, true);
  });

  it("le pécule suit le métier, en livres, sols et deniers", () => {
    const draft = playAll("artisans", "F", 5);
    const result = evaluateDraft({ ...draft, job: undefined });
    assert.equal(result.purse, 2400);
    const comedien = data.jobs["Comédien"];
    assert.deepEqual(comedien.purseFactor, [1, 3]);
    assert.equal(formatPurse(Math.floor((2400 * 1) / 3)), "3 livres 6 sols 8 deniers");
    assert.equal(formatPurse(4), "4 deniers");
  });

  it("revenir sur un âge défait la suite sans planter", () => {
    const draft = playAll("gueux", "H", 9);
    const changed = { ...draft, stages: [{ ...draft.stages[0], path: "La misère urbaine" === draft.stages[0].path ? "Jupes maternelles" : "La misère urbaine", answers: [] }, ...draft.stages.slice(1)] };
    const result = evaluateDraft(changed);
    assert.equal(result.done.stage0, false);
    assert.equal(result.current, "stage0");
  });
});

describe("fiche officielle", () => {
  it("les dés suivent les paliers du livre : 1, 2, 3, 4 à 6, 7 à 11, 12 et plus", () => {
    assert.deepEqual(statDice(0), ["", ""]);
    assert.deepEqual(statDice(3), ["1D8", "1D10"]);
    assert.deepEqual(statDice(6), ["1D10", "1D8"]);
    assert.deepEqual(statDice(7), ["1D12", "1D6"]);
    assert.deepEqual(statDice(12), ["1D20", "1D4"]);
    assert.equal(statLevel("Savoir", 5), "Lettré");
  });

  it("les compétences imprimées suivent le modèle", () => {
    const body = officialBody(getOfficialTemplate(TE_DEUM_TEMPLATE_ID)!, "fr");
    const skills = templateFields(body).find((field) => field.key === "competences");
    assert.ok(skills && skills.type === "skills");
    assert.deepEqual(TE_DEUM_SHEET_ROWS.map(([key, label]) => [key, label]), skills.rows.map((row) => [row.key, row.label]));
  });

  it("les valeurs passent le nettoyage du modèle Te Deum", () => {
    const body = officialBody(getOfficialTemplate(TE_DEUM_TEMPLATE_ID)!, "fr");
    const fields = new Map(templateFields(body).map((field) => [field.key, field]));
    for (const origin of data.origins) {
      const draft = playAll(origin.id, "F", 17);
      const result = evaluateDraft(draft);
      const { values, dropped } = teDeumSheetValues(draft, result);
      assert.deepEqual(dropped, []);
      for (const [key, value] of Object.entries(values)) {
        const field = fields.get(key);
        assert.ok(field, `champ inconnu : ${key}`);
        const cleaned = cleanFieldValue(field, value);
        if (key === "competences") {
          const kept = cleaned as { ranks: Record<string, number> };
          assert.equal(Object.keys(kept.ranks).length, Object.values(result.skills).filter((rank) => rank > 0).length, "aucune compétence perdue");
        }
      }
      assert.equal(values.savoir, result.stats.Savoir);
      assert.equal(values.de_savoir, undefined, "le dé se calcule sur la fiche");
    }
  });

  it("la fiche calcule dé, dé négatif et attribut comme la table du livre", () => {
    const body = officialBody(getOfficialTemplate(TE_DEUM_TEMPLATE_ID)!, "fr");
    for (let score = 0; score <= 13; score += 1) {
      const computed = computeSheet(body, { savoir: score, adresse: score }, {});
      const [plus, minus] = statDice(score);
      assert.equal(computed.value("de_savoir"), plus.replace("1D", "D"), `dé pour ${score}`);
      assert.equal(computed.value("de_negatif_savoir"), minus.replace("1D", "D"), `dé négatif pour ${score}`);
      assert.equal(computed.value("attribut_savoir"), statLevel("Savoir", score), `attribut pour ${score}`);
      assert.equal(computed.value("attribut_adresse"), statLevel("Adresse", score));
    }
    const computed = computeSheet(body, { savoir: 5 }, {});
    assert.deepEqual(
      ["qualite_savoir", "de_savoir", "de_negatif_savoir", "attribut_savoir"].map((key) => computed.value(key)),
      ["Bon", "D10", "D8", "Lettré"],
    );
  });

  it("une compétence personnelle prend les points bonus de sa caractéristique et va sur la fiche", () => {
    const body = officialBody(getOfficialTemplate(TE_DEUM_TEMPLATE_ID)!, "fr");
    const field = templateFields(body).find((item) => item.key === "competences")!;
    const base = playAll(data.origins[0].id, "H", 5);
    const draft = { ...base, bonus: { Démonologie: 2 }, custom: [{ name: "Démonologie", stat: "Savoir" }] };
    const result = evaluateDraft(draft);
    assert.equal(result.skills["Démonologie"], 2);
    assert.equal(result.bonusPools.Savoir.used, 2);
    const { values } = teDeumSheetValues(draft, result);
    const cleaned = cleanFieldValue(field, values.competences) as { ranks: Record<string, number>; extra: { key: string; label: string; stat: string }[] };
    const demon = cleaned.extra.find((row) => row.label === "Démonologie")!;
    assert.equal(demon.stat, "savoir");
    assert.equal(cleaned.ranks[demon.key], 2);
    // Sans la compétence déclarée, les points ne comptent pas.
    assert.equal(evaluateDraft({ ...base, bonus: { Démonologie: 2 } }).skills["Démonologie"], undefined);
  });

  it("une compétence personnelle ne double ni le livre ni la feuille", () => {
    assert.equal(customSkillProblem(""), "empty");
    assert.equal(customSkillProblem("alchimie"), "known");
    assert.equal(customSkillProblem("Démonologie", [{ name: "demonologie", stat: "Savoir" }]), "duplicate");
    assert.equal(customSkillProblem("Démonologie", [{ name: "demonologie", stat: "Savoir" }], 0), null);
  });
});

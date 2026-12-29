import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as data from "./data.ts";
import { agesFor, assignLevel, emptyDraft, evaluateDraft, predatorDisciplines, purchaseCost, refitLevels, setAttribute, setSkill, setSpread, setTrait, SKILL_KEYS, traitBlock, VAMPIRE_STEPS, ATTRIBUTE_KEYS, type VampireDraft } from "./engine.ts";
import { vampireSheetValues, VAMPIRE_TEMPLATE_ID } from "./sheet.ts";
import { VAMPIRE_EMBLEMS } from "./art.ts";
import { computeSheet } from "../../compute.ts";
import { cleanFieldValue } from "../../ops.ts";
import { templateFields } from "../../template.ts";
import { getOfficialTemplate, officialBody } from "../../templates/index.ts";
import { wizardForGame } from "../index.ts";

const known = new Set(data.VAMPIRE_DISCIPLINES.map((item) => item.name));

/** Éléonore, la Toreador des maquettes. */
function eleonore(): VampireDraft {
  let draft: VampireDraft = { ...emptyDraft(), want: 4, clan: "toreador" };
  for (const [key, level] of Object.entries({ charisme: 4, dexterite: 3, manipulation: 3, astuce: 3, vigueur: 2, sang_froid: 2, intelligence: 2, resolution: 2, force: 1 })) draft = setAttribute(draft, key, level);
  draft = setSpread(draft, "equilibre");
  const ranks = { persuasion: 3, representation: 3, subterfuge: 3, etiquette: 2, empathie: 2, furtivite: 2, athletisme: 2, vigilance: 2, conduite: 1, bagarre: 1, larcin: 1, erudition: 1, politique: 1, occultisme: 1, technologie: 1 };
  for (const [key, level] of Object.entries(ranks)) draft = setSkill(draft, key, level);
  return {
    ...draft,
    specialties: { representation: "Violoncelle", erudition: "Histoire de l'art" },
    freeSpecialty: { skill: "persuasion", name: "Mécènes" },
    age: "nouveau-ne",
    generation: "12e",
    predator: { id: "reine-de-la-nuit", specialty: 0, specialtyName: "Opéra", discipline: "Domination", flaw: 1 },
    identity: { name: "Éléonore Vasseur", sire: "Anselme de Brissac" },
    disciplines: ["Présence", "Auspex"],
    powers: { Présence: ["Révérence", "Baiser persistant"], Auspex: ["Sens accrus"], Domination: ["Contrainte"] },
    touchstones: [{ who: "Jeanne, sa petite sœur", conviction: "Ne jamais refuser un nouveau frisson" }],
    traits: { beau: { level: 2 }, refuge: { level: 2 }, luxueux: { level: 1 }, ressources: { level: 2 }, hante: { level: 1 }, harceleur: { level: 1 } },
  };
}

describe("données du tutoriel", () => {
  it("seize clans, chacun avec son emblème et trois Disciplines connues", () => {
    assert.equal(data.VAMPIRE_CLANS.length, 16);
    for (const clan of data.VAMPIRE_CLANS) {
      assert.ok(VAMPIRE_EMBLEMS[clan.id], clan.id);
      assert.equal(clan.disciplines.length, [data.THIN_BLOOD, data.CAITIFF].includes(clan.id) ? 0 : 3);
      assert.ok(clan.disciplines.every((name) => known.has(name)));
    }
  });
  it("les prédations ne citent que des compétences et Disciplines connues", () => {
    assert.equal(data.VAMPIRE_PREDATORS.length, 13);
    for (const item of data.VAMPIRE_PREDATORS) {
      assert.ok(item.specialties.every((entry) => SKILL_KEYS.includes(entry.skill)), item.id);
      assert.ok(item.disciplines.every((name) => known.has(name)), item.id);
    }
  });
  it("les liens entre traits existent, les identifiants sont uniques", () => {
    const ids = new Set(data.VAMPIRE_TRAITS.map((trait) => trait.id));
    assert.equal(ids.size, data.VAMPIRE_TRAITS.length);
    for (const trait of data.VAMPIRE_TRAITS) for (const id of [...(trait.excludes ?? []), ...(trait.needs ? [trait.needs] : [])]) assert.ok(ids.has(id), `${trait.id} : ${id}`);
  });
  it("les répartitions placent neuf attributs et le bon nombre de compétences", () => {
    const total = (quotas: Record<number, number>) => Object.values(quotas).reduce((sum, count) => sum + count, 0);
    assert.equal(total(data.VAMPIRE_ATTRIBUTE_QUOTAS), 9);
    assert.deepEqual(data.VAMPIRE_SPREADS.map((spread) => total(spread.quotas)), [19, 15, 10]);
  });
});

describe("niveaux", () => {
  it("un niveau complet s'échange, le même niveau s'enlève", () => {
    const quotas = data.VAMPIRE_ATTRIBUTE_QUOTAS;
    let levels = assignLevel({}, quotas, "force", 4);
    levels = assignLevel(levels, quotas, "astuce", 1);
    assert.deepEqual(assignLevel(levels, quotas, "astuce", 4), { astuce: 4, force: 1 });
    assert.deepEqual(assignLevel(levels, quotas, "force", 4), { astuce: 1 });
    assert.equal(assignLevel(levels, quotas, "force", 5), levels);
  });
  it("changer de répartition garde ce qui tient", () => {
    assert.deepEqual(refitLevels({ a: 4, b: 3, c: 3 }, { 3: 1, 2: 1, 1: 5 }), { a: 3, b: 2, c: 1 });
  });
});

describe("parcours complet", () => {
  it("la Toreador des maquettes va jusqu'à la fiche", () => {
    const result = evaluateDraft(eleonore());
    assert.equal(result.current, "sheet");
    assert.ok(VAMPIRE_STEPS.every((step) => result.done[step]));
    assert.deepEqual([result.health, result.willpower, result.humanity, result.bloodPotency], [5, 4, 7, 1]);
    assert.deepEqual([result.merits, result.flaws], [{ used: 7, total: 7 }, { used: 2, total: 2 }]);
    assert.deepEqual(result.disciplines.map((item) => [item.name, item.level]), [["Présence", 2], ["Auspex", 1], ["Domination", 1]]);
    assert.deepEqual(result.specialties.etiquette, ["Opéra"]);
    assert.equal(result.traits.filter((trait) => trait.from === "predation").length, 3);
  });
  it("un brouillon vide commence au clan", () => {
    assert.equal(evaluateDraft(emptyDraft()).current, "clan");
  });
  it("il manque une spécialité tant qu'elle n'est pas écrite", () => {
    const result = evaluateDraft({ ...eleonore(), specialties: { representation: "Violoncelle" } });
    assert.deepEqual(result.missingSpecialties, ["erudition"]);
    assert.equal(result.current, "skills");
  });
  it("changer de clan invalide ses Disciplines sans effacer le reste", () => {
    const result = evaluateDraft({ ...eleonore(), clan: "brujah" });
    assert.deepEqual(result.startDisciplines.map((item) => [item.name, item.level]), [["Présence", 2], ["Domination", 1]]);
    assert.equal(result.done.disciplines, false);
    assert.equal(result.done.skills, true);
  });
});

describe("cas particuliers", () => {
  it("la prédation renforce une Discipline déjà choisie", () => {
    const result = evaluateDraft({ ...eleonore(), predator: { id: "succube", specialty: 0, discipline: "Présence", flaw: 0 }, powers: { Présence: ["Révérence", "Baiser persistant", "Intimider"], Auspex: ["Sens accrus"] } });
    assert.deepEqual(result.startDisciplines.map((item) => item.level), [3, 1]);
    assert.equal(result.done.disciplines, true);
  });
  it("Sang Clair : aucune Discipline, puissance 0, et seulement l'Infant", () => {
    const ages = agesFor(data.THIN_BLOOD);
    assert.deepEqual(ages.map((item) => item.open), [true, false, false]);
    const result = evaluateDraft({ ...eleonore(), clan: data.THIN_BLOOD, age: "infant", generation: "15e" });
    assert.deepEqual([result.bloodPotency, result.disciplines.length, result.done.disciplines, result.done.predation], [0, 0, true, true]);
  });
  it("Caitiff : deux Disciplines parmi toutes", () => {
    const result = evaluateDraft({ ...eleonore(), clan: data.CAITIFF, disciplines: ["Puissance", "Néant"], powers: { Puissance: ["Corps létal", "Prouesse"], Néant: ["Bras d'Ahriman"], Domination: ["Contrainte"] } });
    // Bras d'Ahriman est un pouvoir de niveau 2 : un seul point en Néant ne suffit pas.
    assert.deepEqual(result.startDisciplines[1].powers, []);
  });
  it("un amalgame demande l'autre Discipline", () => {
    const draft = { ...eleonore(), clan: "lasombra", powers: { Néant: ["Vision du Néant", "Bras d'Ahriman"], Puissance: ["Corps létal"], Domination: ["Contrainte"] } };
    assert.equal(evaluateDraft({ ...draft, disciplines: ["Néant", "Puissance"] }).startDisciplines[0].powers.length, 1);
    const both = evaluateDraft({ ...draft, disciplines: ["Néant", "Puissance"], predator: { id: "reine-de-la-nuit", specialty: 0, specialtyName: "Opéra", discipline: "Puissance", flaw: 1 } });
    assert.equal(both.startDisciplines[0].powers.length, 2);
  });
  it("la Sorcellerie du sang de la prédation est réservée, et donne un rituel", () => {
    const osiris = data.VAMPIRE_PREDATORS.find((item) => item.id === "osiris")!;
    assert.deepEqual(predatorDisciplines(osiris, "toreador"), ["Présence"]);
    assert.deepEqual(predatorDisciplines(osiris, "tremere"), [data.BLOOD_SORCERY, "Présence"]);
    const draft: VampireDraft = { ...eleonore(), clan: "tremere", disciplines: ["Sorcellerie du sang", "Auspex"], powers: { ...eleonore().powers, "Sorcellerie du sang": ["Vitae corrosive", "Goût du sang"] } };
    assert.equal(evaluateDraft(draft).done.disciplines, false);
    const done = { ...draft, ritual: "Pierre de sang" };
    assert.equal(evaluateDraft(done).done.disciplines, true);
    assert.match(JSON.stringify(vampireSheetValues(done, evaluateDraft(done)).values.disciplines), /Rituel : Pierre de sang/);
  });
  it("Biberonneur et Fermier sont fermés aux Ventrue", () => {
    const result = evaluateDraft({ ...eleonore(), clan: "ventrue", predator: { id: "fermier", specialty: 1, discipline: "Animalisme" } });
    assert.equal(result.predator, null);
  });
  it("Osiris partage ses points et la Lamproie change la puissance du sang", () => {
    const base = eleonore();
    const osiris = evaluateDraft({ ...base, predator: { id: "osiris", specialty: 0, specialtyName: "Isis", splits: [2, 0] } });
    assert.deepEqual(osiris.predator?.gains.map((gain) => [gain.name, gain.level]), [["Renommée", 2], ["Troupeau", 1], ["Mythes et légendes", 2]]);
    assert.equal(osiris.predator?.complete, true);
    const lamproie = evaluateDraft({ ...base, predator: { id: "lamproie", specialty: 0, discipline: "Célérité", flaw: 0 } });
    assert.deepEqual([lamproie.bloodPotency, lamproie.humanity], [2, 6]);
  });
  it("Résilience ajoute la Force d'âme à la Santé", () => {
    const draft: VampireDraft = { ...eleonore(), clan: "gangrel", disciplines: ["Force d'âme", "Protéisme"], powers: { "Force d'âme": ["Résilience", "Résistance"] } };
    const result = evaluateDraft(draft);
    assert.deepEqual([result.healthBonus, result.health], [2, 7]);
  });
  it("les traits incompatibles ou sans leur base ne comptent pas", () => {
    const find = (id: string) => data.VAMPIRE_TRAITS.find((trait) => trait.id === id)!;
    assert.equal(traitBlock(find("luxueux"), new Set())?.reason, "needs");
    assert.equal(traitBlock(find("splendide"), new Set(["beau"]))?.reason, "excludes");
    const without = evaluateDraft(setTrait(eleonore(), "refuge", 0));
    assert.deepEqual([without.merits.used, without.flaws.used], [4, 1]);
    const over = evaluateDraft(setTrait(eleonore(), "ressources", 5));
    assert.equal(over.done.traits, false);
  });
  it("Ancillae : deux points de plus de chaque côté et une Humanité de moins", () => {
    const result = evaluateDraft({ ...eleonore(), age: "ancillae", generation: "10e" });
    assert.deepEqual([result.merits.total, result.flaws.total, result.humanity, result.bloodPotency, result.xp.total], [9, 4, 6, 2, 35]);
  });
});

describe("expérience", () => {
  it("prix du livre, dans l'ordre des achats", () => {
    const base = { ...eleonore(), age: "ancillae", generation: "10e" };
    const result = evaluateDraft({
      ...base,
      purchases: [
        { type: "skill", key: "bagarre" },
        { type: "attribute", key: "force" },
        { type: "discipline", name: "Auspex", power: "Prémonition" },
        { type: "merit", name: "Contacts", points: 1 },
        { type: "attribute", key: "charisme" },
      ],
    });
    assert.deepEqual(result.xp.costs, [6, 10, 10, 3, null]);
    assert.equal(result.xp.left, 6);
    assert.equal(result.attributes.force, 2);
    assert.equal(result.disciplines[1].level, 2);
    assert.deepEqual(result.startDisciplines[1].level, 1);
  });
  it("hors clan plus cher, Caitiff entre les deux, rien pour un Sang Clair", () => {
    const state = evaluateDraft(eleonore());
    const buy = { type: "discipline", name: "Puissance", power: "Corps létal" } as const;
    assert.equal(purchaseCost(buy, state), 7);
    assert.equal(purchaseCost(buy, { ...state, clan: data.VAMPIRE_CLANS.find((clan) => clan.id === data.CAITIFF) }), 6);
    assert.equal(purchaseCost(buy, { ...state, clan: data.VAMPIRE_CLANS.find((clan) => clan.id === data.THIN_BLOOD) }), null);
    assert.equal(purchaseCost({ ...buy, power: "Prouesse" }, state), null);
  });
});

describe("vers la fiche officielle", () => {
  it("chaque valeur entre dans le modèle sans rien perdre", () => {
    for (const locale of ["fr", "en"] as const) {
      const body = officialBody(getOfficialTemplate(VAMPIRE_TEMPLATE_ID)!, locale);
      const fields = new Map(templateFields(body).map((field) => [field.key, field]));
      const draft = eleonore();
      const { values } = vampireSheetValues(draft, evaluateDraft(draft), locale === "fr");
      const cleaned: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(values)) {
        const field = fields.get(key);
        assert.ok(field, `champ ${key}`);
        cleaned[key] = cleanFieldValue(field, value);
        assert.deepEqual(cleaned[key], value, key);
      }
      const sheet = computeSheet(body, cleaned as never, {}, []);
      assert.equal(sheet.gauge("sante").max, 5);
      assert.equal(sheet.gauge("volonte").max, 4);
    }
  });
  it("les libellés suivent ceux de la fiche", () => {
    const body = officialBody(getOfficialTemplate(VAMPIRE_TEMPLATE_ID)!, "fr");
    const fields = templateFields(body);
    for (const [key, label] of data.VAMPIRE_ATTRIBUTE_GROUPS.flatMap((group) => group.items)) assert.equal(fields.find((field) => field.key === key)?.label, label);
    const skills = fields.find((field) => field.key === "competences") as unknown as { rows: { key: string; label: string }[] };
    assert.deepEqual(new Map(data.VAMPIRE_SKILL_GROUPS.flatMap((group) => group.items)), new Map(skills.rows.map((row) => [row.key, row.label])));
    assert.equal(ATTRIBUTE_KEYS.length, 9);
  });
  it("six points d'Alliés gardent leur nombre", () => {
    const draft = setTrait({ ...eleonore(), traits: {} }, "allies", 6);
    const rows = vampireSheetValues(draft, evaluateDraft(draft)).values.avantages as { nom: string; niveau: number }[];
    assert.deepEqual([rows[0].nom, rows[0].niveau], ["Alliés, 6 points", 5]);
  });
  it("le jeu Vampire ouvre cet assistant", () => {
    assert.equal(wizardForGame("vampire-mascarade"), "vampire");
    assert.equal(wizardForGame("te-deum"), "te-deum");
    assert.equal(wizardForGame("alien-rpg"), null);
  });
});

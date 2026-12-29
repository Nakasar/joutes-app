import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateFormula, FormulaError, formulaRefs, parseFormula } from "./formula.ts";
import { templateBodySchema, validateTemplate, keyFromLabel, embeddedKeys, templateFields, type TemplateBody } from "./template.ts";
import { computeSheet, defaultValues, displayValue, groupSkillRows, skillTotal, type SheetValues } from "./compute.ts";
import { applySheetOps, cleanFieldValue, publicOverrides, publicValues, SheetOpError, type SheetOp, type SheetState } from "./ops.ts";
import { diffTemplates, migrateValues } from "./migrate.ts";
import { spiralPoints, spiralStages } from "./spiral.ts";
import { OFFICIAL_TEMPLATES, officialBody } from "./templates/index.ts";

const run = (source: string, refs: Record<string, unknown> = {}) =>
  evaluateFormula(parseFormula(source), (path) => refs[path.join(".")] as never);

describe("formules", () => {
  it("respecte les priorités et les parenthèses", () => {
    assert.equal(run("1 + 2 * 3"), 7);
    assert.equal(run("(1 + 2) * 3"), 9);
    assert.equal(run("-2 + 5"), 3);
    assert.equal(run("10 - 4 - 3"), 3);
  });
  it("lit les références et leurs parties", () => {
    assert.equal(run("floor((@sag - 10) / 2)", { sag: 18 }), 4);
    assert.equal(run("floor((@sag - 10) / 2)", { sag: 9 }), -1);
    assert.equal(run("@pv.max - @pv.current", { "pv.max": 30, "pv.current": 12 }), 18);
    assert.deepEqual(formulaRefs(parseFormula("@a + @b.mod * max(@c, 2)")), ["a", "b.mod", "c"]);
  });
  it("une référence absente vaut 0", () => {
    assert.equal(run("@inconnu + 1"), 1);
  });
  it("connaît if, comparaisons, and/or/not et les chaînes", () => {
    assert.equal(run('if(@c == "Sagesse", 1, 2)', { c: "Sagesse" }), 1);
    assert.equal(run("if(@a > 3 and not @b, 10, 20)", { a: 5, b: false }), 10);
    assert.equal(run("clamp(@a, 0, 5)", { a: 12 }), 5);
  });
  it("additionne et compte une colonne", () => {
    assert.equal(run("sum(@sac.poids)", { "sac.poids": [1, 2.5, null] }), 3.5);
    assert.equal(run("count(@sac.poids)", { "sac.poids": [1, 2.5, null] }), 2);
  });
  it("une division par zéro rend 0", () => {
    assert.equal(run("5 / 0"), 0);
  });
  it("refuse ce qui n'est pas du langage", () => {
    for (const bad of ["alert(1)", "1 +", "@", "(1", "constructor.constructor", "1;2", "@a[0]", "x".repeat(400)]) {
      assert.throws(() => parseFormula(bad), FormulaError, bad);
    }
  });
});

const tiny = (fields: unknown[], extra: Partial<TemplateBody> = {}): TemplateBody =>
  templateBodySchema.parse({ nameField: "nom", tabs: [{ key: "t", title: "Fiche", sections: [{ key: "s", title: "", fields: [{ key: "nom", label: "Nom", type: "text" }, ...fields] }] }], ...extra });

describe("validateTemplate", () => {
  it("accepte les modèles officiels, dans les deux langues", () => {
    for (const template of OFFICIAL_TEMPLATES) {
      for (const locale of ["fr", "en"] as const) {
        const body = templateBodySchema.parse(officialBody(template, locale));
        assert.deepEqual(validateTemplate(body), [], `${template.id} ${locale}`);
      }
    }
  });
  it("signale clés en double, références absentes et cycles", () => {
    const body = tiny([
      { key: "a", label: "A", type: "number", formula: "@b + 1" },
      { key: "b", label: "B", type: "number", formula: "@a + 1" },
      { key: "c", label: "C", type: "number", formula: "@nulle_part" },
      { key: "c", label: "C bis", type: "text" },
      { key: "d", label: "D", type: "stat", mod: "@d.max" },
    ]);
    const messages = validateTemplate(body).map((issue) => issue.message).join("\n");
    assert.match(messages, /en double/);
    assert.match(messages, /introuvable/);
    assert.match(messages, /tournent en rond/);
    assert.match(messages, /pas de partie « max »/);
  });
  it("refuse un champ « pour moi seul » dans le nom ou le sous-titre", () => {
    const body = { ...tiny([{ key: "secret", label: "Secret", type: "text", private: true }]), subtitleFields: ["secret"] };
    assert.match(validateTemplate(body).map((issue) => issue.message).join("\n"), /réservé au joueur/);
  });
  it("refuse une clé mal formée", () => {
    assert.throws(() => tiny([{ key: "Mauvaise Clé", label: "X", type: "text" }]));
  });
  it("fabrique une clé depuis un libellé", () => {
    assert.equal(keyFromLabel("Points de vie"), "points_de_vie");
    assert.equal(keyFromLabel("Âme", ["ame"]), "ame_2");
    assert.equal(keyFromLabel("42"), "champ");
  });
});

describe("fiche D&D 2024", () => {
  const body = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES[0], "fr"));
  const values = {
    ...defaultValues(body),
    nom: "Ysolde",
    niveau: 5,
    sag: 18,
    dex: 14,
    int: 12,
    carac_incantation: "Sagesse",
    competences: { ranks: { perception: 1, medecine: 1 } },
    sauvegardes: { ranks: { sag: 1, int: 1 } },
    pv: { current: 26, max: 38 },
  };
  const sheet = computeSheet(body, values);
  it("calcule modificateurs, maîtrise et compétences", () => {
    assert.deepEqual(sheet.stat("sag"), { value: 18, mod: 4 });
    assert.equal(sheet.value("maitrise"), 3);
    assert.equal(sheet.skill("competences", "perception").total, 7);
    assert.equal(sheet.skill("competences", "arcanes").total, 1);
    assert.equal(sheet.skill("sauvegardes", "sag").total, 7);
    assert.equal(sheet.value("perception_passive"), 17);
    assert.equal(sheet.value("dd_sorts"), 15);
    assert.equal(sheet.value("initiative"), 2);
  });
  it("une valeur forcée l'emporte sur la formule", () => {
    assert.equal(computeSheet(body, values, { initiative: 5 }).value("initiative"), 5);
  });
  it("les dés de vie suivent le niveau", () => {
    assert.equal(sheet.dots("des_vie").max, 5);
  });
  it("un maximum saisi pour la première fois remplit la jauge", () => {
    let state: SheetState = { values: {}, overrides: {} };
    state = applySheetOps(body, state, [{ op: "part", key: "pv", part: "max", value: 38 }]);
    assert.deepEqual(state.values.pv, { current: 38, max: 38 });
    state = applySheetOps(body, state, [{ op: "inc", key: "pv", by: -5 }, { op: "part", key: "pv", part: "max", value: 45 }]);
    assert.deepEqual(state.values.pv, { current: 33, max: 45 });
  });
  it("les PV temporaires partent en premier, et le max borne les soins", () => {
    let state: SheetState = { values: { ...values, pv: { current: 26, temp: 5, max: 38 } }, overrides: {} };
    state = applySheetOps(body, state, [{ op: "inc", key: "pv", by: -8 }]);
    assert.deepEqual(state.values.pv, { current: 23, max: 38 });
    state = applySheetOps(body, state, [{ op: "inc", key: "pv", by: 50 }]);
    assert.equal((state.values.pv as { current: number }).current, 38);
  });
  it("une jauge ne descend pas sous zéro", () => {
    let state: SheetState = { values: { ...values, pv: { current: 4, max: 38 } }, overrides: {} };
    state = applySheetOps(body, state, [{ op: "inc", key: "pv", by: -12 }]);
    assert.equal((state.values.pv as { current: number }).current, 0);
  });
  it("le repos long rend PV, dés de vie et emplacements", () => {
    const state = applySheetOps(
      body,
      { values: { ...values, pv: { current: 3, max: 38 }, des_vie: 3, emplacements_1: { current: 0, max: 4 } }, overrides: {} },
      [{ op: "rest", rest: "long" }],
    );
    assert.equal((state.values.pv as { current: number }).current, 38);
    assert.equal(state.values.des_vie, 0);
    assert.equal((state.values.emplacements_1 as { current: number }).current, 4);
  });
  it("le MJ ne touche qu'aux champs qui le permettent", () => {
    applySheetOps(body, { values, overrides: {} }, [{ op: "inc", key: "pv", by: -2 }], { writer: "gm" });
    assert.throws(() => applySheetOps(body, { values, overrides: {} }, [{ op: "set", key: "nom", value: "X" }], { writer: "gm" }), SheetOpError);
  });
  it("le repos reste au joueur", () => {
    assert.throws(() => applySheetOps(body, { values, overrides: {} }, [{ op: "rest", rest: (body.rests ?? [])[0].key }], { writer: "gm" }), SheetOpError);
  });
  it("cache les champs « pour moi seul », valeurs forcées comprises", () => {
    assert.equal("notes_privees" in publicValues(body, { ...values, notes_privees: "secret" }), false);
    assert.deepEqual(publicOverrides(body, { notes_privees: 3, "for.mod": 2 }), { "for.mod": 2 });
  });
  it("refuse un choix hors liste", () => {
    assert.throws(() => applySheetOps(body, { values, overrides: {} }, [{ op: "set", key: "etats", value: "Volant" }]), SheetOpError);
    const state = applySheetOps(body, { values, overrides: {} }, [{ op: "set", key: "etats", value: ["Empoisonné", "Volant"] }]);
    assert.deepEqual(state.values.etats, ["Empoisonné"]);
  });
});

describe("fiche Star Wars", () => {
  const body = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES[1], "fr"));
  it("calcule la réserve de dés narratifs", () => {
    const sheet = computeSheet(body, { agilite: 4, competences: { ranks: { pilotage_spatial: 3, tromperie: 2 } }, ruse: 3 });
    assert.deepEqual(sheet.skill("competences", "pilotage_spatial").pool, { proficiency: 3, ability: 1 });
    assert.deepEqual(sheet.skill("competences", "tromperie").pool, { proficiency: 2, ability: 1 });
    assert.deepEqual(sheet.skill("competences", "negociation").pool, { proficiency: 0, ability: 2 });
  });
  it("les blessures montent et ne passent pas sous zéro", () => {
    let state: SheetState = { values: { blessures: { current: 0, max: 13 } }, overrides: {} };
    state = applySheetOps(body, state, [{ op: "inc", key: "blessures", by: 4 }]);
    assert.equal((state.values.blessures as { current: number }).current, 4);
    state = applySheetOps(body, state, [{ op: "inc", key: "blessures", by: -10 }]);
    assert.equal((state.values.blessures as { current: number }).current, 0);
  });
  it("une compétence ajoutée garde sa caractéristique et suit le même calcul", () => {
    const state = applySheetOps(body, { values: { intelligence: 3 }, overrides: {} }, [
      {
        op: "set",
        key: "competences",
        value: { ranks: { x_sabacc: 1 }, extra: [{ key: "x_sabacc", label: "Sabacc", stat: "intelligence" }, { key: "x_faux", label: "Faux", stat: "armes" }] },
      },
    ]);
    const skills = state.values.competences as { extra: { key: string; stat?: string }[] };
    assert.deepEqual(skills.extra.map((row) => row.stat), ["intelligence", undefined]);
    assert.deepEqual(computeSheet(body, state.values).skill("competences", "x_sabacc").pool, { proficiency: 1, ability: 2 });
  });
  it("le spécial d'une arme s'écrit sur plusieurs lignes, la compétence propose celles de la fiche", () => {
    const armes = body.tabs.flatMap((tab) => tab.sections).flatMap((section) => section.fields).find((field) => field.key === "armes");
    assert.ok(armes?.type === "table");
    assert.equal(armes.columns.find((column) => column.key === "special")?.multiline, true);
    assert.equal(armes.columns.find((column) => column.key === "competence")?.suggest, "competences");
    const long = "Ligne 1\n".repeat(150);
    const state = applySheetOps(body, { values: {}, overrides: {} }, [{ op: "set", key: "armes", value: [{ id: "a", special: long, nom: long }] }]);
    const [row] = state.values.armes as Record<string, string>[];
    assert.equal(row.special, long);
    assert.equal(row.nom.length, 500);
  });
});

describe("colonnes de tableau", () => {
  const base = (column: Record<string, unknown>) =>
    templateBodySchema.parse({
      nameField: "nom",
      tabs: [{ key: "t", title: "T", sections: [{ key: "s", title: "S", fields: [
        { key: "nom", label: "Nom", type: "text" },
        { key: "comp", label: "Compétences", type: "skills", mode: "bonus", rows: [{ key: "a", label: "A" }] },
        { key: "tab", label: "Tableau", type: "table", columns: [{ key: "c", label: "C", ...column }] },
      ] }] }],
    });
  it("refuse une suggestion qui ne vise pas une liste de compétences", () => {
    assert.deepEqual(validateTemplate(base({ type: "text", suggest: "comp" })), []);
    assert.ok(validateTemplate(base({ type: "text", suggest: "nom" })).some((issue) => issue.path === "tab.c"));
  });
  it("refuse plusieurs lignes ou une suggestion hors des colonnes de texte", () => {
    assert.ok(validateTemplate(base({ type: "number", multiline: true })).some((issue) => issue.path === "tab.c"));
  });
});

describe("fiche Cthulhu", () => {
  const body = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES[2], "fr"));
  it("calcule PV, moitiés, cinquièmes, santé mentale et impact", () => {
    const sheet = computeSheet(body, { con: 60, tai: 65, for: 55, pou: 70, competences: { ranks: { mythe: 4, bibliotheque: 70 } } });
    assert.equal(sheet.gauge("pv").max, 12);
    assert.equal(sheet.gauge("pm").max, 14);
    assert.equal(sheet.gauge("sm").max, 95);
    assert.deepEqual(sheet.skill("competences", "bibliotheque"), { rank: 70, total: 70, half: 35, fifth: 14 });
    assert.equal(sheet.skill("competences", "ecouter").total, 20);
    assert.equal(sheet.value("impact"), "0");
    assert.equal(displayValue(sheet, sheet.fields.get("pv")!, {}), "12 / 12");
  });
});

describe("versions d'un modèle", () => {
  const v1 = tiny([
    { key: "pv", label: "PV", type: "gauge", max: 10 },
    { key: "monnaie", label: "Monnaie", type: "number" },
    { key: "classe", label: "Classe", type: "select", options: ["A", "B"] },
  ]);
  const v2 = tiny([
    { key: "pv", label: "Points de vie", type: "gauge", max: "10 + @niveau" },
    { key: "niveau", label: "Niveau", type: "number" },
    { key: "classe", label: "Classe", type: "number" },
  ]);
  it("liste ce qui change", () => {
    const changes = diffTemplates(v1, v2);
    assert.ok(changes.some((change) => change.kind === "added" && change.key === "niveau"));
    assert.ok(changes.some((change) => change.kind === "removed" && change.key === "monnaie"));
    assert.ok(changes.some((change) => change.kind === "changed" && change.key === "pv" && change.what.includes("formula") && change.what.includes("label")));
  });
  it("garde les valeurs qui ne se rangent plus dans les anciens champs", () => {
    const migrated = migrateValues(v1, v2, { nom: "N", pv: { current: 4 }, monnaie: 12, classe: "A" });
    assert.deepEqual(migrated.values, { nom: "N", pv: { current: 4 } });
    assert.deepEqual(migrated.former, { monnaie: { label: "Monnaie", value: 12 }, classe: { label: "Classe", value: "A" } });
    const back = migrateValues(v2, v1, migrated.values, {}, migrated.former);
    assert.equal(back.values.monnaie, 12);
    assert.equal(back.values.classe, "A");
  });
});

describe("fiches façon papier", () => {
  const sw = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES[1], "fr"));
  const coc = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES[2], "fr"));
  it("range les compétences par groupe, puis par ordre alphabétique", () => {
    const groups = groupSkillRows(
      [
        { label: "Zèbre", group: "Combat" },
        { label: "Banane" },
        { label: "Arme", group: "Combat" },
        { label: "Astrogation" },
        { label: "Savoir", group: "Connaissance" },
      ],
      "fr",
    );
    assert.deepEqual(
      groups.map((group) => [group.group, group.rows.map((row) => row.label)]),
      [
        [null, ["Astrogation", "Banane"]],
        ["Combat", ["Arme", "Zèbre"]],
        ["Connaissance", ["Savoir"]],
      ],
    );
  });
  it("la réserve d'une arme se lit de sa compétence, sans tenir compte des accents ni de la casse", () => {
    const sheet = computeSheet(sw, { agilite: 3, competences: { ranks: { distance_lourde: 2 } } });
    assert.deepEqual(sheet.skillByLabel("competences", "distance (ARMES lourdes)")?.pool, { proficiency: 2, ability: 1 });
    assert.equal(sheet.skillByLabel("competences", "Inconnue"), null);
    const cthulhu = computeSheet(coc, { competences: { ranks: { armes_poing: 45 } } });
    const found = cthulhu.skillByLabel("competences", "Armes à feu (armes de poing)");
    assert.deepEqual([found?.total, found?.half, found?.fifth], [45, 22, 9]);
  });
  it("une colonne calculée ne se garde pas dans la fiche", () => {
    const state = applySheetOps(coc, { values: {}, overrides: {} }, [{ op: "set", key: "armes", value: [{ id: "a", nom: "Revolver", ord: 99, notes: "Une ligne" }] }]);
    assert.deepEqual(state.values.armes, [{ id: "a", nom: "Revolver", notes: "Une ligne" }]);
  });
  it("garde les réussites cochées des compétences connues", () => {
    const state = applySheetOps(coc, { values: {}, overrides: {} }, [{ op: "set", key: "competences", value: { ranks: {}, marked: ["bibliotheque", "bibliotheque", "inconnue"] } }]);
    assert.deepEqual((state.values.competences as { marked?: string[] }).marked, ["bibliotheque"]);
  });
  it("une compétence ajoutée ne prend qu'un groupe du modèle", () => {
    const state = applySheetOps(sw, { values: {}, overrides: {} }, [
      {
        op: "set",
        key: "competences",
        value: { ranks: {}, extra: [{ key: "x_a", label: "A", group: "Compétences de combat" }, { key: "x_b", label: "B", group: "Inventé" }] },
      },
    ]);
    assert.deepEqual((state.values.competences as { extra: { group?: string }[] }).extra.map((row) => row.group), ["Compétences de combat", undefined]);
  });
  it("vérifie colonnes de page, colonnes calculées, détail et blocs de caractéristiques", () => {
    const body = (patch: { table?: Record<string, unknown>; stat?: Record<string, unknown>; skills?: Record<string, unknown>; column?: number }) =>
      templateBodySchema.parse({
        nameField: "nom",
        tabs: [
          {
            key: "t",
            title: "T",
            columns: 2,
            sections: [
              {
                key: "s",
                title: "S",
                column: patch.column ?? 1,
                fields: [
                  { key: "nom", label: "Nom", type: "text" },
                  { key: "force", label: "Force", type: "stat", ...patch.stat },
                  { key: "comp", label: "Compétences", type: "skills", mode: "bonus", rows: [{ key: "a", label: "A", stat: "force" }], ...patch.skills },
                  {
                    key: "armes",
                    label: "Armes",
                    type: "table",
                    columns: [
                      { key: "c", label: "C", type: "text", suggest: "comp" },
                      { key: "n", label: "N", type: "text" },
                      { key: "v", label: "V", type: "number", from: { column: "c" } },
                    ],
                    ...patch.table,
                  },
                ],
              },
            ],
          },
        ],
      });
    assert.deepEqual(validateTemplate(body({ table: { detail: "n" }, stat: { look: "block", with: ["comp"] }, skills: { look: "nested" } })), []);
    assert.ok(validateTemplate(body({ column: 3 })).some((issue) => issue.path === "sections.s"));
    assert.ok(validateTemplate(body({ table: { detail: "v" } })).some((issue) => issue.path === "armes.detail"));
    assert.ok(validateTemplate(body({ skills: { look: "nested" } })).some((issue) => issue.path === "comp"));
    assert.ok(validateTemplate(body({ stat: { with: ["nom"] } })).some((issue) => issue.path === "force.with"));
    assert.ok(
      validateTemplate(body({ table: { columns: [{ key: "c", label: "C", type: "text" }, { key: "v", label: "V", type: "number", from: { column: "c" } }] } })).some(
        (issue) => issue.path === "armes.v",
      ),
    );
  });
});

describe("Alien 1re édition : attributs en losange et dés à lancer", () => {
  const alien = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES.find((t) => t.id === "official:alien-1")!, "fr"));
  const skills = templateFields(alien).find((field) => field.key === "competences")!;
  it("la Santé suit la Force et le talent, le stress part de zéro", () => {
    const sheet = computeSheet(alien, { force: 4, bonus_sante: 2 });
    assert.deepEqual(sheet.gauge("sante"), { current: 6, max: 6, temp: 0 });
    assert.deepEqual(sheet.gauge("stress"), { current: 0, max: 10, temp: 0 });
  });
  it("une compétence annonce les dés à lancer, attribut et niveau", () => {
    const { total } = computeSheet(alien, { agilite: 5, competences: { ranks: { pilotage: 3 } } }).skill("competences", "pilotage");
    assert.ok(skills.type === "skills");
    assert.equal(skillTotal(skills, total), "8D");
    assert.equal(skillTotal({ ...skills, dice: false }, total), "+8");
  });
  it("l'encombrement vaut deux fois la Force et compte aussi les armes", () => {
    const sheet = computeSheet(alien, {
      force: 3,
      equipement: [{ id: "a", nom: "Lampe", poids: 1 }, { id: "b", nom: "Corde", poids: 0.5 }],
      armes: [{ id: "c", nom: "Fusil à impulsion", poids: 1 }],
    });
    assert.equal(sheet.value("encombrement"), 6);
    assert.equal(sheet.value("charge"), 2.5);
  });
  it("le losange porte quatre attributs, trois compétences chacun", () => {
    const section = alien.tabs[0].sections.find((item) => item.arrange === "compass")!;
    const stats = section.fields.filter((field) => field.type === "stat");
    assert.equal(stats.length, 4);
    assert.ok(skills.type === "skills");
    for (const stat of stats) assert.equal(skills.rows.filter((row) => row.stat === stat.key).length, 3);
  });
});

describe("7e Mer : traits en ronds et Spirale de la mort", () => {
  const sea = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES.find((t) => t.id === "official:7th-sea-2")!, "fr"));
  const wounds = templateFields(sea).find((field) => field.key === "blessures")!;
  it("les Traits commencent à 2 et la spirale vide compte 20 cases", () => {
    const sheet = computeSheet(sea, {});
    assert.equal(sheet.stat("panache").value, 2);
    assert.deepEqual(sheet.gauge("blessures"), { current: 0, max: 20, temp: 0 });
  });
  it("Dur à cuir ajoute cinq cases et un effet avant « sans défense »", () => {
    assert.equal(computeSheet(sea, { dur_a_cuir: true }).gauge("blessures").max, 25);
    assert.ok(wounds.type === "gauge" && wounds.stages);
    assert.deepEqual(spiralStages(wounds.stages, 20, 5).slice(2), ["Vos 10 explosent (+1 dé)", "Vous êtes sans défense"]);
    assert.deepEqual(spiralStages(wounds.stages, 25, 5).slice(3), ["Les Scélérats gagnent +3 dés bonus", "Vous êtes sans défense"]);
  });
  it("les blessures ne dépassent pas la spirale", () => {
    const next = applySheetOps(sea, { values: {}, overrides: {} }, [{ op: "inc", key: "blessures", by: 30 }]);
    assert.deepEqual(next.values.blessures, { current: 20 });
  });
  it("les cases tiennent dans le cadre et ne se chevauchent pas", () => {
    for (const count of [5, 20, 25, 40]) {
      const { points, size, ratio } = spiralPoints(count, 5);
      assert.equal(points.length, count);
      assert.equal(points.filter((point) => point.star).length, count / 5);
      for (const [index, a] of points.entries()) {
        assert.ok(a.x > 0 && a.x < 1 && a.y > 0 && a.y < 1);
        for (const b of points.slice(index + 1)) {
          assert.ok(Math.hypot(a.x - b.x, (a.y - b.y) / ratio) >= size, `${count} cases`);
        }
      }
    }
  });
});

describe("losanges, bandeaux, localisations (L'Anneau Unique, Te Deum, L5A)", () => {
  const td = officialBody(OFFICIAL_TEMPLATES.find((t) => t.id === "official:te-deum")!, "fr");
  const tor = officialBody(OFFICIAL_TEMPLATES.find((t) => t.id === "official:one-ring-2")!, "fr");
  it("une compétence en mode rang vaut son rang", () => {
    const sheet = computeSheet(td, { competences: { ranks: { baratin: 3 } } });
    assert.deepEqual(sheet.skill("competences", "baratin"), { rank: 3, total: 3 });
  });
  it("une compétence de base suit le niveau de sa caractéristique, quel que soit le rang saisi (livre p. 35)", () => {
    const sheet = computeSheet(td, { complexion: 4, savoir: 7, adresse: 2, puissance: 5, competences: { ranks: { endurance: 1 } } });
    assert.deepEqual(sheet.skill("competences", "endurance"), { rank: 4, total: 4 });
    assert.equal(sheet.skill("competences", "memoriser").total, 5, "Docte : 5");
    assert.equal(sheet.skill("competences", "course").total, 2);
    assert.equal(sheet.skill("competences", "actions_tour").total, 2, "Gauche : 2 actions");
    assert.equal(sheet.skill("competences", "effort").total, 4, "Vigoureux : 4");
    assert.equal(sheet.skill("competences", "bonus_degats").total, 1);
    assert.equal(sheet.skill("competences", "armure_lourde").total, 7);
    assert.deepEqual(validateTemplate(td), []);
  });
  it("refuse une formule de ligne illisible ou qui vise un champ absent", () => {
    const rowBody = (formula: string) =>
      templateBodySchema.parse({
        nameField: "nom",
        tabs: [{ key: "t", title: "T", sections: [{ key: "s", title: "S", fields: [
          { key: "nom", label: "Nom", type: "text" },
          { key: "air", label: "Air", type: "stat" },
          { key: "comp", label: "C", type: "skills", mode: "rank", rows: [{ key: "a", label: "A", stat: "air", formula }] },
        ] }] }],
      });
    assert.deepEqual(validateTemplate(rowBody("@stat")), []);
    assert.ok(validateTemplate(rowBody("@feu")).some((issue) => issue.path === "comp.a"));
  });
  it("calcule le Touché de chaque localisation", () => {
    const sheet = computeSheet(td, { complexion: 3, localisations: { tete: { protection: 1, armor: "Morion" } } });
    assert.deepEqual(sheet.zone("localisations", "tete"), { protection: 1, hit: 2 });
    assert.deepEqual(sheet.zone("localisations", "pied_droit"), { protection: 0, hit: 3 });
  });
  it("le seuil de réussite vaut 20 moins la caractéristique", () => {
    const sheet = computeSheet(tor, { corps: 6 });
    assert.equal(sheet.stat("corps").mod, 14);
  });
  it("nettoie les localisations et refuse d'écrire un rappel", () => {
    const state = applySheetOps(td, { values: {}, overrides: {} }, [
      { op: "set", key: "localisations", value: { tete: { protection: 5000, armor: "x".repeat(300), wounds: "Égratignure" }, inconnue: { protection: 2 } } },
    ]);
    const zones = state.values.localisations as Record<string, { protection?: number; armor?: string; wounds?: string }>;
    assert.equal(zones.tete.protection, 999);
    assert.equal(zones.tete.armor!.length, 200);
    assert.equal(zones.inconnue, undefined);
    const l5r = officialBody(OFFICIAL_TEMPLATES.find((t) => t.id === "official:l5r-5")!, "fr");
    const note = templateFields(l5r).find((field) => field.type === "note")!;
    assert.throws(() => applySheetOps(l5r, { values: {}, overrides: {} }, [{ op: "set", key: note.key, value: "x" }]), SheetOpError);
  });
  it("les compétences et extras d'un bandeau ne s'affichent pas deux fois", () => {
    const keys = embeddedKeys(templateFields(td));
    assert.ok(keys.has("competences"));
    assert.ok(keys.has("de_savoir") && keys.has("xp_savoir"));
  });
  it("vérifie groupes, approches, extras et localisations", () => {
    const body = (patch: { skills?: Record<string, unknown>; stat?: Record<string, unknown>; zones?: unknown[] }) =>
      templateBodySchema.parse({
        nameField: "nom",
        tabs: [
          {
            key: "t",
            title: "T",
            sections: [
              {
                key: "s",
                title: "S",
                fields: [
                  { key: "nom", label: "Nom", type: "text" },
                  { key: "de", label: "Dé", type: "text" },
                  { key: "air", label: "Air", type: "stat", ...patch.stat },
                  { key: "comp", label: "Compétences", type: "skills", mode: "rank", rows: [{ key: "a", label: "A", group: "G" }], ...patch.skills },
                  { key: "loc", label: "Localisations", type: "zones", zones: patch.zones ?? [{ key: "tete", label: "Tête", mod: -2 }], hit: "@protection + @mod" },
                ],
              },
            ],
          },
        ],
      });
    assert.deepEqual(validateTemplate(body({ skills: { groups: [{ group: "G", approaches: [{ label: "Ruse", stat: "air" }] }] }, stat: { extras: ["de"] } })), []);
    assert.ok(validateTemplate(body({ skills: { groups: [{ group: "Inconnu" }] } })).length > 0);
    assert.ok(validateTemplate(body({ skills: { groups: [{ group: "G", approaches: [{ label: "Ruse", stat: "nope" }] }] } })).length > 0);
    assert.ok(validateTemplate(body({ stat: { extras: ["comp"] } })).length > 0);
    assert.ok(validateTemplate(body({ zones: [{ key: "a", label: "A" }, { key: "a", label: "B" }] })).length > 0);
  });
});

describe("Vampire 5e : dégâts, Puissance du sang, spécialités et coterie", () => {
  const vampire = templateBodySchema.parse(officialBody(OFFICIAL_TEMPLATES.find((t) => t.id === "official:vampire-5")!, "fr"));
  const start = { vigueur: 2, sang_froid: 2, resolution: 2 };
  const play = (ops: SheetOp[], values: SheetValues = start) => applySheetOps(vampire, { values, overrides: {} }, ops).values;

  it("Santé et Volonté suivent les attributs, Humanité 7 et Soif 1 au départ", () => {
    const sheet = computeSheet(vampire, { vigueur: 3, sang_froid: 2, resolution: 4, bonus_sante: 1 });
    assert.deepEqual(sheet.gauge("sante"), { current: 0, max: 7, temp: 0, aggravated: 0 });
    assert.equal(sheet.gauge("volonte").max, 6);
    assert.deepEqual(sheet.dots("humanite"), { checked: 7, max: 10 });
    assert.deepEqual(sheet.dots("fletrissures"), { checked: 0, max: 3 });
    assert.equal(defaultValues(vampire).soif, 1);
    assert.equal(play([{ op: "inc", key: "soif", by: 1 }]).soif, 2);
  });

  it("une jauge pleine change un dégât superficiel en aggravé", () => {
    assert.deepEqual(play([{ op: "inc", key: "sante", by: 3 }]).sante, { current: 3 });
    assert.deepEqual(play([{ op: "inc", key: "sante", by: 7 }]).sante, { current: 5, aggravated: 2 });
    assert.deepEqual(play([{ op: "inc", key: "sante", by: 50 }]).sante, { current: 5, aggravated: 5 });
    assert.deepEqual(play([{ op: "inc", key: "sante", by: 4 }, { op: "inc", key: "sante", part: "aggravated", by: 2 }]).sante, { current: 5, aggravated: 2 });
  });

  it("soigner n'ôte que la sorte de dégâts demandée", () => {
    const hurt = { ...start, sante: { current: 4, aggravated: 1 } };
    assert.deepEqual(play([{ op: "inc", key: "sante", by: -9 }], hurt).sante, { current: 1, aggravated: 1 });
    assert.deepEqual(play([{ op: "inc", key: "sante", part: "aggravated", by: -1 }], hurt).sante, { current: 3 });
    assert.deepEqual(play([{ op: "part", key: "sante", part: "aggravated", value: 9 }], hurt).sante, { current: 4, aggravated: 4 });
    assert.throws(() => applySheetOps(tiny([{ key: "pv", label: "PV", type: "gauge", max: 5 }]), { values: {}, overrides: {} }, [{ op: "inc", key: "pv", part: "aggravated", by: 1 }]), SheetOpError);
  });

  it("suit le tableau de la Puissance du sang, errata compris", () => {
    const table = Array.from({ length: 11 }, (_, puissance_sang) => {
      const sheet = computeSheet(vampire, { puissance_sang });
      return ["coup_de_sang", "degats_regeneres", "bonus_pouvoirs", "score_fleau"].map((key) => sheet.value(key));
    });
    assert.deepEqual(table, [[1, 1, 0, 0], [2, 1, 0, 2], [2, 2, 1, 2], [3, 2, 1, 3], [3, 3, 2, 3], [4, 3, 2, 4], [4, 3, 3, 4], [5, 3, 3, 5], [5, 4, 4, 5], [6, 4, 4, 6], [6, 5, 5, 6]]);
    assert.equal(computeSheet(vampire, { puissance_sang: 0 }).value("relance_exaltation"), "Aucune");
    assert.equal(computeSheet(vampire, { puissance_sang: 4 }).value("relance_exaltation"), "Niveau 2 et moins");
    assert.match(String(computeSheet(vampire, { puissance_sang: 10 }).value("penalite_nourrir")), /3 de moins ; sous Soif 3/);
  });

  it("écrit et efface une spécialité sans toucher aux rangs", () => {
    const values = play([{ op: "rank", key: "competences", row: "larcin", value: 2 }, { op: "note", key: "competences", row: "larcin", value: " Crochetage " }]);
    assert.deepEqual(values.competences, { ranks: { larcin: 2 }, notes: { larcin: "Crochetage" } });
    assert.deepEqual(play([{ op: "note", key: "competences", row: "larcin", value: null }], values).competences, { ranks: { larcin: 2 } });
    assert.throws(() => play([{ op: "note", key: "competences", row: "inconnue", value: "x" }]), SheetOpError);
    const field = templateFields(vampire).find((item) => item.key === "competences")!;
    assert.deepEqual(cleanFieldValue(field, { ranks: {}, notes: { larcin: "Crochetage", inconnue: "x", survie: "" } }), { ranks: {}, notes: { larcin: "Crochetage" } });
  });

  it("borne les ronds d'un tableau", () => {
    const field = templateFields(vampire).find((item) => item.key === "disciplines")!;
    assert.deepEqual(cleanFieldValue(field, [{ id: "a", nom: "Présence", niveau: 9 }, { id: "b", nom: "Auspex", niveau: 0 }]), [{ id: "a", nom: "Présence", niveau: 5 }, { id: "b", nom: "Auspex" }]);
  });
});

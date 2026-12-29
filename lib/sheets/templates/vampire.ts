import { l, type OfficialBody, type OfficialField } from "./helpers.ts";

/**
 * Fiche de Vampire : La Mascarade, 5e édition (VF Arkhane Asylum), d'après la
 * feuille de personnage et la fiche de coterie officielles. Les termes
 * français sont ceux de ces feuilles, les termes anglais ceux de la VO.
 *
 * Santé et Volonté suivent les attributs. Le tableau de la Puissance du sang
 * est celui de l'errata (Coup de sang et Score de Fléau relevés d'un point).
 */
type Label = ReturnType<typeof l>;

export const VAMPIRE_ATTRIBUTES: { key: string; label: Label; group: "physique" | "social" | "mental" }[] = [
  { key: "force", label: l("Force", "Strength"), group: "physique" },
  { key: "dexterite", label: l("Dextérité", "Dexterity"), group: "physique" },
  { key: "vigueur", label: l("Vigueur", "Stamina"), group: "physique" },
  { key: "charisme", label: l("Charisme", "Charisma"), group: "social" },
  { key: "manipulation", label: l("Manipulation", "Manipulation"), group: "social" },
  { key: "sang_froid", label: l("Sang-froid", "Composure"), group: "social" },
  { key: "intelligence", label: l("Intelligence", "Intelligence"), group: "mental" },
  { key: "astuce", label: l("Astuce", "Wits"), group: "mental" },
  { key: "resolution", label: l("Résolution", "Resolve"), group: "mental" },
];

const PHYSICAL = l("Physiques", "Physical");
const SOCIAL = l("Sociales", "Social");
const MENTAL = l("Mentales", "Mental");

export const VAMPIRE_SKILLS: { key: string; label: Label; group: Label }[] = [
  { key: "armes_a_feu", label: l("Armes à feu", "Firearms"), group: PHYSICAL },
  { key: "artisanat", label: l("Artisanat", "Craft"), group: PHYSICAL },
  { key: "athletisme", label: l("Athlétisme", "Athletics"), group: PHYSICAL },
  { key: "bagarre", label: l("Bagarre", "Brawl"), group: PHYSICAL },
  { key: "conduite", label: l("Conduite", "Drive"), group: PHYSICAL },
  { key: "furtivite", label: l("Furtivité", "Stealth"), group: PHYSICAL },
  { key: "larcin", label: l("Larcin", "Larceny"), group: PHYSICAL },
  { key: "melee", label: l("Mêlée", "Melee"), group: PHYSICAL },
  { key: "survie", label: l("Survie", "Survival"), group: PHYSICAL },
  { key: "animaux", label: l("Animaux", "Animal Ken"), group: SOCIAL },
  { key: "commandement", label: l("Commandement", "Leadership"), group: SOCIAL },
  { key: "empathie", label: l("Empathie", "Insight"), group: SOCIAL },
  { key: "etiquette", label: l("Étiquette", "Etiquette"), group: SOCIAL },
  { key: "experience_rue", label: l("Expérience de la rue", "Streetwise"), group: SOCIAL },
  { key: "intimidation", label: l("Intimidation", "Intimidation"), group: SOCIAL },
  { key: "persuasion", label: l("Persuasion", "Persuasion"), group: SOCIAL },
  { key: "representation", label: l("Représentation", "Performance"), group: SOCIAL },
  { key: "subterfuge", label: l("Subterfuge", "Subterfuge"), group: SOCIAL },
  { key: "erudition", label: l("Érudition", "Academics"), group: MENTAL },
  { key: "finances", label: l("Finances", "Finance"), group: MENTAL },
  { key: "investigation", label: l("Investigation", "Investigation"), group: MENTAL },
  { key: "medecine", label: l("Médecine", "Medicine"), group: MENTAL },
  { key: "occultisme", label: l("Occultisme", "Occult"), group: MENTAL },
  { key: "politique", label: l("Politique", "Politics"), group: MENTAL },
  { key: "sciences", label: l("Sciences", "Science"), group: MENTAL },
  { key: "technologie", label: l("Technologie", "Technology"), group: MENTAL },
  { key: "vigilance", label: l("Vigilance", "Awareness"), group: MENTAL },
];

const text = (key: string, label: Label, more: Partial<{ multiline: boolean; span: number; help: Label }> = {}): OfficialField => ({ key, label, type: "text", ...more });
const area = (key: string, label: Label): OfficialField => text(key, label, { multiline: true });
const attributes = (group: "physique" | "social" | "mental"): OfficialField[] =>
  VAMPIRE_ATTRIBUTES.filter((item) => item.group === group).map(({ key, label }) => ({ key, label, type: "stat", look: "pips", min: 1, max: 5, default: 1, show: ["session"] }));
const damage = (key: string, label: Label, max: string, help: Label): OfficialField => ({ key, label, type: "gauge", max, inverted: true, aggravated: true, color: "red", help, show: ["session", "table"], gmEdit: true });
const traits = (key: string, label: Label): OfficialField => ({
  key,
  label,
  type: "table",
  columns: [
    { key: "nom", label: l("Nom", "Name"), type: "text" },
    { key: "genre", label: l("Genre", "Kind"), type: "select", options: [l("Avantage", "Advantage"), l("Handicap", "Flaw")], width: 110 },
    { key: "niveau", label: l("Niveau", "Rating"), type: "dots", max: 5, width: 90 },
  ],
});
const domain = (key: string, label: Label): OfficialField => ({ key, label, type: "stat", look: "pips", min: 0, max: 5, default: 0 });

export const VAMPIRE: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["clan", "predateur"],
  portraitField: "portrait_image",
  xpField: "experience_totale",
  theme: "vampire",
  tabs: [
    {
      key: "personnage",
      title: l("Personnage", "Character"),
      columns: 3,
      sections: [
        {
          key: "identite",
          title: "",
          column: 0,
          columns: 3,
          fields: [
            text("nom", l("Nom", "Name")),
            text("concept", l("Concept", "Concept")),
            text("predateur", l("Prédateur", "Predator")),
            text("chronique", l("Chronique", "Chronicle")),
            text("ambition", l("Ambition", "Ambition")),
            text("clan", l("Clan", "Clan")),
            text("sire", l("Sire", "Sire")),
            text("desir", l("Désir", "Desire")),
            text("generation", l("Génération", "Generation")),
          ],
        },
        { key: "attributs_physiques", title: l("Attributs physiques", "Physical attributes"), column: 1, columns: 1, fields: attributes("physique") },
        { key: "attributs_sociaux", title: l("Attributs sociaux", "Social attributes"), column: 2, columns: 1, fields: attributes("social") },
        { key: "attributs_mentaux", title: l("Attributs mentaux", "Mental attributes"), column: 3, columns: 1, fields: attributes("mental") },
        {
          key: "vitalite",
          title: "",
          column: 0,
          columns: 2,
          fields: [
            damage("sante", l("Santé", "Health"), "min(20, @vigueur + 3 + @bonus_sante)", l("Maximum : Vigueur + 3, plus le bonus éventuel", "Maximum: Stamina + 3, plus any bonus")),
            damage("volonte", l("Volonté", "Willpower"), "@sang_froid + @resolution", l("Maximum : Sang-froid + Résolution", "Maximum: Composure + Resolve")),
          ],
        },
        {
          key: "competences_section",
          title: l("Compétences", "Skills"),
          column: 0,
          columns: 1,
          fields: [
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "rank",
              rankMax: 5,
              look: "columns",
              notes: true,
              notesLabel: l("Spécialités", "Specialties"),
              rows: VAMPIRE_SKILLS,
              show: ["session"],
            },
          ],
        },
        {
          key: "disciplines_section",
          title: l("Disciplines", "Disciplines"),
          column: 0,
          columns: 1,
          fields: [
            {
              key: "disciplines",
              label: l("Disciplines", "Disciplines"),
              type: "table",
              look: "blocks",
              detail: "pouvoirs",
              columns: [
                { key: "nom", label: l("Discipline", "Discipline"), type: "text" },
                { key: "niveau", label: l("Niveau", "Rating"), type: "dots", max: 5 },
                { key: "pouvoirs", label: l("Pouvoirs", "Powers"), type: "text", multiline: true },
              ],
              show: ["session"],
            },
          ],
        },
        {
          key: "resonance_section",
          title: "",
          column: 1,
          columns: 1,
          fields: [text("resonance", l("Résonance", "Resonance"))],
        },
        {
          key: "soif_section",
          title: "",
          column: 2,
          columns: 1,
          fields: [{ key: "soif", label: l("Soif", "Hunger"), type: "dots", count: 5, default: 1, look: "square", color: "red", show: ["session", "table"], gmEdit: true }],
        },
        {
          key: "humanite_section",
          title: "",
          column: 3,
          columns: 1,
          fields: [
            { key: "humanite", label: l("Humanité", "Humanity"), type: "dots", count: 10, default: 7, look: "square", show: ["session", "table"], gmEdit: true },
            {
              key: "fletrissures",
              label: l("Flétrissures", "Stains"),
              type: "dots",
              count: "10 - @humanite",
              look: "square",
              help: l("Autant de cases que l'Humanité en laisse de vides", "As many boxes as Humanity leaves empty"),
              show: ["session"],
              gmEdit: true,
            },
          ],
        },
      ],
    },
    {
      key: "histoire",
      title: l("Histoire et traits", "Background and traits"),
      columns: 3,
      sections: [
        { key: "principes_section", title: l("Principes de la chronique", "Chronicle tenets"), column: 1, columns: 1, fields: [area("principes", l("Principes de la chronique", "Chronicle tenets"))] },
        { key: "attaches_section", title: l("Attaches & Convictions", "Touchstones & Convictions"), column: 2, columns: 1, fields: [area("attaches", l("Attaches & Convictions", "Touchstones & Convictions"))] },
        { key: "fleau_section", title: l("Fléau de clan", "Clan bane"), column: 3, columns: 1, fields: [area("fleau", l("Fléau de clan", "Clan bane"))] },
        { key: "avantages_section", title: l("Avantages & handicaps", "Advantages & Flaws"), column: 0, columns: 1, fields: [traits("avantages", l("Avantages & handicaps", "Advantages & Flaws"))] },
        {
          key: "puissance_section",
          title: l("Puissance du sang", "Blood Potency"),
          column: 0,
          columns: 3,
          fields: [
            { key: "puissance_sang", label: l("Puissance du sang", "Blood Potency"), type: "dots", count: 10, default: 1, span: 3 },
            { key: "coup_de_sang", label: l("Coup de sang", "Blood surge"), type: "number", signed: true, unit: l("dés", "dice"), formula: "ceil(@puissance_sang / 2) + 1", show: ["session"] },
            {
              key: "degats_regeneres",
              label: l("Dégâts régénérés", "Damage mended"),
              type: "number",
              unit: l("superficiels", "superficial"),
              formula: "if(@puissance_sang > 9, 5, if(@puissance_sang > 7, 4, if(@puissance_sang > 3, 3, if(@puissance_sang > 1, 2, 1))))",
              show: ["session"],
            },
            { key: "bonus_pouvoirs", label: l("Bonus aux pouvoirs", "Power bonus"), type: "number", signed: true, unit: l("dés", "dice"), formula: "floor(@puissance_sang / 2)", show: ["session"] },
            {
              key: "relance_exaltation",
              label: l("Relance du test d'Exaltation", "Rouse re-roll"),
              type: "text",
              span: 2,
              formula: l(
                'if(@puissance_sang < 1, "Aucune", if(@puissance_sang < 3, "Niveau 1", if(@puissance_sang < 5, "Niveau 2 et moins", if(@puissance_sang < 7, "Niveau 3 et moins", if(@puissance_sang < 9, "Niveau 4 et moins", "Niveau 5 et moins")))))',
                'if(@puissance_sang < 1, "None", if(@puissance_sang < 3, "Level 1", if(@puissance_sang < 5, "Level 2 and below", if(@puissance_sang < 7, "Level 3 and below", if(@puissance_sang < 9, "Level 4 and below", "Level 5 and below")))))',
              ),
              show: ["session"],
            },
            { key: "score_fleau", label: l("Score de Fléau", "Bane severity"), type: "number", formula: "if(@puissance_sang < 1, 0, ceil(@puissance_sang / 2) + 1)" },
            {
              key: "penalite_nourrir",
              label: l("Pénalité pour se nourrir", "Feeding penalty"),
              type: "text",
              span: 3,
              formula: l(
                'if(@puissance_sang < 2, "Aucune", if(@puissance_sang < 3, "Sang animal ou en poche : effet divisé par deux", if(@puissance_sang < 4, "Sang animal ou en poche : sans effet", if(@puissance_sang < 5, "Animal, poche : sans effet ; humain : 1 Soif de moins", if(@puissance_sang < 6, "Animal, poche : sans effet ; humain : 1 de moins ; sous Soif 2, vider et tuer", if(@puissance_sang < 8, "Animal, poche : sans effet ; humain : 2 de moins ; sous Soif 2, vider et tuer", if(@puissance_sang < 10, "Animal, poche : sans effet ; humain : 2 de moins ; sous Soif 3, vider et tuer", "Animal, poche : sans effet ; humain : 3 de moins ; sous Soif 3, vider et tuer")))))))',
                'if(@puissance_sang < 2, "None", if(@puissance_sang < 3, "Animal and bagged blood: half effect", if(@puissance_sang < 4, "Animal and bagged blood: no effect", if(@puissance_sang < 5, "Animal, bagged: no effect; human: 1 less Hunger", if(@puissance_sang < 6, "Animal, bagged: no effect; human: 1 less; below Hunger 2, drain and kill", if(@puissance_sang < 8, "Animal, bagged: no effect; human: 2 less; below Hunger 2, drain and kill", if(@puissance_sang < 10, "Animal, bagged: no effect; human: 2 less; below Hunger 3, drain and kill", "Animal, bagged: no effect; human: 3 less; below Hunger 3, drain and kill")))))))',
              ),
            },
          ],
        },
        {
          key: "experience_section",
          title: l("Expérience", "Experience"),
          column: 0,
          columns: 3,
          fields: [
            { key: "experience_totale", label: l("Expérience totale", "Total experience"), type: "number", default: 0, min: 0 },
            { key: "experience_depensee", label: l("Expérience dépensée", "Spent experience"), type: "number", default: 0, min: 0 },
            { key: "experience_restante", label: l("Expérience restante", "Remaining experience"), type: "number", formula: "@experience_totale - @experience_depensee" },
          ],
        },
        { key: "portrait_section", title: l("Portrait", "Portrait"), column: 1, columns: 1, fields: [{ key: "portrait_image", label: l("Portrait", "Portrait"), type: "image" }] },
        {
          key: "details_section",
          title: l("Détails", "Details"),
          column: 2,
          columns: 1,
          fields: [
            text("age_veritable", l("Âge véritable", "True age")),
            text("age_apparent", l("Âge apparent", "Apparent age")),
            text("date_naissance", l("Date de naissance", "Date of birth")),
            text("date_deces", l("Date de décès", "Date of death")),
          ],
        },
        {
          key: "apparence_section",
          title: l("Apparence", "Appearance"),
          column: 3,
          columns: 1,
          fields: [area("apparence", l("Apparence", "Appearance")), area("signes_distinctifs", l("Signes distinctifs", "Distinguishing features"))],
        },
        { key: "historique_section", title: l("Historique", "History"), column: 0, columns: 1, fields: [area("historique", l("Historique", "History"))] },
        {
          key: "notes_section",
          title: l("Notes", "Notes"),
          column: 0,
          columns: 2,
          fields: [
            area("notes", l("Notes", "Notes")),
            { ...area("notes_privees", l("Notes personnelles (visibles de vous seul)", "Private notes (only you can see them)")), private: true } as OfficialField,
            { key: "bonus_sante", label: l("Bonus au maximum de Santé (Résilience)", "Bonus to maximum Health (Resilience)"), type: "number", default: 0 },
          ],
        },
      ],
    },
    {
      key: "coterie",
      title: l("Coterie", "Coterie"),
      columns: 2,
      sections: [
        {
          key: "c_identite",
          title: "",
          column: 0,
          columns: 2,
          fields: [
            text("c_nom", l("Nom de la coterie", "Coterie name")),
            text("c_type", l("Type de la coterie", "Coterie type")),
            text("c_chronique", l("Chronique", "Chronicle")),
            text("c_cite", l("Cité", "City")),
          ],
        },
        {
          key: "c_domaine",
          title: l("Domaine", "Domain"),
          column: 1,
          columns: 1,
          fields: [
            area("c_description", l("Description", "Description")),
            domain("c_rempart", l("Rempart", "Portillon")),
            domain("c_servage", l("Servage", "Lien")),
            domain("c_viandis", l("Viandis", "Chasse")),
            area("c_atouts_domaine", l("Atouts de Domaine", "Domain merits")),
            text("c_resonance", l("Résonance du Domaine", "Domain resonance")),
          ],
        },
        {
          key: "c_membres_section",
          title: l("Membres", "Members"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "c_membres",
              label: l("Membres", "Members"),
              type: "table",
              columns: [
                { key: "nom", label: l("Nom", "Name"), type: "text" },
                { key: "clan", label: l("Clan", "Clan"), type: "text" },
              ],
            },
          ],
        },
        { key: "c_avantages_section", title: l("Avantages et handicaps de coterie", "Coterie advantages and flaws"), column: 0, columns: 1, fields: [traits("c_avantages", l("Avantages et handicaps de coterie", "Coterie advantages and flaws"))] },
        { key: "c_dettes_section", title: l("Dettes et faveurs de la coterie", "Coterie debts and boons"), column: 1, columns: 1, fields: [area("c_dettes", l("Dettes et faveurs de la coterie", "Coterie debts and boons"))] },
        {
          key: "c_refuge_section",
          title: l("Refuge", "Haven"),
          column: 2,
          columns: 1,
          fields: [area("c_refuge", l("Refuge ou lieu de réunion", "Haven or meeting place")), area("c_atouts_refuge", l("Atouts et handicaps de Refuge", "Haven merits and flaws"))],
        },
        { key: "c_principes_section", title: l("Principes de la chronique", "Chronicle tenets"), column: 1, columns: 1, fields: [area("c_principes", l("Principes de la chronique", "Chronicle tenets"))] },
        { key: "c_objectifs_section", title: l("Objectifs de la coterie", "Coterie goals"), column: 2, columns: 1, fields: [area("c_objectifs", l("Objectifs de la coterie", "Coterie goals"))] },
      ],
    },
  ],
};

import { l, type OfficialBody } from "./helpers.ts";

/** Fiche D&D 2024 (règles de 2024, VF et VO). */
const STATS = [
  ["for", l("For", "Str"), l("Force", "Strength")],
  ["dex", l("Dex", "Dex"), l("Dextérité", "Dexterity")],
  ["con", l("Con", "Con"), l("Constitution", "Constitution")],
  ["int", l("Int", "Int"), l("Intelligence", "Intelligence")],
  ["sag", l("Sag", "Wis"), l("Sagesse", "Wisdom")],
  ["cha", l("Cha", "Cha"), l("Charisme", "Charisma")],
] as const;

const SKILLS: [string, ReturnType<typeof l>, string][] = [
  ["acrobaties", l("Acrobaties", "Acrobatics"), "dex"],
  ["arcanes", l("Arcanes", "Arcana"), "int"],
  ["athletisme", l("Athlétisme", "Athletics"), "for"],
  ["discretion", l("Discrétion", "Stealth"), "dex"],
  ["dressage", l("Dressage", "Animal Handling"), "sag"],
  ["escamotage", l("Escamotage", "Sleight of Hand"), "dex"],
  ["histoire", l("Histoire", "History"), "int"],
  ["intimidation", l("Intimidation", "Intimidation"), "cha"],
  ["investigation", l("Investigation", "Investigation"), "int"],
  ["medecine", l("Médecine", "Medicine"), "sag"],
  ["nature", l("Nature", "Nature"), "int"],
  ["perception", l("Perception", "Perception"), "sag"],
  ["perspicacite", l("Perspicacité", "Insight"), "sag"],
  ["persuasion", l("Persuasion", "Persuasion"), "cha"],
  ["religion", l("Religion", "Religion"), "int"],
  ["representation", l("Représentation", "Performance"), "cha"],
  ["supercherie", l("Supercherie", "Deception"), "cha"],
  ["survie", l("Survie", "Survival"), "sag"],
];

const CONDITIONS = [
  l("À terre", "Prone"),
  l("Agrippé", "Grappled"),
  l("Assourdi", "Deafened"),
  l("Aveuglé", "Blinded"),
  l("Charmé", "Charmed"),
  l("Effrayé", "Frightened"),
  l("Empoisonné", "Poisoned"),
  l("Entravé", "Restrained"),
  l("Étourdi", "Stunned"),
  l("Inconscient", "Unconscious"),
  l("Invisible", "Invisible"),
  l("Neutralisé", "Incapacitated"),
  l("Paralysé", "Paralyzed"),
  l("Pétrifié", "Petrified"),
  l("Concentration", "Concentrating"),
];

const slots = (level: number) => ({
  key: `emplacements_${level}`,
  label: l(`Emplacements niv. ${level}`, `Level ${level} slots`),
  type: "gauge" as const,
  color: "violet" as const,
  show: ["session" as const, "table" as const],
  gmEdit: true,
});

export const DND_2024: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["classe", "niveau", "espece"],
  portraitField: "portrait",
  xpField: "xp",
  theme: "dnd",
  rests: [
    {
      key: "court",
      label: l("Repos court", "Short rest"),
      resets: [
        { field: "jets_mort", to: "empty" },
        { field: "jets_mort_succes", to: "empty" },
      ],
    },
    {
      key: "long",
      label: l("Repos long", "Long rest"),
      resets: [
        { field: "pv", to: "max" },
        { field: "des_vie", to: "max" },
        { field: "jets_mort", to: "empty" },
        { field: "jets_mort_succes", to: "empty" },
        { field: "emplacements_1", to: "max" },
        { field: "emplacements_2", to: "max" },
        { field: "emplacements_3", to: "max" },
        { field: "emplacements_4", to: "max" },
        { field: "emplacements_5", to: "max" },
      ],
    },
  ],
  tabs: [
    {
      key: "fiche",
      title: l("Fiche", "Sheet"),
      // Comme la fiche officielle : un bandeau en haut, les caractéristiques à gauche, le reste à droite.
      columns: 2,
      columnWidths: [2, 3],
      sections: [
        {
          key: "identite",
          title: l("Identité", "Identity"),
          column: 0,
          columns: 4,
          fields: [
            { key: "nom", label: l("Nom du personnage", "Character name"), type: "text", span: 2 },
            { key: "niveau", label: l("Niveau", "Level"), type: "number", min: 1, max: 20, default: 1, show: ["table"] },
            { key: "xp", label: l("Points d'expérience", "Experience points"), type: "number", min: 0, default: 0 },
            { key: "historique", label: l("Historique", "Background"), type: "text" },
            { key: "classe", label: l("Classe et sous-classe", "Class and subclass"), type: "text" },
            { key: "espece", label: l("Espèce", "Species"), type: "text" },
            { key: "alignement", label: l("Alignement", "Alignment"), type: "text" },
          ],
        },
        {
          key: "combat",
          title: l("Combat", "Combat"),
          column: 0,
          columns: 4,
          fields: [
            { key: "ca", label: l("Classe d'armure", "Armor class"), type: "number", default: 10, show: ["session", "table"] },
            { key: "pv", label: l("Points de vie", "Hit points"), type: "gauge", temp: true, color: "green", span: 2, show: ["session", "table"], gmEdit: true },
            { key: "des_vie", label: l("Dés de vie", "Hit dice"), type: "dots", count: "@niveau", color: "amber", show: ["session"], help: l("Cochez les dés dépensés", "Check spent dice") },
            { key: "jets_mort_succes", label: l("Jets contre la mort (succès)", "Death saves (successes)"), type: "dots", count: 3, color: "slate", look: "diamond", show: ["session"], gmEdit: true },
            { key: "jets_mort", label: l("Jets contre la mort (échecs)", "Death saves (failures)"), type: "dots", count: 3, color: "red", look: "diamond", show: ["session", "table"], gmEdit: true },
            {
              key: "etats",
              label: l("États", "Conditions"),
              type: "select",
              multiple: true,
              options: CONDITIONS,
              span: 2,
              show: ["session", "table"],
              gmEdit: true,
            },
          ],
        },
        {
          key: "maitrise_section",
          title: l("Bonus de maîtrise", "Proficiency bonus"),
          column: 1,
          columns: 2,
          fields: [
            { key: "maitrise", label: l("Bonus de maîtrise", "Proficiency bonus"), type: "number", formula: "2 + floor((@niveau - 1) / 4)", signed: true },
            { key: "inspiration", label: l("Inspiration héroïque", "Heroic inspiration"), type: "checkbox", show: ["session"] },
          ],
        },
        {
          key: "caracteristiques",
          title: l("Caractéristiques", "Abilities"),
          column: 1,
          columns: 2,
          fields: STATS.map(([key, , label]) => ({
            key,
            label,
            type: "stat" as const,
            min: 1,
            max: 30,
            default: 10,
            mod: `floor((@${key} - 10) / 2)`,
            look: "block" as const,
            with: ["sauvegardes", "competences"],
          })),
        },
        {
          key: "sauvegardes_section",
          title: l("Jets de sauvegarde", "Saving throws"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "sauvegardes",
              label: l("Jets de sauvegarde", "Saving throws"),
              type: "skills",
              mode: "bonus",
              rankMax: 1,
              look: "nested",
              nestedLabel: l("Sauvegarde", "Saving throw"),
              total: "@stat.mod + @rank * @maitrise",
              rows: STATS.map(([key, , label]) => ({ key, label, stat: key })),
              help: l("Point coché : maîtrise", "Dot: proficient"),
            },
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "bonus",
              rankMax: 2,
              look: "nested",
              total: "@stat.mod + @rank * @maitrise",
              rows: SKILLS.map(([key, label, stat]) => ({ key, label, stat })),
              help: l("Un point : maîtrise ; deux : expertise", "One dot: proficiency; two: expertise"),
            },
          ],
        },
        {
          key: "deplacement",
          title: l("En jeu", "In play"),
          column: 2,
          columns: 4,
          fields: [
            { key: "initiative", label: l("Initiative", "Initiative"), type: "number", formula: "@dex.mod", signed: true, show: ["session", "table"] },
            { key: "vitesse", label: l("Vitesse", "Speed"), type: "number", default: 9, unit: "m", show: ["session"] },
            { key: "taille", label: l("Taille", "Size"), type: "select", options: [l("Très petite", "Tiny"), l("Petite", "Small"), l("Moyenne", "Medium"), l("Grande", "Large")] },
            {
              key: "perception_passive",
              label: l("Perception passive", "Passive perception"),
              type: "number",
              formula: "10 + @competences.perception",
              show: ["session", "table"],
            },
          ],
        },
        {
          key: "attaques_section",
          title: l("Armes et sorts mineurs offensifs", "Weapons and damage cantrips"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "attaques",
              label: l("Attaques et sorts d'attaque", "Attacks and attack spells"),
              type: "table",
              columns: [
                { key: "nom", label: l("Nom", "Name"), type: "text" },
                { key: "toucher", label: l("Bonus / DD", "Bonus / DC"), type: "text", width: 90 },
                { key: "degats", label: l("Dégâts et type", "Damage and type"), type: "dice", width: 140 },
                { key: "notes", label: l("Notes", "Notes"), type: "text" },
              ],
            },
          ],
        },
        {
          key: "traits_section",
          title: l("Aptitudes de classe, traits d'espèce et dons", "Class features, species traits and feats"),
          column: 2,
          columns: 1,
          fields: [
            { key: "capacites", label: l("Capacités de classe et d'espèce, dons", "Class and species features, feats"), type: "cards", tags: [l("Classe", "Class"), l("Espèce", "Species"), l("Don", "Feat")] },
          ],
        },
        {
          key: "formation",
          title: l("Formation aux équipements et maîtrises", "Equipment training and proficiencies"),
          column: 2,
          columns: 1,
          fields: [{ key: "maitrises", label: l("Armures, armes, outils et langues", "Armor, weapons, tools and languages"), type: "text", multiline: true }],
        },
      ],
    },
    {
      key: "magie",
      title: l("Sorts", "Spells"),
      sections: [
        {
          key: "incantation",
          title: l("Incantation", "Spellcasting"),
          columns: 3,
          fields: [
            { key: "carac_incantation", label: l("Caractéristique d'incantation", "Spellcasting ability"), type: "select", options: [l("Intelligence", "Intelligence"), l("Sagesse", "Wisdom"), l("Charisme", "Charisma")] },
            {
              key: "dd_sorts",
              label: l("DD des sorts", "Spell save DC"),
              type: "number",
              formula: "8 + @maitrise + if(@carac_incantation == \"Intelligence\", @int.mod, if(@carac_incantation == \"Charisme\" or @carac_incantation == \"Charisma\", @cha.mod, @sag.mod))",
              show: ["session"],
            },
            {
              key: "attaque_sorts",
              label: l("Attaque de sort", "Spell attack"),
              type: "number",
              signed: true,
              formula: "@maitrise + if(@carac_incantation == \"Intelligence\", @int.mod, if(@carac_incantation == \"Charisme\" or @carac_incantation == \"Charisma\", @cha.mod, @sag.mod))",
            },
          ],
        },
        {
          key: "emplacements",
          title: l("Emplacements de sorts", "Spell slots"),
          columns: 3,
          fields: [1, 2, 3, 4, 5].map(slots),
        },
        {
          key: "sorts_section",
          title: l("Sorts connus et préparés", "Known and prepared spells"),
          columns: 1,
          fields: [
            {
              key: "sorts",
              label: l("Sorts", "Spells"),
              type: "cards",
              tags: [l("Tour de magie", "Cantrip"), l("Niv. 1", "Level 1"), l("Niv. 2", "Level 2"), l("Niv. 3", "Level 3"), l("Niv. 4", "Level 4"), l("Niv. 5", "Level 5"), l("Concentration", "Concentration"), l("Rituel", "Ritual")],
              help: l("Cochez « préparé » pour un sort préparé", "Mark prepared spells as active"),
            },
          ],
        },
      ],
    },
    {
      key: "equipement",
      title: l("Profil et équipement", "Profile and equipment"),
      sections: [
        {
          key: "profil",
          title: l("Apparence et personnalité", "Appearance and personality"),
          columns: 4,
          fields: [
            { key: "portrait", label: l("Portrait", "Portrait"), type: "image" },
            { key: "apparence", label: l("Apparence et personnalité", "Appearance and personality"), type: "text", multiline: true, span: 3 },
          ],
        },
        {
          key: "bourse",
          title: l("Pièces", "Coins"),
          columns: 4,
          fields: [
            { key: "pp", label: l("Pièces de platine", "Platinum"), type: "number", min: 0 },
            { key: "po", label: l("Pièces d'or", "Gold"), type: "number", min: 0 },
            { key: "pa", label: l("Pièces d'argent", "Silver"), type: "number", min: 0 },
            { key: "pc", label: l("Pièces de cuivre", "Copper"), type: "number", min: 0 },
          ],
        },
        {
          key: "inventaire_section",
          title: l("Équipement", "Equipment"),
          columns: 1,
          fields: [
            {
              key: "inventaire",
              label: l("Inventaire", "Inventory"),
              type: "table",
              columns: [
                { key: "objet", label: l("Objet", "Item"), type: "text" },
                { key: "quantite", label: l("Qté", "Qty"), type: "number", width: 60 },
                { key: "harmonise", label: l("Harmonisé", "Attuned"), type: "checkbox", width: 90 },
                { key: "notes", label: l("Notes", "Notes"), type: "text" },
              ],
            },
          ],
        },
        {
          key: "notes_section",
          title: l("Notes", "Notes"),
          columns: 2,
          fields: [
            { key: "notes", label: l("Notes", "Notes"), type: "text", multiline: true },
            { key: "notes_privees", label: l("Pour moi seul", "Just for me"), type: "text", multiline: true, private: true },
          ],
        },
      ],
    },
  ],
};

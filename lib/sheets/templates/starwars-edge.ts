import { l, type OfficialBody } from "./helpers.ts";

/**
 * Fiche Star Wars (Aux confins de l'Empire, L'Ère de la Rébellion, Force et
 * Destinée — Edge / FFG). Les réserves de dés narratifs se calculent depuis
 * la caractéristique et le rang (mode « pool »).
 */
const STATS = [
  ["vigueur", l("Vigueur", "Brawn")],
  ["agilite", l("Agilité", "Agility")],
  ["intelligence", l("Intelligence", "Intellect")],
  ["ruse", l("Ruse", "Cunning")],
  ["volonte", l("Volonté", "Willpower")],
  ["presence", l("Présence", "Presence")],
] as const;

const COMBAT = l("Compétences de combat", "Combat skills");
const KNOWLEDGE = l("Compétences de connaissance", "Knowledge skills");

const SKILLS: [string, ReturnType<typeof l>, string, ReturnType<typeof l>?][] = [
  ["astrogation", l("Astrogation", "Astrogation"), "intelligence"],
  ["athletisme", l("Athlétisme", "Athletics"), "vigueur"],
  ["calme", l("Calme", "Cool"), "presence"],
  ["charme", l("Charme", "Charm"), "presence"],
  ["coercition", l("Coercition", "Coercion"), "volonte"],
  ["commandement", l("Commandement", "Leadership"), "presence"],
  ["coordination", l("Coordination", "Coordination"), "agilite"],
  ["discretion", l("Discrétion", "Stealth"), "agilite"],
  ["escamotage", l("Escamotage", "Skulduggery"), "ruse"],
  ["informatique", l("Informatique", "Computers"), "intelligence"],
  ["mecanique", l("Mécanique", "Mechanics"), "intelligence"],
  ["medecine", l("Médecine", "Medicine"), "intelligence"],
  ["negociation", l("Négociation", "Negotiation"), "presence"],
  ["perception", l("Perception", "Perception"), "ruse"],
  ["pilotage_planetaire", l("Pilotage (planétaire)", "Piloting (Planetary)"), "agilite"],
  ["pilotage_spatial", l("Pilotage (spatial)", "Piloting (Space)"), "agilite"],
  ["resistance", l("Résistance", "Resilience"), "vigueur"],
  ["survie", l("Survie", "Survival"), "ruse"],
  ["systeme_d", l("Système D", "Streetwise"), "ruse"],
  ["tromperie", l("Tromperie", "Deception"), "ruse"],
  ["vigilance", l("Vigilance", "Vigilance"), "volonte"],
  ["artillerie", l("Artillerie", "Gunnery"), "agilite", COMBAT],
  ["distance_legere", l("Distance (armes légères)", "Ranged (Light)"), "agilite", COMBAT],
  ["distance_lourde", l("Distance (armes lourdes)", "Ranged (Heavy)"), "agilite", COMBAT],
  ["corps_a_corps", l("Corps à corps", "Brawl"), "vigueur", COMBAT],
  ["armes_blanches", l("Armes blanches", "Melee"), "vigueur", COMBAT],
  ["culture_bordure", l("Connaissance (Bordure Extérieure)", "Knowledge (Outer Rim)"), "intelligence", KNOWLEDGE],
  ["culture_pegre", l("Connaissance (Pègre)", "Knowledge (Underworld)"), "intelligence", KNOWLEDGE],
  ["culture_xenologie", l("Connaissance (Xénologie)", "Knowledge (Xenology)"), "intelligence", KNOWLEDGE],
  ["culture_noyau", l("Connaissance (Mondes du Noyau)", "Knowledge (Core Worlds)"), "intelligence", KNOWLEDGE],
  ["culture_education", l("Connaissance (Éducation)", "Knowledge (Education)"), "intelligence", KNOWLEDGE],
  ["culture_lore", l("Connaissance (Savoir)", "Knowledge (Lore)"), "intelligence", KNOWLEDGE],
];

export const STARWARS_EDGE: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["carriere", "specialisation", "espece"],
  portraitField: "portrait",
  xpField: "xp_total",
  theme: "starwars",
  tabs: [
    {
      key: "fiche",
      title: l("Fiche", "Sheet"),
      // Les deux colonnes du livret : identité, caractéristiques et compétences à gauche ; seuils, armes et matériel à droite.
      columns: 2,
      sections: [
        {
          key: "identite",
          title: l("Feuille de personnage", "Character sheet"),
          column: 1,
          columns: 4,
          fields: [
            { key: "nom", label: l("Nom du personnage", "Character name"), type: "text", span: 3 },
            { key: "portrait", label: l("Portrait", "Portrait"), type: "image" },
            { key: "espece", label: l("Espèce", "Species"), type: "text", span: 2 },
            { key: "carriere", label: l("Carrière", "Career"), type: "text", span: 2 },
            { key: "specialisation", label: l("Spécialisations", "Specializations"), type: "text", span: 4 },
          ],
        },
        {
          key: "caracteristiques",
          title: l("Caractéristiques", "Characteristics"),
          column: 1,
          columns: 3,
          fields: STATS.map(([key, label]) => ({ key, label, type: "stat" as const, min: 1, max: 6, default: 2, look: "medallion" as const })),
        },
        {
          key: "competences_section",
          title: l("Compétences", "Skills"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "pool",
              rankMax: 5,
              custom: true,
              look: "table",
              rows: SKILLS.map(([key, label, stat, group]) => ({ key, label, stat, ...(group ? { group } : {}) })),
              help: l("Dés jaunes : maîtrise ; verts : aptitude", "Yellow: proficiency; green: ability"),
            },
          ],
        },
        {
          key: "seuils",
          title: l("Seuils", "Thresholds"),
          column: 2,
          columns: 2,
          fields: [
            { key: "encaissement", label: l("Valeur d'encaissement", "Soak value"), type: "number", formula: "@vigueur + @armure_encaissement", show: ["session", "table"] },
            { key: "blessures", label: l("Blessures", "Wounds"), type: "gauge", inverted: true, color: "red", look: "threshold", show: ["session", "table"], gmEdit: true },
            { key: "stress", label: l("Stress", "Strain"), type: "gauge", inverted: true, color: "amber", look: "threshold", show: ["session", "table"], gmEdit: true },
            { key: "armure_encaissement", label: l("Encaissement de l'armure", "Armor soak"), type: "number", default: 0, min: 0 },
            { key: "defense_melee", label: l("Défense (mêlée)", "Defense (melee)"), type: "number", default: 0, min: 0, show: ["table"] },
            { key: "defense_distance", label: l("Défense (distance)", "Defense (ranged)"), type: "number", default: 0, min: 0, show: ["table"] },
            {
              key: "critiques",
              label: l("Blessures critiques", "Critical injuries"),
              type: "table",
              span: 2,
              show: ["table"],
              gmEdit: true,
              columns: [
                { key: "nom", label: l("Blessure", "Injury"), type: "text" },
                { key: "gravite", label: l("Gravité", "Severity"), type: "select", options: [l("Facile", "Easy"), l("Moyenne", "Average"), l("Difficile", "Hard"), l("Intimidante", "Daunting")], width: 110 },
              ],
            },
          ],
        },
        {
          key: "experience",
          title: l("Expérience", "Experience"),
          column: 2,
          columns: 3,
          fields: [
            { key: "xp_total", label: l("XP totale", "Total XP"), type: "number", min: 0, default: 0 },
            { key: "xp_depense", label: l("XP dépensée", "Spent XP"), type: "number", min: 0, default: 0 },
            { key: "xp_dispo", label: l("XP disponible", "Available XP"), type: "number", formula: "@xp_total - @xp_depense", show: ["session"] },
          ],
        },
        {
          key: "armes_section",
          title: l("Armes et équipement", "Weapons and equipment"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "armes",
              label: l("Armes", "Weapons"),
              type: "table",
              detail: "special",
              columns: [
                { key: "nom", label: l("Arme", "Weapon"), type: "text" },
                { key: "competence", label: l("Compétence", "Skill"), type: "text", width: 190, suggest: "competences" },
                { key: "portee", label: l("Portée", "Range"), type: "select", options: [l("Engagé", "Engaged"), l("Courte", "Short"), l("Moyenne", "Medium"), l("Longue", "Long"), l("Extrême", "Extreme")], width: 100 },
                { key: "degats", label: l("Dég.", "Dam."), type: "number", width: 56 },
                { key: "critique", label: l("Crit.", "Crit"), type: "number", width: 56 },
                { key: "reserve", label: l("Réserve", "Pool"), type: "dice", width: 96, from: { column: "competence" } },
                { key: "special", label: l("Spécial", "Special"), type: "text", multiline: true },
              ],
            },
          ],
        },
        {
          key: "materiel",
          title: l("Matériel, équipement et autres objets", "Gear, equipment and other items"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "equipement",
              label: l("Équipement", "Gear"),
              type: "table",
              columns: [
                { key: "objet", label: l("Objet", "Item"), type: "text" },
                { key: "encombrement", label: l("Enc.", "Enc."), type: "number", width: 60 },
                { key: "notes", label: l("Notes", "Notes"), type: "text" },
              ],
            },
          ],
        },
        {
          key: "obligation_argent",
          title: l("Obligation et crédits", "Obligation and credits"),
          column: 2,
          columns: 3,
          fields: [
            { key: "obligation_type", label: l("Obligation", "Obligation"), type: "text" },
            { key: "obligation", label: l("Valeur d'obligation", "Obligation value"), type: "number", min: 0, show: ["table"] },
            { key: "credits", label: l("Crédits", "Credits"), type: "number", min: 0, default: 0, show: ["session"] },
          ],
        },
      ],
    },
    {
      key: "progression",
      title: l("Talents", "Talents"),
      sections: [
        {
          key: "talents_section",
          title: l("Talents", "Talents"),
          columns: 1,
          fields: [{ key: "talents", label: l("Talents", "Talents"), type: "cards", tags: [l("Actif", "Active"), l("Passif", "Passive"), l("Classé", "Ranked")] }],
        },
        {
          key: "motivation",
          title: l("Motivation", "Motivation"),
          columns: 1,
          fields: [{ key: "motivation", label: l("Motivation", "Motivation"), type: "text", multiline: true }],
        },
      ],
    },
    {
      key: "equipement",
      title: l("Vaisseau et notes", "Ship and notes"),
      sections: [
        {
          key: "vaisseau_section",
          title: l("Vaisseau", "Ship"),
          columns: 1,
          fields: [{ key: "vaisseau", label: l("Vaisseau", "Ship"), type: "text", multiline: true }],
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

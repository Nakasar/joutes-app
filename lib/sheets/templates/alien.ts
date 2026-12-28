import { l, type OfficialBody, type OfficialField } from "./helpers.ts";

/**
 * Fiche d'Alien, le jeu de rôle, 1re édition (Free League 2019, VF Arkhane
 * Asylum), d'après les feuilles officielles de personnage et de vaisseau. Les
 * termes français sont ceux de la feuille VF. L'Evolved Edition calcule la
 * Santé autrement : elle aura son propre modèle.
 */
const ATTRIBUTES: [string, ReturnType<typeof l>][] = [
  ["force", l("Force", "Strength")],
  ["agilite", l("Agilité", "Agility")],
  ["esprit", l("Esprit", "Wits")],
  ["empathie", l("Empathie", "Empathy")],
];

/** Dans l'ordre de la feuille, autour de chaque attribut. */
const SKILLS: [string, ReturnType<typeof l>, string][] = [
  ["machines_lourdes", l("Machines lourdes", "Heavy machinery"), "force"],
  ["combat_rapproche", l("Combat rapproché", "Close combat"), "force"],
  ["endurance", l("Endurance", "Stamina"), "force"],
  ["combat_distance", l("Combat à distance", "Ranged combat"), "agilite"],
  ["mobilite", l("Mobilité", "Mobility"), "agilite"],
  ["pilotage", l("Pilotage", "Piloting"), "agilite"],
  ["observation", l("Observation", "Observation"), "esprit"],
  ["survie", l("Survie", "Survival"), "esprit"],
  ["comtech", l("Comtech", "Comtech"), "esprit"],
  ["commandement", l("Commandement", "Command"), "empathie"],
  ["manipulation", l("Manipulation", "Manipulation"), "empathie"],
  ["soins_medicaux", l("Soins médicaux", "Medical aid"), "empathie"],
];

const text = (key: string, label: ReturnType<typeof l>, more: Partial<{ multiline: boolean; span: number; help: ReturnType<typeof l> }> = {}): OfficialField => ({ key, label, type: "text", ...more });
const octagon = (key: string, label: ReturnType<typeof l>, more: Partial<{ min: number; signed: boolean; help: ReturnType<typeof l>; formula: string; show: ("session" | "table")[]; gmEdit: boolean }> = {}): OfficialField => ({ key, label, type: "number", look: "octagon", ...more });
const state = (key: string, label: ReturnType<typeof l>): OfficialField => ({ key, label, type: "checkbox", show: ["session", "table"], gmEdit: true });

export const ALIEN: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["carriere"],
  portraitField: "portrait_image",
  xpField: "px",
  theme: "alien",
  tabs: [
    {
      key: "personnage",
      title: l("Personnage", "Character"),
      columns: 3,
      columnWidths: [3, 6, 3],
      sections: [
        {
          key: "portrait",
          title: "",
          column: 1,
          columns: 1,
          fields: [{ key: "portrait_image", label: l("Portrait", "Portrait"), type: "image" }],
        },
        {
          key: "objectifs",
          title: l("Objectifs personnels", "Personal agenda"),
          column: 1,
          columns: 1,
          fields: [text("objectifs_personnels", l("Objectifs personnels", "Personal agenda"), { multiline: true })],
        },
        {
          key: "relations",
          title: l("Relations", "Relationships"),
          column: 1,
          columns: 1,
          fields: [text("camarade", l("Camarade", "Buddy")), text("rival", l("Rival", "Rival"))],
        },
        {
          key: "stress_section",
          title: l("Niveau de stress", "Stress level"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "stress",
              label: l("Niveau de stress", "Stress level"),
              type: "gauge",
              max: 10,
              inverted: true,
              color: "amber",
              look: "boxes",
              help: l("Autant de dés de stress s'ajoutent à chaque test", "Add that many stress dice to every roll"),
              show: ["session", "table"],
              gmEdit: true,
            },
          ],
        },
        {
          key: "sante_section",
          title: l("Santé", "Health"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "sante",
              label: l("Santé", "Health"),
              type: "gauge",
              max: "@force + @bonus_sante",
              color: "green",
              look: "boxes",
              help: l("Maximum : la Force, plus le bonus éventuel", "Maximum: Strength, plus any bonus"),
              show: ["session", "table"],
              gmEdit: true,
            },
            { key: "bonus_sante", label: l("Bonus au maximum (talent)", "Bonus to maximum (talent)"), type: "number", default: 0 },
          ],
        },
        {
          key: "radiations_section",
          title: l("Radiations", "Radiation"),
          column: 1,
          columns: 1,
          fields: [{ key: "radiations", label: l("Radiations", "Radiation"), type: "gauge", max: 10, inverted: true, color: "violet", look: "boxes", show: ["session", "table"], gmEdit: true }],
        },
        {
          key: "blessures_section",
          title: l("Blessures critiques", "Critical injuries"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "blessures_critiques",
              label: l("Blessures critiques", "Critical injuries"),
              type: "table",
              detail: "effet",
              columns: [
                { key: "nom", label: l("Blessure", "Injury"), type: "text" },
                { key: "effet", label: l("Effets et guérison", "Effects and healing"), type: "text", multiline: true },
              ],
              show: ["session"],
              gmEdit: true,
            },
          ],
        },
        {
          key: "etats",
          title: l("États", "Conditions"),
          column: 1,
          columns: 1,
          fields: [
            state("affame", l("Affamé·e", "Starving")),
            state("deshydrate", l("Déshydraté·e", "Dehydrated")),
            state("epuise", l("Épuisé·e", "Exhausted")),
            state("gele", l("Gelé·e", "Freezing")),
          ],
        },
        {
          key: "identite",
          title: "",
          column: 2,
          columns: 1,
          fields: [text("nom", l("Nom", "Name")), text("carriere", l("Carrière", "Career")), text("apparence", l("Apparence", "Appearance"), { multiline: true })],
        },
        {
          key: "attributs",
          title: l("Attributs et compétences", "Attributes and skills"),
          column: 2,
          columns: 1,
          arrange: "compass",
          fields: [
            ...ATTRIBUTES.map(([key, label]): OfficialField => ({ key, label, type: "stat", min: 0, max: 10, default: 2, look: "octagon", with: ["competences"], show: ["session"] })),
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "bonus",
              rankMax: 5,
              total: "@stat + @rank",
              dice: true,
              look: "nested",
              rows: SKILLS.map(([key, label, stat]) => ({ key, label, stat })),
            },
          ],
        },
        {
          key: "protection_section",
          title: l("Protection", "Armor"),
          column: 2,
          columns: 2,
          fields: [text("protection", l("Armure portée", "Armor worn")), { key: "protection_valeur", label: l("Valeur", "Rating"), type: "number", min: 0, show: ["session"] }],
        },
        {
          key: "armes_section",
          title: l("Armes", "Weapons"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "armes",
              label: l("Armes", "Weapons"),
              type: "table",
              columns: [
                { key: "nom", label: l("Arme", "Weapon"), type: "text" },
                { key: "bonus", label: l("Bonus", "Bonus"), type: "text", width: 60 },
                { key: "degats", label: l("Dégâts", "Damage"), type: "text", width: 66 },
                { key: "portee", label: l("Portée", "Range"), type: "text", width: 100 },
                { key: "poids", label: l("Poids", "Weight"), type: "number", width: 64 },
              ],
              show: ["session"],
            },
          ],
        },
        {
          key: "consommables",
          title: l("Consommables", "Consumables"),
          column: 2,
          columns: 2,
          fields: [
            octagon("air", l("Air", "Air"), { min: 0, show: ["session"] }),
            octagon("nourriture", l("Nourriture", "Food"), { min: 0, show: ["session"] }),
            octagon("energie", l("Énergie", "Power"), { min: 0, show: ["session"] }),
            octagon("eau", l("Eau", "Water"), { min: 0, show: ["session"] }),
          ],
        },
        {
          key: "encombrement_section",
          title: l("Encombrement", "Encumbrance"),
          column: 2,
          columns: 2,
          fields: [
            octagon("charge", l("Porté", "Carried"), { formula: "sum(@equipement.poids) + sum(@armes.poids)", help: l("Somme des poids de l'équipement et des armes", "Total weight of gear and weapons") }),
            octagon("encombrement", l("Limite", "Limit"), { formula: "@force * 2", help: l("Deux fois la Force", "Twice your Strength") }),
          ],
        },
        {
          key: "talents_section",
          title: l("Talents", "Talents"),
          column: 3,
          columns: 1,
          fields: [{ key: "talents", label: l("Talents", "Talents"), type: "cards", tags: [l("Carrière", "Career"), l("Général", "General")], show: ["session"] }],
        },
        {
          key: "progression",
          title: l("Points d'expérience", "Experience points"),
          column: 3,
          columns: 1,
          fields: [octagon("px", l("À dépenser", "To spend"), { min: 0, help: l("5 points pour un niveau de compétence ou un talent", "5 points for a skill level or a talent") })],
        },
        {
          key: "recit",
          title: l("Points de récit", "Story points"),
          column: 3,
          columns: 1,
          fields: [{ key: "points_recit", label: l("Points de récit", "Story points"), type: "dots", count: 3, color: "cyan", look: "square", show: ["session", "table"], gmEdit: true }],
        },
        {
          key: "minuscules",
          title: l("Objets minuscules", "Tiny items"),
          column: 3,
          columns: 1,
          fields: [text("objets_minuscules", l("Objets minuscules", "Tiny items"), { multiline: true })],
        },
        {
          key: "fetiche",
          title: l("Objet fétiche", "Signature item"),
          column: 3,
          columns: 1,
          fields: [text("objet_fetiche", l("Objet fétiche", "Signature item"))],
        },
        {
          key: "equipement_section",
          title: l("Équipement", "Gear"),
          column: 3,
          columns: 1,
          fields: [
            {
              key: "equipement",
              label: l("Équipement", "Gear"),
              type: "table",
              help: l("Poids : 1 pour un objet normal, ½ (0,5) pour un léger, 2 ou plus pour un lourd", "Weight: 1 for a regular item, ½ (0.5) for a light one, 2 or more for a heavy one"),
              columns: [
                { key: "nom", label: l("Objet", "Item"), type: "text" },
                { key: "poids", label: l("Poids", "Weight"), type: "number", width: 64 },
              ],
            },
          ],
        },
        {
          key: "notes_section",
          title: l("Notes", "Notes"),
          column: 0,
          columns: 1,
          fields: [{ key: "notes_privees", label: l("Pour moi seul", "Just for me"), type: "text", multiline: true, private: true }],
        },
      ],
    },
    {
      key: "vaisseau",
      title: l("Vaisseau", "Ship"),
      columns: 3,
      columnWidths: [1, 1, 1],
      sections: [
        {
          key: "v_modules_section",
          title: l("Modules internes", "Internal modules"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "v_modules",
              label: l("Modules internes", "Internal modules"),
              type: "table",
              columns: [
                { key: "nom", label: l("Module", "Module"), type: "text" },
                { key: "taille", label: l("Taille", "Size"), type: "text", width: 72 },
              ],
            },
          ],
        },
        {
          key: "v_location_section",
          title: l("Coût de location", "Lease cost"),
          column: 1,
          columns: 1,
          fields: [text("v_location", l("Coût de location", "Lease cost"))],
        },
        {
          key: "v_identite",
          title: "",
          column: 2,
          columns: 1,
          fields: [text("v_nom", l("Nom", "Name")), text("v_constructeur", l("Constructeur", "Manufacturer")), text("v_ia", l("I.A.", "AI"))],
        },
        {
          key: "v_caracteristiques",
          title: l("Caractéristiques", "Ship stats"),
          column: 2,
          columns: 2,
          fields: [
            octagon("v_equipage", l("Équipage", "Crew"), { min: 0 }),
            octagon("v_passagers", l("Passagers", "Passengers"), { min: 0 }),
            octagon("v_longueur", l("Longueur (m)", "Length (m)"), { min: 0 }),
            octagon("v_supraluminique", l("Cadence supraluminique", "FTL rating"), { min: 0 }),
            octagon("v_signature", l("Signature", "Signature"), { signed: true }),
            octagon("v_propulseurs", l("Propulseurs", "Thrusters"), { signed: true }),
            octagon("v_coque", l("Coque", "Hull"), { min: 0 }),
            octagon("v_protection", l("Protection", "Armor"), { min: 0 }),
          ],
        },
        {
          key: "v_degats_section",
          title: l("Dégâts", "Damage"),
          column: 2,
          columns: 1,
          fields: [{ key: "v_degats", label: l("Dégâts", "Damage"), type: "gauge", max: 10, inverted: true, color: "red", look: "boxes", gmEdit: true }],
        },
        {
          key: "v_journal_section",
          title: l("Journal de bord", "Ship's log"),
          column: 3,
          columns: 1,
          fields: [
            {
              key: "v_journal",
              label: l("Journal de bord", "Ship's log"),
              type: "table",
              columns: [
                { key: "date", label: l("Date", "Date"), type: "text", width: 110 },
                { key: "lieu", label: l("Lieu", "Location"), type: "text" },
              ],
            },
          ],
        },
        ...(
          [
            ["v_avaries_mineures", l("Avarie mineure", "Minor component damage"), l("Avarie", "Component"), 1],
            ["v_ameliorations", l("Améliorations", "Upgrades"), l("Amélioration", "Upgrade"), 2],
            ["v_avaries_majeures", l("Avarie majeure", "Major component damage"), l("Avarie", "Component"), 3],
          ] as [string, ReturnType<typeof l>, ReturnType<typeof l>, number][]
        ).map(([key, title, item, column]) => ({
          key: `${key}_section`,
          title,
          column,
          columns: 1,
          fields: [
            {
              key,
              label: title,
              type: "table" as const,
              detail: "effet",
              columns: [
                { key: "nom", label: item, type: "text" as const },
                { key: "effet", label: l("Effet", "Effect"), type: "text" as const, multiline: true },
              ],
            },
          ],
        })),
        {
          key: "v_armement_section",
          title: l("Armement", "Armaments"),
          column: 0,
          columns: 1,
          fields: [
            {
              key: "v_armement",
              label: l("Armement", "Armaments"),
              type: "table",
              columns: [
                { key: "nom", label: l("Arme", "Weapon"), type: "text" },
                { key: "bonus", label: l("Bonus", "Bonus"), type: "text", width: 80 },
                { key: "degats", label: l("Dégâts", "Damage"), type: "text", width: 90 },
                { key: "portee", label: l("Portée", "Range"), type: "text", width: 120 },
                { key: "taille", label: l("Taille", "Size"), type: "text", width: 80 },
              ],
            },
          ],
        },
      ],
    },
  ],
};

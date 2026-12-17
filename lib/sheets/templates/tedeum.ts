import { l, type OfficialBody, type OfficialField } from "./helpers.ts";

/**
 * Fiche de Te Deum pour un massacre (Open Sesame Games), à la façon de la
 * feuille en deux pages : identité, portrait et Providence, puis un bandeau par
 * caractéristique (dé, dé négatif, expérience, compétences), les localisations
 * et les armes. Les grâces et les biens vont dans le second onglet.
 */
type Stat = "savoir" | "sensibilite" | "entregent" | "complexion" | "puissance" | "adresse";

const STATS: [Stat, ReturnType<typeof l>][] = [
  ["savoir", l("Savoir", "Knowledge")],
  ["sensibilite", l("Sensibilité", "Sensitivity")],
  ["entregent", l("Entregent", "Savoir-faire")],
  ["complexion", l("Complexion", "Constitution")],
  ["puissance", l("Puissance", "Might")],
  ["adresse", l("Adresse", "Dexterity")],
];

/**
 * Les compétences de base, en gras sous leur caractéristique : leur score suit
 * le niveau de la caractéristique (livre de base p. 35 et 45). Pour l'Adresse,
 * les deux tables du livre divergent : on suit celle de la p. 35 (Course et
 * Initiative de 1 à 6), que confirme l'exemple de Pasquier (Leste, Initiative 4).
 */
const LEVEL = [1, 2, 3, 4, 5, 6];
const BASE_SKILLS: Record<string, number[]> = {
  memoriser: LEVEL,
  perception: LEVEL,
  charme: LEVEL,
  endurance: LEVEL,
  effort: LEVEL,
  course: LEVEL,
  initiative: LEVEL,
  bonus_degats: [-2, -1, 0, 1, 2, 3],
  armure_lourde: [1, 3, 5, 7, 9, 11],
  actions_tour: [1, 2, 2, 3, 3, 4],
};

/** Les compétences imprimées sur la feuille ; en gras, celles qui découlent de la caractéristique. */
const SKILLS: [string, ReturnType<typeof l>, Stat, boolean?][] = [
  ["memoriser", l("Mémoriser", "Memorise"), "savoir", true],
  ["perception", l("Perception", "Perception"), "sensibilite", true],
  ["composition_musicale", l("Composition musicale", "Musical composition"), "sensibilite"],
  ["cuisine", l("Cuisine", "Cooking"), "sensibilite"],
  ["dessin", l("Dessin", "Drawing"), "sensibilite"],
  ["enluminure", l("Enluminure", "Illumination"), "sensibilite"],
  ["evaluation", l("Évaluation", "Appraisal"), "sensibilite"],
  ["instrument", l("Instrument de musique", "Musical instrument"), "sensibilite"],
  ["litterature", l("Littérature", "Literature"), "sensibilite"],
  ["lutherie", l("Lutherie", "Lutherie"), "sensibilite"],
  ["maquillage", l("Maquillage", "Make-up"), "sensibilite"],
  ["navigation", l("Navigation", "Navigation"), "sensibilite"],
  ["orientation", l("Orientation", "Orientation"), "sensibilite"],
  ["peinture", l("Peinture", "Painting"), "sensibilite"],
  ["perspicacite", l("Perspicacité", "Insight"), "sensibilite"],
  ["pistage", l("Pistage", "Tracking"), "sensibilite"],
  ["sculpture", l("Sculpture", "Sculpture"), "sensibilite"],
  ["venerie", l("Vénerie", "Venery"), "sensibilite"],
  ["charme", l("Charme", "Charm"), "entregent", true],
  ["baratin", l("Baratin", "Fast talk"), "entregent"],
  ["chant", l("Chant", "Singing"), "entregent"],
  ["comedie", l("Comédie", "Acting"), "entregent"],
  ["commander", l("Commander", "Command"), "entregent"],
  ["criee", l("Criée", "Crying wares"), "entregent"],
  ["danse", l("Danse", "Dance"), "entregent"],
  ["discretion", l("Discrétion", "Stealth"), "entregent"],
  ["dressage", l("Dressage", "Animal training"), "entregent"],
  ["eloquence", l("Éloquence", "Eloquence"), "entregent"],
  ["enseigner", l("Enseigner", "Teaching"), "entregent"],
  ["marchandage", l("Marchandage", "Haggling"), "entregent"],
  ["mendier", l("Mendier", "Begging"), "entregent"],
  ["pose", l("Pose", "Posing"), "entregent"],
  ["endurance", l("Endurance", "Endurance"), "complexion", true],
  ["canotage", l("Canotage", "Boating"), "complexion"],
  ["dive_bouteille", l("Dive bouteille", "Drinking"), "complexion"],
  ["menuiserie", l("Menuiserie", "Carpentry"), "complexion"],
  ["natation", l("Natation", "Swimming"), "complexion"],
  ["travail_cuir", l("Travail du cuir", "Leatherwork"), "complexion"],
  ["verrerie", l("Verrerie", "Glasswork"), "complexion"],
  ["bonus_degats", l("Bonus aux dégâts", "Damage bonus"), "puissance", true],
  ["armure_lourde", l("Port d'armure lourde", "Heavy armour"), "puissance", true],
  ["effort", l("Effort", "Effort"), "puissance", true],
  ["armes_hast", l("Armes d'hast", "Polearms"), "puissance"],
  ["bagarre", l("Bagarre", "Brawling"), "puissance"],
  ["forcer", l("Forcer", "Forcing"), "puissance"],
  ["lutte", l("Lutte", "Wrestling"), "puissance"],
  ["saut", l("Saut", "Jumping"), "puissance"],
  ["initiative", l("Initiative", "Initiative"), "adresse", true],
  ["actions_tour", l("Actions par tour", "Actions per round"), "adresse", true],
  ["course", l("Course", "Running"), "adresse", true],
];

/** Les zones du d20, dans l'ordre de la silhouette (de haut en bas, de gauche à droite). */
const ZONES = [
  { key: "main_droite", label: l("Main droite", "Right hand"), range: "7" },
  { key: "tete", label: l("Tête", "Head"), range: "18-20", mod: -2, wide: true },
  { key: "main_gauche", label: l("Main gauche", "Left hand"), range: "8" },
  { key: "bras_droit", label: l("Bras droit", "Right arm"), range: "9-10", mod: -1 },
  { key: "corps", label: l("Corps", "Body"), range: "13-17", mod: -2, wide: true },
  { key: "bras_gauche", label: l("Bras gauche", "Left arm"), range: "11-12", mod: -1 },
  { key: "pied_droit", label: l("Pied droit", "Right foot"), range: "1" },
  { key: "jambe_droite", label: l("Jambe droite", "Right leg"), range: "3-4", mod: -1 },
  { key: "jambe_gauche", label: l("Jambe gauche", "Left leg"), range: "5-6", mod: -1 },
  { key: "pied_gauche", label: l("Pied gauche", "Left foot"), range: "2" },
];

/**
 * La table des scores du livre de base : 1, 2, 3, 4 à 6, 7 à 11, 12 et plus.
 * Chaque palier donne un qualificatif, le dé, le dé négatif et l'attribut
 * propre à la caractéristique (Savoir 5 : Bon, D10, D8, Lettré).
 */
const SCORE_STEPS = [2, 3, 4, 7, 12];
const QUALITIES = ["Mauvais", "Médiocre", "Correct", "Bon", "Excellent", "Admirable"];
const DICE = ["D4", "D6", "D8", "D10", "D12", "D20"];
const ATTRIBUTES: Record<Stat, string[]> = {
  savoir: ["Sot", "Limité", "Mêlé", "Lettré", "Docte", "Humaniste"],
  sensibilite: ["Obtus", "Étriqué", "Ouvert", "Fin", "Subtil", "Spirituel"],
  entregent: ["Rustaud", "Fruste", "Badin", "Disert", "Galant", "Sémillant"],
  complexion: ["Anémique", "Languide", "Dispos", "Gaillard", "Sanguin", "Aguerri"],
  puissance: ["Menu", "Délicat", "Membru", "Vigoureux", "Musculeux", "Hercule"],
  adresse: ["Empesé", "Gauche", "Ingambe", "Leste", "Preste", "Alerte"],
};

/**
 * La formule qui lit le palier du score : `empty` sous 1, puis une valeur par
 * palier (un mot, un dé ou un nombre).
 */
export function scoreFormula(stat: string, outcomes: (string | number)[], empty: string | number = ""): string {
  const show = (value: string | number) => (typeof value === "number" ? String(value) : `"${value}"`);
  const tail = SCORE_STEPS.reduceRight((rest, step, index) => `if(@${stat} < ${step}, ${show(outcomes[index])}, ${rest})`, show(outcomes[outcomes.length - 1]));
  return `if(@${stat} < 1, ${show(empty)}, ${tail})`;
}

const statFields = STATS.flatMap(([key, label]): OfficialField[] => [
  {
    key,
    label,
    type: "stat",
    min: 0,
    max: 12,
    default: 2,
    look: "band",
    with: ["competences"],
    extras: [`attribut_${key}`, `qualite_${key}`, `de_${key}`, `de_negatif_${key}`, `xp_${key}`],
  },
  { key: `attribut_${key}`, label: l("Attribut", "Attribute"), type: "text", formula: scoreFormula(key, ATTRIBUTES[key]) },
  { key: `qualite_${key}`, label: l("Niveau", "Level"), type: "text", formula: scoreFormula(key, QUALITIES) },
  { key: `de_${key}`, label: l("Dé", "Die"), type: "dice", formula: scoreFormula(key, DICE) },
  { key: `de_negatif_${key}`, label: l("Dé négatif", "Negative die"), type: "dice", formula: scoreFormula(key, [...DICE].reverse()) },
  { key: `xp_${key}`, label: l("Expérience", "Experience"), type: "number", min: 0 },
]);

export const TE_DEUM: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["statut_social", "charges"],
  portraitField: "portrait_image",
  theme: "tedeum",
  // Chapitre VII du livre de base : l'expérience se range sous la caractéristique de la
  // compétence utilisée, et se dépense en fin de scénario (p. 291-292).
  experience: {
    pools: Object.fromEntries(STATS.map(([key]) => [key, `xp_${key}`])),
    steps: SCORE_STEPS.map((min, index) => ({ min, cost: [10, 10, 10, 30, 50][index] })),
    statMode: "level",
    skills: "competences",
    graces: { count: "graces_nombre", cost: 10 },
    log: "journal_experience",
  },
  tabs: [
    {
      key: "fiche",
      title: l("Fiche", "Sheet"),
      columns: 2,
      columnWidths: [1, 1],
      sections: [
        {
          key: "identite",
          title: "",
          column: 0,
          columns: 4,
          fields: [
            { key: "nom", label: l("Nom", "Name"), type: "text", span: 2 },
            { key: "genre", label: l("Genre", "Gender"), type: "text" },
            { key: "age", label: l("Âge", "Age"), type: "number", min: 0, unit: l("ans", "years") },
            { key: "origine_sociale", label: l("Origine sociale", "Social origin"), type: "text", span: 2 },
            { key: "statut_social", label: l("Statut social", "Social status"), type: "text", span: 2 },
            { key: "charges", label: l("Charges et titres", "Offices and titles"), type: "text", span: 4 },
          ],
        },
        {
          key: "portrait",
          title: "",
          column: 1,
          columns: 1,
          fields: [{ key: "portrait_image", label: l("Portrait", "Portrait"), type: "image" }],
        },
        {
          key: "providence_section",
          title: "",
          column: 2,
          columns: 1,
          fields: [
            {
              key: "providence",
              label: l("Providence", "Providence"),
              type: "select",
              look: "checks",
              options: [
                l("Dans la main de Dieu (D20)", "In the hand of God (D20)"),
                l("Oint(e) du Seigneur (D12)", "Anointed of the Lord (D12)"),
                l("Animé(e) par la Grâce (D10)", "Moved by Grace (D10)"),
                l("Bon(ne) Samaritain(e) (D8)", "Good Samaritan (D8)"),
                l("Fils/Fille prodigue (D6)", "Prodigal son/daughter (D6)"),
                l("Pauvre pécheur / pécheresse (D4)", "Poor sinner (D4)"),
                l("Brebis égarée (aucun dé)", "Lost sheep (no die)"),
              ],
              show: ["session", "table"],
            },
            { key: "bienveillance", label: l("Bienveillance", "Benevolence"), type: "number", min: 0, show: ["session"] },
          ],
        },
        {
          key: "caracteristiques",
          title: l("Caractéristiques et compétences", "Characteristics and skills"),
          column: 0,
          columns: 1,
          fields: [
            ...statFields,
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "rank",
              rankMax: 20,
              marks: true,
              marksLabel: l("Cochée", "Ticked"),
              custom: true,
              look: "nested",
              rows: SKILLS.map(([key, label, stat, strong]) => ({
                key,
                label,
                stat,
                ...(strong ? { strong: true } : {}),
                ...(BASE_SKILLS[key] ? { formula: scoreFormula("stat", BASE_SKILLS[key], 0) } : {}),
              })),
            },
          ],
        },
        {
          key: "blessures",
          title: l("Blessures et armures", "Wounds and armour"),
          column: 0,
          columns: 1,
          fields: [
            {
              key: "localisations",
              label: l("Localisations", "Hit locations"),
              type: "zones",
              zones: ZONES,
              hit: "@protection + @competences.endurance + @mod",
              hitLabel: l("Touché", "Hit"),
              help: l("Touché : armure + Endurance, avec le malus de la zone", "Hit: armour + Endurance, with the location's modifier"),
              show: ["session"],
              gmEdit: true,
            },
          ],
        },
        {
          key: "armes_section",
          title: l("Armes", "Weapons"),
          column: 0,
          columns: 1,
          fields: [
            {
              key: "armes",
              label: l("Armes", "Weapons"),
              type: "table",
              columns: [
                { key: "nom", label: l("Arme", "Weapon"), type: "text" },
                { key: "degats", label: l("Dégâts", "Damage"), type: "dice", width: 90 },
                { key: "bonus", label: "+", type: "text", width: 60 },
                { key: "specificites", label: l("Spécificités", "Special"), type: "text", multiline: true },
              ],
            },
          ],
        },
      ],
    },
    {
      key: "biens",
      title: l("Grâces et biens", "Graces and belongings"),
      sections: [
        {
          key: "graces_section",
          title: l("Description des grâces", "Graces"),
          columns: 1,
          fields: [
            { key: "graces_nombre", label: l("Grâces acquises", "Graces acquired"), type: "number", min: 1, default: 1, help: l("La deuxième Grâce coûte 10 points d'expérience, la troisième 20, etc.", "The second Grace costs 10 experience points, the third 20, and so on.") },
            { key: "graces", label: l("Description des grâces", "Graces"), type: "text", multiline: true },
          ],
        },
        {
          key: "experience_section",
          title: l("Dépenses d'expérience", "Experience spent"),
          columns: 1,
          fields: [
            {
              key: "journal_experience",
              label: l("Dépenses d'expérience", "Experience spent"),
              type: "table",
              help: l("Rempli par le mode expérience de la fiche", "Filled in by the sheet's experience mode"),
              columns: [
                { key: "quand", label: l("Date", "Date"), type: "text", width: 100 },
                { key: "quoi", label: l("Progression", "Progress"), type: "text" },
                { key: "cout", label: l("Coût", "Cost"), type: "number", width: 70 },
                { key: "reserve", label: l("Expérience de", "Taken from"), type: "text", width: 120 },
                { key: "cible", label: "cible", type: "text", hidden: true },
                { key: "de", label: "de", type: "number", hidden: true },
                { key: "a", label: "a", type: "number", hidden: true },
                { key: "vide", label: "vide", type: "checkbox", hidden: true },
                { key: "lot", label: "lot", type: "text", hidden: true },
                { key: "pool", label: "pool", type: "text", hidden: true },
              ],
            },
          ],
        },
        {
          key: "personne",
          title: l("Description", "Description"),
          columns: 2,
          fields: [
            { key: "description", label: l("Description", "Description"), type: "text", multiline: true },
            { key: "personnes_connues", label: l("Personnes connues", "Acquaintances"), type: "text", multiline: true },
          ],
        },
        {
          key: "possessions",
          title: l("Vêtements et objets", "Clothes and belongings"),
          columns: 2,
          fields: [
            { key: "vetements", label: l("Vêtements", "Clothes"), type: "text", multiline: true },
            { key: "objets", label: l("Objets divers", "Sundries"), type: "text", multiline: true },
          ],
        },
        {
          key: "fortune",
          title: l("Fortune", "Wealth"),
          columns: 4,
          fields: [
            { key: "ecus", label: l("Écus", "Écus"), type: "number", min: 0 },
            { key: "livres", label: l("Livres", "Livres"), type: "number", min: 0 },
            { key: "sous", label: l("Sous", "Sous"), type: "number", min: 0 },
            { key: "deniers", label: l("Deniers", "Deniers"), type: "number", min: 0 },
          ],
        },
        {
          key: "notes_section",
          title: l("Notes", "Notes"),
          columns: 1,
          fields: [{ key: "notes_privees", label: l("Pour moi seul", "Just for me"), type: "text", multiline: true, private: true }],
        },
      ],
    },
  ],
};

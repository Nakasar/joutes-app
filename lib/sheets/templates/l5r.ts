import { l, type OfficialBody } from "./helpers.ts";

/**
 * Fiche de La Légende des Cinq Anneaux, 5e édition (FFG, Edge en VF), à la
 * façon de la feuille : mode narratif (identité, anneaux en pentagone,
 * compétences par famille avec leurs approches), mode confrontation
 * (postures, attributs dérivés, armes), suivi de l'expérience, techniques.
 */
type Ring = "air" | "terre" | "feu" | "eau" | "vide";
const RINGS: Ring[] = ["air", "terre", "feu", "eau", "vide"];

const FAMILIES: { group: ReturnType<typeof l>; hint: ReturnType<typeof l>; skills: [string, ReturnType<typeof l>][]; approaches: ReturnType<typeof l>[] }[] = [
  {
    group: l("Compétences artisanales", "Artisan skills"),
    hint: l("Créer ou réparer une œuvre d'art", "Create or repair a work of art"),
    skills: [
      ["esthetique", l("Esthétique", "Aesthetics")],
      ["composition", l("Composition", "Composition")],
      ["stylisme", l("Stylisme", "Design")],
      ["forge", l("Forge", "Smithing")],
    ],
    approaches: [l("Raffiner", "Refine"), l("Restaurer", "Restore"), l("Inventer", "Invent"), l("Adapter", "Adapt"), l("S'harmoniser", "Attune")],
  },
  {
    group: l("Compétences martiales", "Martial skills"),
    hint: l("Surpasser un adversaire", "Overcome an opponent"),
    skills: [
      ["forme", l("Forme", "Fitness")],
      ["arts_martiaux_cac", l("Arts martiaux (corps à corps)", "Martial Arts [Melee]")],
      ["arts_martiaux_distance", l("Arts martiaux (distance)", "Martial Arts [Ranged]")],
      ["arts_martiaux_mains_nues", l("Arts martiaux (mains nues)", "Martial Arts [Unarmed]")],
      ["meditation", l("Méditation", "Meditation")],
      ["tactique", l("Tactique", "Tactics")],
    ],
    approaches: [l("Feinter", "Feint"), l("Résister", "Withstand"), l("Submerger", "Overwhelm"), l("Détourner", "Shift"), l("Lâcher prise", "Sacrifice")],
  },
  {
    group: l("Compétences savantes", "Scholar skills"),
    hint: l("Connaître ou récolter des informations", "Know or gather information"),
    skills: [
      ["culture", l("Culture", "Culture")],
      ["gouvernement", l("Gouvernement", "Government")],
      ["medecine", l("Médecine", "Medicine")],
      ["sentiments", l("Sentiments", "Sentiment")],
      ["theologie", l("Théologie", "Theology")],
    ],
    approaches: [l("Analyser", "Analyze"), l("Se remémorer", "Recall"), l("Théoriser", "Theorize"), l("Observer", "Survey"), l("Ressentir", "Sense")],
  },
  {
    group: l("Compétences sociales", "Social skills"),
    hint: l("Influencer autrui", "Influence others"),
    skills: [
      ["commandement", l("Commandement", "Command")],
      ["courtoisie", l("Courtoisie", "Courtesy")],
      ["jeux", l("Jeux", "Games")],
      ["representations", l("Représentations", "Performance")],
    ],
    approaches: [l("Duper", "Trick"), l("Raisonner", "Reason"), l("Inciter", "Incite"), l("Charmer", "Charm"), l("Illuminer", "Enlighten")],
  },
  {
    group: l("Compétences professionnelles", "Trade skills"),
    hint: l("Acquérir ou utiliser des ressources", "Acquire or use resources"),
    skills: [
      ["commerce", l("Commerce", "Commerce")],
      ["travail_manuel", l("Travail manuel", "Labor")],
      ["navigation", l("Navigation", "Seafaring")],
      ["magouilles", l("Magouilles", "Skulduggery")],
      ["survie", l("Survie", "Survival")],
    ],
    approaches: [l("Escroquer", "Scheme"), l("Produire", "Produce"), l("Innover", "Innovate"), l("Échanger", "Exchange"), l("Subsister", "Subsist")],
  },
];

export const L5R: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["clan", "ecole"],
  xpField: "xp_totale",
  theme: "l5r",
  headings: "side",
  tabs: [
    {
      key: "narratif",
      title: l("Mode narratif", "Narrative mode"),
      columns: 3,
      columnWidths: [5, 4, 4],
      sections: [
        {
          key: "identite",
          title: l("Identité", "Identity"),
          column: 1,
          columns: 2,
          fields: [
            { key: "nom", label: l("Nom du personnage", "Character name"), type: "text", span: 2 },
            { key: "joueur", label: l("Nom du joueur", "Player name"), type: "text", span: 2 },
            { key: "clan", label: l("Clan", "Clan"), type: "text" },
            { key: "famille", label: l("Famille", "Family"), type: "text" },
            { key: "ecole", label: l("École", "School"), type: "text" },
            { key: "rang_ecole", label: l("Rang d'école", "School rank"), type: "number", min: 1, max: 6, default: 1 },
            { key: "roles", label: l("Rôles", "Roles"), type: "text", span: 2 },
          ],
        },
        {
          key: "anneaux",
          title: l("Anneaux", "Rings"),
          column: 2,
          columns: 1,
          arrange: "pentagon",
          fields: [
            { key: "air", label: l("Air", "Air"), type: "stat", min: 1, max: 6, default: 2, look: "ring", color: "violet", glyph: "風", show: ["session"] },
            { key: "terre", label: l("Terre", "Earth"), type: "stat", min: 1, max: 6, default: 2, look: "ring", color: "green", glyph: "地", show: ["session"] },
            { key: "feu", label: l("Feu", "Fire"), type: "stat", min: 1, max: 6, default: 2, look: "ring", color: "amber", glyph: "火", show: ["session"] },
            { key: "eau", label: l("Eau", "Water"), type: "stat", min: 1, max: 6, default: 2, look: "ring", color: "cyan", glyph: "水", show: ["session"] },
            { key: "vide", label: l("Vide", "Void"), type: "stat", min: 1, max: 6, default: 1, look: "ring", color: "slate", glyph: "空", show: ["session"] },
          ],
        },
        {
          key: "position_sociale",
          title: l("Position sociale", "Social standing"),
          column: 3,
          columns: 3,
          fields: [
            { key: "honneur", label: l("Honneur", "Honor"), type: "number", min: 0, max: 100, default: 40, look: "ring", show: ["table"] },
            { key: "gloire", label: l("Gloire", "Glory"), type: "number", min: 0, max: 100, default: 40, look: "ring", show: ["table"] },
            { key: "statut", label: l("Statut", "Status"), type: "number", min: 0, max: 100, default: 30, look: "ring", show: ["table"] },
            { key: "ninjo", label: l("Ninjō", "Ninjō"), type: "text", multiline: true, span: 3 },
            { key: "giri", label: l("Giri", "Giri"), type: "text", multiline: true, span: 3 },
          ],
        },
        {
          key: "competences_section",
          title: l("Compétences", "Skills"),
          column: 1,
          band: true,
          columns: 1,
          fields: [
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "rank",
              rankMax: 5,
              rows: FAMILIES.flatMap((family) => family.skills.map(([key, label]) => ({ key, label, group: family.group }))),
              groups: FAMILIES.map((family) => ({
                group: family.group,
                hint: family.hint,
                approaches: family.approaches.map((label, index) => ({ label, stat: RINGS[index] })),
              })),
            },
          ],
        },
        {
          key: "experience",
          title: l("Expérience", "Experience"),
          column: 2,
          columns: 3,
          fields: [
            { key: "xp_totale", label: l("Totale", "Total"), type: "number", min: 0, look: "ring" },
            { key: "xp_depensee", label: l("Dépensée", "Spent"), type: "number", min: 0, look: "ring" },
            { key: "xp_restante", label: l("Restante", "Remaining"), type: "number", formula: "@xp_totale - @xp_depensee", look: "ring" },
          ],
        },
        {
          key: "titres_section",
          title: l("Titres", "Titles"),
          column: 2,
          columns: 1,
          fields: [{ key: "titres", label: l("Titres", "Titles"), type: "text", multiline: true }],
        },
        {
          key: "relations",
          title: l("Relations", "Relationships"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "autres_personnages",
              label: l("Autres personnages", "Other characters"),
              type: "table",
              columns: [
                { key: "nom", label: l("Nom", "Name"), type: "text" },
                { key: "rang", label: l("Rang social", "Social rank"), type: "text", width: 90 },
                { key: "notes", label: l("Notes", "Notes"), type: "text" },
              ],
            },
          ],
        },
        {
          key: "avantages",
          title: l("Avantages et désavantages", "Advantages and disadvantages"),
          column: 3,
          columns: 1,
          fields: [
            { key: "aptitudes", label: l("Aptitudes", "Distinctions"), type: "text", multiline: true, help: l("Relancez jusqu'à deux dés de votre choix quand une aptitude vous aide.", "Reroll up to two dice when a distinction helps you.") },
            { key: "coups_du_sort", label: l("Coups du sort", "Adversities"), type: "text", multiline: true, help: l("Relancez deux dés montrant un Conflit quand un coup du sort complique votre tâche ; si vous échouez, gagnez 1 point de Vide.", "Reroll two dice showing Strife when an adversity hinders you; if you fail, gain 1 Void point.") },
            { key: "passions", label: l("Passions", "Passions"), type: "text", multiline: true, help: l("Après un test lié à votre passion, éliminez 3 points de Conflit.", "After a check related to your passion, remove 3 strife.") },
            { key: "defaillances", label: l("Défaillances", "Anxieties"), type: "text", multiline: true, help: l("Après un test lié à votre défaillance, recevez 3 points de Conflit, puis gagnez 1 point de Vide (une fois par scène).", "After a check related to your anxiety, receive 3 strife, then gain 1 Void point (once per scene).") },
            { key: "personnalite", label: l("Personnalité, habitudes et manies", "Personality, habits and quirks"), type: "text", multiline: true },
          ],
        },
      ],
    },
    {
      key: "confrontation",
      title: l("Mode confrontation", "Conflict mode"),
      columns: 2,
      columnWidths: [1, 1],
      sections: [
        {
          key: "postures",
          title: l("Postures", "Stances"),
          column: 1,
          columns: 2,
          fields: [
            { key: "posture_air", label: l("Posture de l'Air", "Air stance"), type: "note", text: l("Le ND des tests d'Attaque et de Manipulation contre vous augmente de 1 (de 2 à partir de votre rang 4).", "The TN of Attack and Scheme checks targeting you increases by 1 (by 2 from rank 4).") },
            { key: "posture_terre", label: l("Posture de la Terre", "Earth stance"), type: "note", text: l("Vos adversaires ne peuvent pas dépenser d'Aubaine pour vous infliger des coups critiques ou des états.", "Opponents cannot spend Opportunity to inflict critical strikes or conditions on you.") },
            { key: "posture_feu", label: l("Posture du Feu", "Fire stance"), type: "note", text: l("En cas de réussite, gagnez 1 succès bonus par Aubaine sur les dés gardés.", "If you succeed, gain 1 bonus success per Opportunity on kept dice.") },
            { key: "posture_eau", label: l("Posture de l'Eau", "Water stance"), type: "note", text: l("Effectuez une seconde action lors de votre tour, sans test et d'un autre type que la première.", "Take a second action on your turn that requires no check and shares no type with the first.") },
            { key: "posture_vide", label: l("Posture du Vide", "Void stance"), type: "note", text: l("Les Conflits obtenus lors des tests ne vous infligent aucun point de Conflit.", "Strife results on your checks inflict no strife on you.") },
            { key: "tour_confrontation", label: l("Tour de confrontation", "Conflict turn"), type: "note", text: l("Choisissez une posture, effectuez une action, déplacez-vous avant ou après l'action (en escarmouche : un niveau de portée).", "Choose a stance, take an action, move before or after it (in a skirmish: one range band).") },
          ],
        },
        {
          key: "derives",
          title: l("Attributs dérivés", "Derived attributes"),
          column: 2,
          columns: 2,
          fields: [
            { key: "fatigue", label: l("Endurance et fatigue", "Endurance and fatigue"), type: "gauge", max: "(@terre + @feu) * 2", inverted: true, look: "threshold", color: "red", show: ["session", "table"], gmEdit: true },
            { key: "conflit", label: l("Sang-froid et conflit", "Composure and strife"), type: "gauge", max: "(@terre + @eau) * 2", inverted: true, look: "threshold", color: "amber", show: ["session", "table"], gmEdit: true },
            { key: "attention", label: l("Attention", "Focus"), type: "number", formula: "@air + @feu", show: ["session"] },
            { key: "vigilance", label: l("Vigilance", "Vigilance"), type: "number", formula: "ceil((@air + @eau) / 2)", show: ["session"] },
            { key: "points_vide", label: l("Points de Vide", "Void points"), type: "gauge", max: "@vide", look: "threshold", color: "slate", span: 2, show: ["session"] },
          ],
        },
        {
          key: "combat_section",
          title: l("Compétences de combat", "Combat skills"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "competences_combat",
              label: l("Compétences de combat", "Combat skills"),
              type: "table",
              columns: [
                { key: "competence", label: l("Compétence", "Skill"), type: "text", suggest: "competences" },
                { key: "rang", label: l("Rangs", "Ranks"), type: "number", width: 70, from: { column: "competence" } },
              ],
            },
          ],
        },
        {
          key: "etats_section",
          title: l("États et capacités", "Conditions and abilities"),
          column: 2,
          columns: 1,
          fields: [
            { key: "etats", label: l("États", "Conditions"), type: "text", multiline: true, show: ["session", "table"], gmEdit: true },
            { key: "capacites_ecole", label: l("Capacités d'école", "School abilities"), type: "text", multiline: true },
          ],
        },
        {
          key: "armement",
          title: l("Armement", "Weapons"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "armes",
              label: l("Armes", "Weapons"),
              type: "table",
              columns: [
                { key: "nom", label: l("Arme", "Weapon"), type: "text" },
                { key: "degats", label: l("Dégâts", "Damage"), type: "number", width: 64 },
                { key: "dangerosite", label: l("Dangerosité", "Deadliness"), type: "number", width: 84 },
                { key: "portee", label: l("Portée", "Range"), type: "text", width: 64 },
                { key: "proprietes", label: l("Propriétés", "Qualities"), type: "text" },
              ],
            },
          ],
        },
        {
          key: "tenues",
          title: l("Tenues", "Armor"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "armures",
              label: l("Armure", "Armor"),
              type: "table",
              columns: [
                { key: "nom", label: l("Armure", "Armor"), type: "text" },
                { key: "protection", label: l("Résistance", "Resistance"), type: "text", width: 90 },
                { key: "proprietes", label: l("Propriétés", "Qualities"), type: "text" },
              ],
            },
          ],
        },
        {
          key: "techniques_acces",
          title: l("Techniques", "Techniques"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "types_techniques",
              label: l("Types de techniques accessibles", "Available technique types"),
              type: "select",
              multiple: true,
              look: "checks",
              options: [l("Kata", "Kata"), l("Kihō", "Kihō"), l("Invocations", "Invocations"), l("Rituels", "Rituals"), l("Shūji", "Shūji"), l("Mahō", "Mahō"), l("Ninjutsu", "Ninjutsu")],
            },
          ],
        },
        {
          key: "equipement",
          title: l("Équipement", "Equipment"),
          column: 2,
          columns: 3,
          fields: [
            { key: "equipement", label: l("Équipement", "Equipment"), type: "text", multiline: true, span: 3 },
            { key: "koku", label: l("Koku", "Koku"), type: "number", min: 0 },
            { key: "bu", label: l("Bu", "Bu"), type: "number", min: 0 },
            { key: "zeni", label: l("Zeni", "Zeni"), type: "number", min: 0, help: l("1 koku = 5 bu = 50 zeni ; 1 bu = 10 zeni", "1 koku = 5 bu = 50 zeni; 1 bu = 10 zeni") },
          ],
        },
        {
          key: "notes_section",
          title: l("Notes", "Notes"),
          column: 0,
          columns: 1,
          fields: [{ key: "notes", label: l("Notes", "Notes"), type: "text", multiline: true }],
        },
      ],
    },
    {
      key: "progression",
      title: l("Progression", "Advancement"),
      columns: 2,
      columnWidths: [1, 1],
      sections: [
        {
          key: "cursus",
          title: l("Rangs d'école", "School ranks"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "progres",
              label: l("Progrès", "Advances"),
              type: "table",
              columns: [
                { key: "rang", label: l("Rang", "Rank"), type: "number", width: 56 },
                { key: "progres", label: l("Progrès", "Advance"), type: "text" },
                {
                  key: "type",
                  label: l("Type", "Type"),
                  type: "select",
                  width: 140,
                  options: [l("Groupe de compétences", "Skill group"), l("Compétence", "Skill"), l("Groupe de techniques", "Technique group"), l("Technique", "Technique"), l("Hors cursus", "Outside curriculum")],
                },
                { key: "xp", label: l("XP", "XP"), type: "number", width: 56 },
              ],
            },
            { key: "capacite_maitrise", label: l("Capacité de maîtrise (rang 6)", "Mastery ability (rank 6)"), type: "text", multiline: true },
          ],
        },
        {
          key: "achats",
          title: l("Points d'expérience et suivi", "Experience and progress"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "achats_xp",
              label: l("Achats", "Purchases"),
              type: "table",
              columns: [
                { key: "achat", label: l("Achat", "Purchase"), type: "text" },
                { key: "cout", label: l("Coût", "Cost"), type: "number", width: 64 },
                { key: "rang_ecole", label: l("Rang d'école", "School rank"), type: "number", width: 90 },
              ],
            },
            {
              key: "titres_suivi",
              label: l("Titres", "Titles"),
              type: "table",
              columns: [
                { key: "titre", label: l("Titre", "Title"), type: "text" },
                { key: "xp", label: l("XP investie", "XP invested"), type: "number", width: 90 },
              ],
            },
          ],
        },
      ],
    },
    {
      key: "techniques",
      title: l("Techniques", "Techniques"),
      sections: [
        {
          key: "techniques_section",
          title: l("Techniques", "Techniques"),
          columns: 1,
          fields: [
            {
              key: "techniques",
              label: l("Techniques", "Techniques"),
              type: "cards",
              tags: [l("Kata", "Kata"), l("Kihō", "Kihō"), l("Invocation", "Invocation"), l("Rituel", "Ritual"), l("Shūji", "Shūji"), l("Mahō", "Mahō"), l("Ninjutsu", "Ninjutsu")],
            },
          ],
        },
      ],
    },
  ],
};

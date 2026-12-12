import { l, type OfficialBody } from "./helpers.ts";

/**
 * Fiche de L'Anneau Unique, 2e édition (Free League, Edge en VF), à la façon
 * de la feuille en paysage : personnage et portrait, puis les trois valeurs
 * avec leurs compétences, l'endurance et l'espoir, enfin le combat.
 * Le seuil de réussite d'une valeur vaut 20 moins la valeur.
 */
const SKILLS: [string, ReturnType<typeof l>, "corps" | "coeur" | "esprit"][] = [
  ["presence", l("Présence", "Awe"), "corps"],
  ["athletisme", l("Athlétisme", "Athletics"), "corps"],
  ["vigilance", l("Vigilance", "Awareness"), "corps"],
  ["chasse", l("Chasse", "Hunting"), "corps"],
  ["chanson", l("Chanson", "Song"), "corps"],
  ["artisanat", l("Artisanat", "Craft"), "corps"],
  ["inspiration", l("Inspiration", "Enhearten"), "coeur"],
  ["voyage", l("Voyage", "Travel"), "coeur"],
  ["perspicacite", l("Perspicacité", "Insight"), "coeur"],
  ["soins", l("Soins", "Healing"), "coeur"],
  ["courtoisie", l("Courtoisie", "Courtesy"), "coeur"],
  ["art_guerre", l("Art de la guerre", "Battle"), "coeur"],
  ["persuasion", l("Persuasion", "Persuade"), "esprit"],
  ["discretion", l("Discrétion", "Stealth"), "esprit"],
  ["fouille", l("Fouille", "Scan"), "esprit"],
  ["exploration", l("Exploration", "Explore"), "esprit"],
  ["enigmes", l("Énigmes", "Riddle"), "esprit"],
  ["connaissances", l("Connaissances", "Lore"), "esprit"],
];

const TN = l("Seuil de réussite", "Target number");

export const ONE_RING: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["culture", "vocation"],
  portraitField: "portrait",
  xpField: "points_aventure",
  theme: "onering",
  tabs: [
    {
      key: "heros",
      title: l("Héros", "Hero"),
      columns: 3,
      columnWidths: [2, 3, 2],
      sections: [
        {
          key: "personnage",
          title: l("Personnage", "Character"),
          column: 1,
          columns: 2,
          fields: [
            { key: "nom", label: l("Nom", "Name"), type: "text", span: 2 },
            { key: "culture", label: l("Culture héroïque", "Heroic culture"), type: "text", span: 2 },
            { key: "avantage_culturel", label: l("Avantage culturel", "Cultural blessing"), type: "text", span: 2 },
            { key: "niveau_vie", label: l("Niveau de vie", "Standard of living"), type: "text" },
            { key: "age", label: l("Âge", "Age"), type: "number", min: 0 },
            { key: "vocation", label: l("Vocation", "Calling"), type: "text" },
            { key: "voie_ombre", label: l("Voie de l'Ombre", "Shadow path"), type: "text" },
            { key: "mecene", label: l("Mécène", "Patron"), type: "text", span: 2 },
            { key: "particularites", label: l("Particularités", "Distinctive features"), type: "text", span: 2 },
            { key: "defauts", label: l("Défauts", "Flaws"), type: "text", span: 2 },
          ],
        },
        {
          key: "portrait_histoire",
          title: "",
          column: 2,
          columns: 2,
          fields: [
            { key: "portrait", label: l("Portrait", "Portrait"), type: "image" },
            { key: "histoire", label: l("Histoire", "History"), type: "text", multiline: true },
          ],
        },
        {
          key: "progression",
          title: l("Récompenses et vertus", "Rewards and virtues"),
          column: 2,
          columns: 3,
          fields: [
            { key: "points_aventure", label: l("Points d'aventure", "Adventure points"), type: "number", min: 0, look: "diamond" },
            { key: "points_competence", label: l("Points de compétence", "Skill points"), type: "number", min: 0, look: "diamond" },
            { key: "points_communaute", label: l("Points de communauté", "Fellowship points"), type: "number", min: 0, look: "diamond", show: ["session"] },
            { key: "recompenses", label: l("Récompenses", "Rewards"), type: "text", multiline: true, span: 2 },
            { key: "vaillance", label: l("Vaillance", "Valour"), type: "number", min: 0, max: 6, look: "diamond" },
            { key: "vertus", label: l("Vertus", "Virtues"), type: "text", multiline: true, span: 2 },
            { key: "sagesse", label: l("Sagesse", "Wisdom"), type: "number", min: 0, max: 6, look: "diamond" },
          ],
        },
        {
          key: "voyage_section",
          title: l("Équipement de voyage", "Travelling gear"),
          column: 3,
          columns: 1,
          fields: [
            { key: "equipement_voyage", label: l("Équipement de voyage", "Travelling gear"), type: "text", multiline: true },
            { key: "tresor", label: l("Trésor", "Treasure"), type: "number", min: 0, look: "diamond" },
          ],
        },
        {
          key: "valeurs",
          title: "",
          column: 0,
          columns: 3,
          fields: [
            { key: "corps", label: l("Corps", "Strength"), type: "stat", min: 1, max: 9, default: 4, mod: "20 - @corps", modLabel: TN, look: "diamond", with: ["competences"] },
            { key: "coeur", label: l("Cœur", "Heart"), type: "stat", min: 1, max: 9, default: 4, mod: "20 - @coeur", modLabel: TN, look: "diamond", with: ["competences"] },
            { key: "esprit", label: l("Esprit", "Wits"), type: "stat", min: 1, max: 9, default: 4, mod: "20 - @esprit", modLabel: TN, look: "diamond", with: ["competences"] },
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "rank",
              rankMax: 6,
              marks: true,
              marksLabel: l("Favorite", "Favoured"),
              look: "nested",
              rows: SKILLS.map(([key, label, stat]) => ({ key, label, stat })),
            },
          ],
        },
        {
          key: "endurance_section",
          title: l("Endurance", "Endurance"),
          column: 1,
          columns: 2,
          fields: [
            { key: "endurance", label: l("Endurance", "Endurance"), type: "gauge", look: "diamond", span: 2, show: ["session", "table"], gmEdit: true },
            { key: "charge", label: l("Charge", "Load"), type: "number", formula: "sum(@armes.charge) + sum(@armures.charge) + @bouclier_charge", look: "diamond" },
            { key: "fatigue", label: l("Fatigue", "Fatigue"), type: "number", min: 0, look: "diamond", show: ["session"], gmEdit: true },
          ],
        },
        {
          key: "competences_combat_section",
          title: l("Combat", "Combat"),
          column: 1,
          columns: 1,
          fields: [
            {
              key: "competences_combat",
              label: l("Compétences de combat", "Combat proficiencies"),
              type: "skills",
              mode: "rank",
              rankMax: 6,
              custom: true,
              rows: [
                { key: "haches", label: l("Haches", "Axes") },
                { key: "arcs", label: l("Arcs", "Bows") },
                { key: "lances", label: l("Lances", "Spears") },
                { key: "epees", label: l("Épées", "Swords") },
              ],
            },
          ],
        },
        {
          key: "equipement_guerre",
          title: l("Équipement de guerre", "War gear"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "armes",
              label: l("Armes", "Weapons"),
              type: "table",
              columns: [
                { key: "nom", label: l("Arme", "Weapon"), type: "text" },
                { key: "degats", label: l("Dégâts", "Damage"), type: "number", width: 64 },
                { key: "blessure", label: l("Blessure", "Injury"), type: "number", width: 70 },
                { key: "charge", label: l("Charge", "Load"), type: "number", width: 60 },
                { key: "notes", label: l("Notes", "Notes"), type: "text" },
              ],
            },
          ],
        },
        {
          key: "etats_section",
          title: l("États", "Conditions"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "etats",
              label: l("États", "Conditions"),
              type: "select",
              multiple: true,
              look: "checks",
              options: [l("Épuisé", "Weary"), l("Mélancolique", "Miserable"), l("Blessé", "Wounded")],
              show: ["session", "table"],
              gmEdit: true,
            },
            { key: "blessure", label: l("Blessure", "Injury"), type: "text", gmEdit: true },
          ],
        },
        {
          key: "espoir_section",
          title: l("Espoir", "Hope"),
          column: 3,
          columns: 2,
          fields: [
            { key: "espoir", label: l("Espoir", "Hope"), type: "gauge", look: "diamond", span: 2, show: ["session", "table"], gmEdit: true },
            { key: "ombre", label: l("Ombre", "Shadow"), type: "number", min: 0, look: "diamond", show: ["session", "table"], gmEdit: true },
            { key: "cicatrices", label: l("Cicatrices", "Scars"), type: "number", min: 0, look: "diamond" },
          ],
        },
        {
          key: "protection",
          title: l("Armure et bouclier", "Armour and shield"),
          column: 3,
          columns: 3,
          fields: [
            {
              key: "armures",
              label: l("Armure et casque", "Armour and helm"),
              type: "table",
              columns: [
                { key: "nom", label: l("Armure et casque", "Armour and helm"), type: "text" },
                { key: "protection", label: l("Protection", "Protection"), type: "dice", width: 80 },
                { key: "charge", label: l("Charge", "Load"), type: "number", width: 60 },
              ],
            },
            { key: "bouclier", label: l("Bouclier", "Shield"), type: "text", span: 3 },
            { key: "bouclier_parade", label: l("Parade du bouclier", "Shield parry"), type: "number", min: 0, look: "diamond" },
            { key: "bouclier_charge", label: l("Charge du bouclier", "Shield load"), type: "number", min: 0, look: "diamond" },
            { key: "parade", label: l("Parade", "Parry"), type: "number", formula: "@esprit + @bouclier_parade", look: "diamond", show: ["session", "table"] },
          ],
        },
      ],
    },
  ],
};

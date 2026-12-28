import { l, type OfficialBody, type OfficialField } from "./helpers.ts";

/**
 * Fiche de 7e Mer, 2e édition (John Wick Presents puis Chaosium ; Studio Agate
 * pour la VF), dans l'ordre de la feuille officielle : identité, Arcanes, Traits,
 * Compétences, Spirale de la mort, Historiques, Avantages, Histoires. Le second
 * onglet garde ce que la feuille d'une page laisse au dos : duel, sorcellerie,
 * société secrète, navire, biens.
 */
const TRAITS: [string, ReturnType<typeof l>][] = [
  ["force", l("Force", "Brawn")],
  ["finesse", l("Finesse", "Finesse")],
  ["resolution", l("Résolution", "Resolve")],
  ["astuce", l("Astuce", "Wits")],
  ["panache", l("Panache", "Panache")],
];

const SKILLS: [string, ReturnType<typeof l>][] = [
  ["armes_blanches", l("Armes blanches", "Weaponry")],
  ["art_militaire", l("Art militaire", "Warfare")],
  ["athletisme", l("Athlétisme", "Athletics")],
  ["bagarre", l("Bagarre", "Brawl")],
  ["dissimulation", l("Dissimulation", "Hide")],
  ["empathie", l("Empathie", "Empathy")],
  ["equitation", l("Équitation", "Ride")],
  ["erudition", l("Érudition", "Scholarship")],
  ["intimidation", l("Intimidation", "Intimidate")],
  ["navigation", l("Navigation", "Sailing")],
  ["persuasion", l("Persuasion", "Convince")],
  ["representation", l("Représentation", "Perform")],
  ["subornation", l("Subornation", "Tempt")],
  ["tir", l("Tir", "Aim")],
  ["vigilance", l("Vigilance", "Notice")],
  ["vol", l("Vol", "Theft")],
];

const text = (key: string, label: ReturnType<typeof l>, more: Partial<{ multiline: boolean; span: number; help: ReturnType<typeof l> }> = {}): OfficialField => ({ key, label, type: "text", ...more });

export const SEPT_MER: OfficialBody = {
  nameField: "nom",
  subtitleFields: ["concept", "nation"],
  portraitField: "portrait_image",
  theme: "septmer",
  tabs: [
    {
      key: "heros",
      title: l("Héros", "Hero"),
      columns: 3,
      columnWidths: [5, 6, 5],
      sections: [
        {
          key: "portrait",
          title: "",
          column: 1,
          columns: 1,
          fields: [{ key: "portrait_image", label: l("Portrait", "Portrait"), type: "image" }],
        },
        {
          key: "identite",
          title: l("Identité", "Character information"),
          column: 1,
          columns: 2,
          fields: [
            text("nom", l("Nom", "Name"), { span: 2 }),
            text("concept", l("Concept", "Concept"), { span: 2 }),
            text("nation", l("Nation", "Nation")),
            text("religion", l("Religion", "Religion")),
            text("reputations", l("Réputations", "Reputations"), { span: 2 }),
          ],
        },
        {
          key: "arcanes",
          title: l("Arcanes", "Arcana"),
          column: 1,
          columns: 1,
          fields: [
            text("vertu", l("Vertu", "Virtue"), { multiline: true, help: l("La carte et son effet, une fois par session", "The card and its effect, once per session") }),
            text("travers", l("Travers", "Hubris"), { multiline: true, help: l("La carte et ce qui rapporte un Point d'Héroïsme", "The card and what earns you a Hero Point") }),
          ],
        },
        {
          key: "traits",
          title: l("Traits", "Traits"),
          column: 2,
          columns: 1,
          fields: TRAITS.map(([key, label]): OfficialField => ({ key, label, type: "stat", min: 0, max: 5, default: 2, look: "pips", show: ["session"] })),
        },
        {
          key: "competences_section",
          title: l("Compétences", "Skills"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "competences",
              label: l("Compétences", "Skills"),
              type: "skills",
              mode: "rank",
              rankMax: 5,
              rows: SKILLS.map(([key, label]) => ({ key, label })),
              show: ["session"],
            },
            {
              key: "rangs",
              label: l("Bonus de rang", "Rank bonuses"),
              type: "note",
              text: l(
                "Rang 3 : relancez un dé\nRang 4 : un ensemble de 15 vaut 2 Mises\nRang 5 : les 10 explosent (+1 dé)",
                "Rank 3: re-roll a single die\nRank 4: sets of 15 = 2 Raises\nRank 5: 10s explode (+1 die)",
              ),
            },
          ],
        },
        {
          key: "spirale",
          title: l("Spirale de la mort", "Death Spiral"),
          column: 2,
          columns: 1,
          fields: [
            {
              key: "blessures",
              label: l("Blessures", "Wounds"),
              type: "gauge",
              max: "if(@dur_a_cuir, 25, 20)",
              inverted: true,
              color: "red",
              look: "spiral",
              major: 5,
              stages: [
                l("+1 dé bonus à tous vos Risques", "+1 Bonus Die to all Risks"),
                l("Les Scélérats gagnent +2 dés bonus", "Villains gain +2 Bonus Dice"),
                l("Vos 10 explosent (+1 dé)", "Your 10s explode (+1 die)"),
                l("Les Scélérats gagnent +3 dés bonus", "Villains gain +3 Bonus Dice"),
                l("Vous êtes sans défense", "You become Helpless"),
              ],
              help: l("Chaque étoile est une Blessure dramatique", "Each star is a Dramatic Wound"),
              show: ["session", "table"],
              gmEdit: true,
            },
            {
              key: "dur_a_cuir",
              label: l("Avantage Dur à cuir", "Hard to Kill Advantage"),
              type: "checkbox",
              help: l("Cinq cases de plus : sans défense à la cinquième Blessure dramatique", "Five more boxes: Helpless at the fifth Dramatic Wound"),
            },
          ],
        },
        {
          key: "ressources",
          title: l("Héroïsme et fortune", "Heroism and fortune"),
          column: 3,
          columns: 3,
          fields: [
            { key: "heroisme", label: l("Héroïsme", "Hero Points"), type: "number", min: 0, default: 1, show: ["session", "table"], gmEdit: true, help: l("Points d'Héroïsme : un au début de chaque session", "One Hero Point at the start of each session") },
            { key: "richesse", label: l("Richesse", "Wealth"), type: "number", min: 0, show: ["session"] },
            { key: "corruption", label: l("Corruption", "Corruption"), type: "number", min: 0, show: ["session"], gmEdit: true },
          ],
        },
        {
          key: "historiques_section",
          title: l("Historiques", "Backgrounds"),
          column: 3,
          columns: 1,
          fields: [
            {
              key: "historiques",
              label: l("Historiques", "Backgrounds"),
              type: "table",
              detail: "eclat",
              columns: [
                { key: "nom", label: l("Historique", "Background"), type: "text" },
                { key: "eclat", label: l("Coup d'éclat", "Quirk"), type: "text", multiline: true },
              ],
            },
          ],
        },
        {
          key: "avantages_section",
          title: l("Avantages", "Advantages"),
          column: 3,
          columns: 1,
          fields: [{ key: "avantages", label: l("Avantages", "Advantages"), type: "cards", tags: [l("Inné", "Innate"), l("Héroïsme", "Hero Point"), l("Une fois par session", "Once per session"), l("Sorcellerie", "Sorcery"), l("Duelliste", "Duelist")], show: ["session"] }],
        },
        {
          key: "histoires_section",
          title: l("Histoires", "Stories"),
          column: 0,
          columns: 1,
          fields: [
            {
              key: "histoires",
              label: l("Histoires", "Stories"),
              type: "table",
              detail: "etapes",
              help: l("Le nombre d'étapes fixe la récompense", "The number of steps sets the reward"),
              columns: [
                { key: "nom", label: l("Nom", "Name"), type: "text" },
                { key: "objectif", label: l("Objectif", "Goal"), type: "text" },
                { key: "recompense", label: l("Récompense", "Reward"), type: "text" },
                { key: "finie", label: l("Finie", "Done"), type: "checkbox", width: 70 },
                { key: "etapes", label: l("Étapes", "Steps"), type: "text", multiline: true },
              ],
            },
          ],
        },
      ],
    },
    {
      key: "carnet",
      title: l("Lames, sorts et navire", "Blades, sorcery and ship"),
      columns: 2,
      columnWidths: [1, 1],
      sections: [
        {
          key: "duel",
          title: l("Escrime", "Duelling"),
          column: 1,
          columns: 2,
          fields: [
            text("style_duel", l("Style de duel", "Duelist style")),
            text("armes", l("Armes", "Weapons")),
            {
              key: "manoeuvres",
              label: l("Manœuvres", "Maneuvers"),
              type: "table",
              columns: [
                { key: "nom", label: l("Manœuvre", "Maneuver"), type: "text", width: 140 },
                { key: "effet", label: l("Effet", "Effect"), type: "text", multiline: true },
              ],
            },
          ],
        },
        {
          key: "sorcellerie_section",
          title: l("Sorcellerie", "Sorcery"),
          column: 2,
          columns: 1,
          fields: [
            text("sorcellerie", l("Tradition", "Tradition")),
            {
              key: "sorts",
              label: l("Pouvoirs", "Powers"),
              type: "table",
              columns: [
                { key: "nom", label: l("Pouvoir", "Power"), type: "text", width: 140 },
                { key: "rang", label: l("Rang", "Rank"), type: "number", width: 70 },
                { key: "effet", label: l("Effet", "Effect"), type: "text", multiline: true },
              ],
            },
          ],
        },
        {
          key: "societe",
          title: l("Société secrète", "Secret society"),
          column: 1,
          columns: 2,
          fields: [
            text("societe_secrete", l("Société", "Society")),
            { key: "faveur", label: l("Faveur", "Favor"), type: "number", min: 0 },
            text("societe_notes", l("Contacts et missions", "Contacts and missions"), { multiline: true, span: 2 }),
          ],
        },
        {
          key: "navire",
          title: l("Navire", "Ship"),
          column: 2,
          columns: 2,
          fields: [
            text("navire_nom", l("Nom du navire", "Ship's name")),
            text("navire_type", l("Type et origine", "Class and origin")),
            text("navire_histoire", l("Historique et équipage", "Background and crew"), { multiline: true, span: 2 }),
          ],
        },
        {
          key: "biens",
          title: l("Équipement", "Belongings"),
          column: 1,
          columns: 1,
          fields: [text("langues", l("Langues", "Languages")), text("equipement", l("Équipement", "Belongings"), { multiline: true })],
        },
        {
          key: "personne",
          title: l("Description et relations", "Description and relations"),
          column: 2,
          columns: 1,
          fields: [text("description", l("Description", "Description"), { multiline: true }), text("relations", l("Alliés et ennemis", "Friends and foes"), { multiline: true })],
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
  ],
};

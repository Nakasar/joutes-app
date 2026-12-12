import { CTHULHU_7 } from "./cthulhu7.ts";
import { DND_2024 } from "./dnd2024.ts";
import { localize, type OfficialBody, type OfficialLocale } from "./helpers.ts";
import { STARWARS_EDGE } from "./starwars-edge.ts";
import type { TemplateBody } from "../template.ts";

/**
 * Les modèles officiels de Joutes.
 *
 * Ils vivent dans le code, pas en base : leur identifiant est stable
 * (`official:dnd-2024`), une fiche pointe vers lui avec une version, et
 * corriger un modèle officiel, c'est monter sa version ici. Les fiches
 * voient alors « Version N disponible », comme pour un modèle de joueur.
 *
 * `gameSlugs` : les jeux du catalogue dont c'est la fiche (les slugs de prod).
 */
export type OfficialTemplate = {
  id: string;
  version: number;
  name: { fr: string; en: string };
  description: { fr: string; en: string };
  gameSlugs: string[];
  body: OfficialBody;
};

export const OFFICIAL_TEMPLATES: OfficialTemplate[] = [
  {
    id: "official:dnd-2024",
    version: 1,
    name: { fr: "D&D 2024", en: "D&D 2024" },
    description: {
      fr: "Modificateurs, maîtrise, sauvegardes, compétences, emplacements de sorts et repos calculés.",
      en: "Modifiers, proficiency, saves, skills, spell slots and rests computed for you.",
    },
    gameSlugs: ["dnd"],
    body: DND_2024,
  },
  {
    id: "official:starwars-edge",
    version: 1,
    name: { fr: "Star Wars (Edge)", en: "Star Wars (Edge/FFG)" },
    description: {
      fr: "Réserves de dés narratifs calculées, seuils de blessures et de stress, XP et obligation.",
      en: "Narrative dice pools computed, wound and strain thresholds, XP and obligation.",
    },
    gameSlugs: ["sw-rpg"],
    body: STARWARS_EDGE,
  },
  {
    id: "official:cthulhu-7",
    version: 1,
    name: { fr: "L'Appel de Cthulhu 7e", en: "Call of Cthulhu 7th ed." },
    description: {
      fr: "Valeurs, moitiés et cinquièmes calculés, santé mentale, chance, impact et carrure.",
      en: "Regular, hard and extreme values, sanity, luck, damage bonus and build computed.",
    },
    gameSlugs: ["cthulhu", "appel-de-cthulhu"],
    body: CTHULHU_7,
  },
];

export function officialLocale(locale: string | undefined): OfficialLocale {
  return locale === "fr" ? "fr" : "en";
}

export function getOfficialTemplate(id: string): OfficialTemplate | undefined {
  return OFFICIAL_TEMPLATES.find((template) => template.id === id);
}

export function officialBody(template: OfficialTemplate, locale: OfficialLocale): TemplateBody {
  return localize<TemplateBody>(template.body, locale);
}

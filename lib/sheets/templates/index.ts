import { ALIEN } from "./alien.ts";
import { CTHULHU_7 } from "./cthulhu7.ts";
import { DND_2024 } from "./dnd2024.ts";
import { localize, type OfficialBody, type OfficialLocale } from "./helpers.ts";
import { L5R } from "./l5r.ts";
import { ONE_RING } from "./onering.ts";
import { SEPT_MER } from "./septmer.ts";
import { STARWARS_EDGE } from "./starwars-edge.ts";
import { TE_DEUM } from "./tedeum.ts";
import { VAMPIRE } from "./vampire.ts";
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
  {
    id: "official:one-ring-2",
    version: 1,
    name: { fr: "L'Anneau Unique (2e édition)", en: "The One Ring (2nd edition)" },
    description: {
      fr: "Seuils de réussite, compétences favorites, endurance, espoir, ombre, charge et parade calculées.",
      en: "Target numbers, favoured skills, endurance, hope, shadow, load and parry computed.",
    },
    gameSlugs: ["one-ring", "the-one-ring", "anneau-unique"],
    body: ONE_RING,
  },
  {
    id: "official:te-deum",
    version: 1,
    name: { fr: "Te Deum pour un massacre", en: "Te Deum pour un massacre" },
    description: {
      fr: "Caractéristiques et compétences en bandeaux, Providence, localisations avec « Touché » calculé.",
      en: "Characteristics and skills in bands, Providence, hit locations with computed Hit.",
    },
    gameSlugs: ["te-deum", "tedeum", "te-deum-pour-un-massacre"],
    body: TE_DEUM,
  },
  {
    id: "official:l5r-5",
    version: 1,
    name: { fr: "La Légende des Cinq Anneaux (5e édition)", en: "Legend of the Five Rings (5th edition)" },
    description: {
      fr: "Anneaux, approches par famille de compétences, endurance, sang-froid, attention et vigilance calculés.",
      en: "Rings, approaches per skill group, endurance, composure, focus and vigilance computed.",
    },
    gameSlugs: ["l5r", "l5a", "legende-des-5-anneaux"],
    body: L5R,
  },
  {
    id: "official:7th-sea-2",
    version: 1,
    name: { fr: "7e Mer (2e édition)", en: "7th Sea (2nd edition)" },
    description: {
      fr: "Traits, compétences, Arcanes, Avantages, Histoires et Spirale de la mort à remplir case par case.",
      en: "Traits, skills, Arcana, Advantages, Stories and a Death Spiral you fill box by box.",
    },
    gameSlugs: ["7mer", "7e-mer", "7th-sea"],
    body: SEPT_MER,
  },
  {
    id: "official:alien-1",
    version: 1,
    name: { fr: "Alien (1re édition)", en: "Alien RPG (1st edition)" },
    description: {
      fr: "Attributs et réserves de dés calculées, stress, santé, radiations, consommables, encombrement et fiche de vaisseau.",
      en: "Attributes and computed dice pools, stress, health, radiation, consumables, encumbrance and a ship sheet.",
    },
    gameSlugs: ["alien-rpg", "alien"],
    body: ALIEN,
  },
  {
    id: "official:vampire-5",
    version: 1,
    name: { fr: "Vampire : La Mascarade (5e édition)", en: "Vampire: The Masquerade (5th edition)" },
    description: {
      fr: "Attributs, compétences et spécialités, Disciplines, dégâts superficiels et aggravés, Soif, Humanité, Puissance du sang calculée et fiche de coterie.",
      en: "Attributes, skills and specialties, Disciplines, superficial and aggravated damage, Hunger, Humanity, computed Blood Potency and a coterie sheet.",
    },
    gameSlugs: ["vampire-mascarade", "vampire", "vtm"],
    body: VAMPIRE,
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

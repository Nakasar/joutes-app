import riftboundSets from "@/data/riftbound/sets.json";

/**
 * Nom complet des extensions, par jeu, pour l'afficher à côté du code dans les
 * filtres (« SOR · Spark of Rebellion »). Le catalogue ne garde que le code :
 * un jeu ou une extension absents d'ici s'affichent par leur code seul.
 *
 * Seules les extensions dont le nom est sûr y figurent : les codes de promos
 * et d'évènements (C24, G25, GG…) restent sans nom plutôt qu'avec un nom deviné.
 */
const SET_NAMES: Record<string, Record<string, string>> = {
  riftbound: Object.fromEntries(riftboundSets.map((set) => [set.setCode, set.name])),
  swu: {
    SOR: "Spark of Rebellion",
    SHD: "Shadows of the Galaxy",
    TWI: "Twilight of the Republic",
    JTL: "Jump to Lightspeed",
    LOF: "Legends of the Force",
    SEC: "Secrets of Power",
    LAW: "A Lawless Time",
    ASH: "Ashes of the Empire",
    HMW: "Heroes of Mandalore",
  },
  // Codes figés par scripts/games/cyberpunk/import-cards.ts ; « B » = tirage Beta.
  cp: {
    WNC: "Welcome to Night City",
    WNCB: "Welcome to Night City — Beta",
    EPS: "Embracing Power",
    EPSB: "Embracing Power — Beta",
    THS: "The Heist",
    THSB: "The Heist — Beta",
  },
};

/** Le nom complet d'une extension, s'il est connu. */
export function setName(gameSlug: string | undefined, setCode: string): string | undefined {
  if (!gameSlug) return undefined;
  return SET_NAMES[gameSlug]?.[setCode] ?? SET_NAMES[gameSlug]?.[setCode.toUpperCase()];
}

/** Les options d'un filtre d'extension : le code, et son nom quand on le connaît. */
export function setOptions(gameSlug: string | undefined, setCodes: readonly string[]) {
  return setCodes.map((code) => ({ value: code, label: code, hint: setName(gameSlug, code) }));
}

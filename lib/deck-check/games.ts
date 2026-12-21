/**
 * Jeux dont le deck check par photo sait lire les cartes : ceux dont le
 * catalogue porte les noms des cartes dans les langues où elles s'impriment.
 * Le module ne lit rien : il part aussi dans le bundle du navigateur.
 */
export const DECK_CHECK_GAME_SLUGS = ["riftbound", "swu", "cp"] as const;

export type DeckCheckGameSlug = (typeof DECK_CHECK_GAME_SLUGS)[number];

export function isDeckCheckGame(slug: string | null | undefined): slug is DeckCheckGameSlug {
  return !!slug && (DECK_CHECK_GAME_SLUGS as readonly string[]).includes(slug);
}

/** Au-delà, une lecture coûte trop pour un seul contrôle : un deck tient en quelques photos. */
export const DECK_CHECK_MAX_PHOTOS = 8;

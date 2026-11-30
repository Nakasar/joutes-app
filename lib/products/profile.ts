import type { GameTypeKey } from "@/lib/constants/game-types";

/**
 * Ce qu'on collectionne dans un catalogue de produits, selon le type du jeu.
 *
 * Le catalogue de produits sert deux mondes qui ne se suivent pas de la même
 * façon :
 *
 *  - `miniatures` — un jeu de figurines : un exemplaire se monte et se peint,
 *    la complétion se compte en figurines ;
 *  - `books` — une gamme de jeu de rôle : un exemplaire a un format (papier,
 *    PDF) et un état, la complétion se compte en titres — une version
 *    française et une version originale du même livre comptent une fois.
 *
 * C'est le **type du jeu** qui tranche, et rien d'autre : un administrateur
 * qui classe une gamme parmi les jeux de rôle n'a rien d'autre à régler.
 */
export type ProductProfile = "miniatures" | "books";

export function productProfileOf(gameType: GameTypeKey | string | undefined): ProductProfile {
  return gameType === "RolePlaying" ? "books" : "miniatures";
}

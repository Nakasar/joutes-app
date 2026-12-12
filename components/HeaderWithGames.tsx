import Header from "@/components/Header.tsx";
import { readAllGames } from "@/lib/db/games-cached.ts";
import type { NavGame } from "@/lib/games/nav-menu.ts";

/** Les jeux qu'un visiteur voit dans le menu « Jeux », dans cet ordre. */
const DEFAULT_GAME_SLUGS = ["riftbound", "mtg", "swu"];

/**
 * L'en-tête, avec les jeux par défaut lus dans le catalogue.
 *
 * Sans compte, le menu « Jeux » montre trois jeux fixes. Écrits en dur dans
 * l'en-tête, ils n'avaient pas leurs fanions d'outils : un visiteur ne voyait
 * jamais les sous-menus (cartes, decks, règles…) que voit un joueur connecté.
 * La lecture est en cache (étiquette `games`) : elle ne coûte rien par visite.
 *
 * Si le catalogue ne répond pas, l'en-tête garde sa liste de secours plutôt
 * que de tomber : un menu sans sous-menus vaut mieux qu'une page sans en-tête.
 */
export default async function HeaderWithGames() {
  let defaultGames: NavGame[] | undefined;
  try {
    const games = await readAllGames();
    const picked = DEFAULT_GAME_SLUGS.flatMap((slug) => {
      const game = games.find((g) => g.slug === slug);
      return game ? [{ id: game.id, name: game.name, slug: game.slug, features: game.features }] : [];
    });
    if (picked.length > 0) defaultGames = picked;
  } catch (error) {
    console.error("Lecture des jeux de l'en-tête impossible :", error);
  }
  return <Header defaultGames={defaultGames} />;
}

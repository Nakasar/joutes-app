import Header from "@/components/Header.tsx";
import { readAllGames } from "@/lib/db/games-cached.ts";
import type { NavGame } from "@/lib/games/nav-menu.ts";
import { normalizeGameAccent } from "@/lib/games/theme.ts";

/** Les jeux qu'un visiteur voit dans le menu « Jeux », dans cet ordre. */
const DEFAULT_GAME_SLUGS = ["riftbound", "mtg", "swu"];

/**
 * L'en-tête, avec les jeux par défaut lus dans le catalogue.
 *
 * Sans compte, le menu « Jeux » montre trois jeux fixes. Écrits en dur dans
 * l'en-tête, ils n'avaient pas leurs fanions d'outils : un visiteur ne voyait
 * jamais les sous-menus (cartes, decks, règles…) que voit un joueur connecté.
 * L'accent de chaque jeu part avec : sur ses pages, le fanion de la barre prend
 * sa couleur. La lecture est en cache (étiquette `games`) : elle ne coûte rien par visite.
 *
 * Si le catalogue ne répond pas, l'en-tête garde sa liste de secours plutôt
 * que de tomber : un menu sans sous-menus vaut mieux qu'une page sans en-tête.
 */
export default async function HeaderWithGames() {
  let defaultGames: NavGame[] | undefined;
  let gameAccents: Record<string, string> | undefined;
  try {
    const games = await readAllGames();
    const picked = DEFAULT_GAME_SLUGS.flatMap((slug) => {
      const game = games.find((g) => g.slug === slug);
      if (!game) return [];
      const { id, name, icon, accentColor, features } = game;
      return [{ id, name, slug: game.slug, icon, accentColor, features }];
    });
    if (picked.length > 0) defaultGames = picked;
    gameAccents = Object.fromEntries(
      games.flatMap((game) => {
        const accent = normalizeGameAccent(game.accentColor);
        return accent ? [[game.slug ?? game.id, accent]] : [];
      }),
    );
  } catch (error) {
    console.error("Lecture des jeux de l'en-tête impossible :", error);
  }
  return <Header defaultGames={defaultGames} gameAccents={gameAccents} />;
}

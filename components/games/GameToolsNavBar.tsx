import { readAllGames, readGameBySlugOrId } from "@/lib/db/games-cached";
import type { GameToolKey } from "@/lib/games/nav-menu";
import type { Game } from "@/lib/types/Game";
import { Suspense } from "react";
import { GameBreadcrumb, type BreadcrumbGame } from "@/components/games/GameBreadcrumb";
import { GameAdminShortcut } from "@/components/games/admin/GameAdminShortcut";

/** Ce que le fil d'Ariane lit d'un jeu : de quoi le nommer, l'illustrer et lister ses outils. */
function slim(game: Game): BreadcrumbGame {
  return {
    id: game.id,
    name: game.name,
    slug: game.slug ?? null,
    icon: game.icon ?? null,
    features: game.features ?? {},
  };
}

/**
 * Le fil d'Ariane d'une page de jeu (« Jeux / Riftbound ▾ / Cartes ▾ »).
 *
 * Il se pose au-dessus du titre de la page et tient lieu de bouton retour :
 * le jeu et l'outil y sont toujours nommés, et chacun s'y change d'un clic.
 *
 * Lectures en cache : ce fil est rendu par toutes les pages de jeu, et une
 * lecture brute suffirait à les empêcher de prérendre.
 */
export async function GameToolsNavBar({ gameSlug, currentTab }: { gameSlug: string; currentTab?: GameToolKey }) {
  const [game, all] = await Promise.all([readGameBySlugOrId(gameSlug), readAllGames()]);
  if (!game) return null;

  return (
    <GameBreadcrumb
      game={slim(game)}
      games={all.map(slim)}
      current={currentTab}
      admin={
        <Suspense fallback={null}>
          <GameAdminShortcut gameSlug={game.slug ?? game.id} />
        </Suspense>
      }
    />
  );
}

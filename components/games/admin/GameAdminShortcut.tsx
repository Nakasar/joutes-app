import { checkAdmin } from "@/lib/middleware/admin";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { GameConfigButton } from "@/components/games/admin/GameConfigButton";

/**
 * Le bouton « Configurer le jeu », pour les seuls admins. Rien d'autre ici :
 * les outils d'un jeu, même réservés aux admins, se rangent dans l'atelier de
 * sa fiche (`GameToolsBento`), pas à côté du fil d'Ariane.
 *
 * Il lit la session : le fil d'Ariane le pose dans sa propre frontière
 * `Suspense`, pour que le reste du fil, lu en cache, n'attende pas l'identité
 * du visiteur. Un visiteur n'en reçoit rien, pas même le code du panneau.
 */
export async function GameAdminShortcut({ gameSlug }: { gameSlug: string }) {
  if (!(await checkAdmin())) return null;
  const game = await readGameBySlugOrId(gameSlug);
  if (!game) return null;

  return (
    <GameConfigButton
      game={{
        id: game.id,
        name: game.name,
        slug: game.slug ?? null,
        icon: game.icon ?? null,
        banner: game.banner ?? null,
        description: game.description ?? "",
        type: game.type,
        accentColor: game.accentColor ?? null,
        portalConfig: game.portalConfig ?? null,
        features: game.features ?? {},
      }}
    />
  );
}

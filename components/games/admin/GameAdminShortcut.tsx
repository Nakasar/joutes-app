import { checkAdmin } from "@/lib/middleware/admin";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { GameConfigButton } from "@/components/games/admin/GameConfigButton";
import { Link } from "@/i18n/navigation";
import { ScanSearch } from "lucide-react";
import { isDeckCheckGame } from "@/lib/deck-check/games";

/**
 * Le bouton « Configurer le jeu », pour les seuls admins, et l'entrée du deck
 * check par photo pour les jeux qui l'ont (réservé aux admins lui aussi).
 *
 * Il lit la session : le fil d'Ariane le pose dans sa propre frontière
 * `Suspense`, pour que le reste du fil, lu en cache, n'attende pas l'identité
 * du visiteur. Un visiteur n'en reçoit rien, pas même le code du panneau.
 */
export async function GameAdminShortcut({ gameSlug }: { gameSlug: string }) {
  if (!(await checkAdmin())) return null;
  const game = await readGameBySlugOrId(gameSlug);
  if (!game) return null;

  const config = (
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

  if (!isDeckCheckGame(game.slug)) return config;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href={`/games/${game.slug}/deck-check`}
        className="inline-flex h-9 items-center gap-2 rounded-md border border-amber-500/70 bg-card px-2.5 text-sm font-medium text-foreground hover:bg-muted"
      >
        <ScanSearch className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
        Deck check
      </Link>
      {config}
    </div>
  );
}

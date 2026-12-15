import { Game } from "@/lib/types/Game.ts";
import { GameFeatureGroups } from "@/components/games/admin/GameFeatureGroups.tsx";

/**
 * Les fonctionnalités qu'un jeu expose, rangées par groupes et enregistrées
 * aussitôt. Le même composant sert le panneau « Configurer le jeu » de la
 * page publique : les deux écrans ne peuvent pas diverger.
 */
export function GameFeaturesForm({ game }: { game: Game }) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Fonctionnalités</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Ce que le jeu expose aux joueurs : onglets, sections de sa fiche et routes d&apos;API. Un
          groupe coche d&apos;un coup ce dont un genre de jeu a besoin ; chaque fonctionnalité reste
          réglable seule. Tout est enregistré aussitôt ; une fonctionnalité coupée devient invisible,
          mais rien n&apos;est supprimé.
        </p>
      </div>
      <GameFeatureGroups gameId={game.id} gameName={game.name} initial={game.features ?? {}} variant="grid" />
    </section>
  );
}

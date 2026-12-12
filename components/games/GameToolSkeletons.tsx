/**
 * Silhouettes du cadre commun aux outils de jeu.
 *
 * Les pages d'un jeu partagent la même tête : le fil d'Ariane du jeu, puis un
 * titre. Elles partagent donc la même silhouette, plutôt que
 * onze approximations qui dériveraient chacune de leur côté.
 *
 * Les hauteurs sont relevées sur l'écran réel : bouton par défaut de 36 px,
 * titre en `text-3xl` (36 px de hauteur de ligne), sélecteurs du fil de 36 px
 * eux aussi.
 *
 * Aucun `Link` localisé dedans : il rebloquerait la navigation que la frontière
 * vient de rendre instantanée (voir `components/HeaderFallback.tsx`).
 */

/**
 * Le fil d'Ariane seul (`GameBreadcrumb`) : « Jeux », le sélecteur du jeu, le
 * sélecteur de l'outil, puis les raccourcis à droite sur grand écran. Mêmes
 * hauteurs (boutons de 36 px), même filet et même marge basse que le vrai.
 */
export function GameToolsNavBarSkeleton() {
  return (
    <div className="mb-4 flex flex-row flex-wrap items-center gap-2 border-b pb-3" aria-hidden>
      <div className="h-4 w-10 rounded bg-muted/60" />
      <div className="h-9 w-32 rounded-md bg-muted" />
      <div className="h-9 w-28 rounded-md bg-muted" />
      <div className="ml-auto hidden flex-row gap-2 md:flex">
        <div className="h-8 w-20 rounded-full bg-muted/60" />
        <div className="h-8 w-20 rounded-full bg-muted/60" />
      </div>
    </div>
  );
}

/** Le cadre complet : fil d'Ariane, puis titre. */
export function GameToolHeaderSkeleton({ titleWidth = "w-72" }: { titleWidth?: string }) {
  return (
    <div className="animate-pulse" aria-hidden>
      <GameToolsNavBarSkeleton />
      <div className={`h-9 max-w-full rounded bg-muted ${titleWidth}`} />
    </div>
  );
}

/** Une grille de cartes, pour les outils qui en listent. */
export function GameToolGridSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div className="grid animate-pulse gap-6 md:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: cards }, (_, index) => (
        <div key={index} className="flex flex-col gap-4 rounded-xl border bg-card p-6">
          <div className="h-6 w-3/4 rounded bg-muted" />
          <div className="h-4 w-1/2 rounded bg-muted/60" />
        </div>
      ))}
    </div>
  );
}

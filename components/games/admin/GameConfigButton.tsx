"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { GameFeatureGroups } from "@/components/games/admin/GameFeatureGroups";
import { GameAppearanceForm, type ConfigurableGame } from "@/components/games/admin/GameAppearanceForm";

type Tab = "features" | "appearance";

/**
 * Le raccourci « Configurer le jeu » du fil d'Ariane, réservé aux admins
 * (`GameAdminShortcut` ne le rend que pour eux, et chaque écriture repasse par
 * `requireAdmin`).
 *
 * Un panneau latéral — une feuille du bas sur téléphone — plutôt qu'une page :
 * on règle le jeu en voyant sa fiche, qui se met à jour à chaque
 * enregistrement. Ce qui ne tient pas ici (deck builder, langues, boosters,
 * lieux, tournois, liens) reste dans l'administration, à un lien.
 */
export function GameConfigButton({ game }: { game: ConfigurableGame }) {
  const [tab, setTab] = useState<Tab>("features");
  const adminHref = `/admin/games/${game.slug ?? game.id}`;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-2 rounded-md border border-amber-500/70 bg-card px-2.5 font-medium text-foreground hover:bg-muted"
        >
          <SlidersHorizontal className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
          Configurer le jeu
        </button>
      </DialogTrigger>
      <DialogContent
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0 duration-200",
          // Panneau à droite sur grand écran, feuille du bas sur téléphone.
          "top-auto bottom-0 left-0 h-[88dvh] w-full max-w-none translate-x-0 translate-y-0 rounded-none rounded-t-2xl",
          "sm:top-0 sm:right-0 sm:bottom-auto sm:left-auto sm:h-dvh sm:max-w-[480px] sm:rounded-none sm:border-l",
          "data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100",
        )}
      >
        <div className="flex items-start gap-3.5 px-6 pt-5 pr-12">
          {game.icon ? (
            // eslint-disable-next-line @next/next/no-img-element -- icône du jeu, servie telle quelle
            <img src={game.icon} alt="" className="size-12 shrink-0 rounded-xl object-cover" />
          ) : (
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-xl font-bold text-white dark:bg-sky-500">
              {game.name.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Administration
            </p>
            <DialogTitle className="mt-1 text-lg leading-snug">Configurer {game.name}</DialogTitle>
            <DialogDescription className="mt-0.5">
              Chaque réglage s&apos;applique tout de suite à cette page.
            </DialogDescription>
          </div>
        </div>

        <div role="tablist" aria-label="Réglages du jeu" className="mt-4 flex gap-1 border-b border-border px-6">
          {(
            [
              ["features", "Fonctionnalités"],
              ["appearance", "Apparence"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`game-config-tab-${value}`}
              aria-selected={tab === value}
              aria-controls={`game-config-panel-${value}`}
              onClick={() => setTab(value)}
              className={cn(
                "h-11 border-b-2 px-3 text-sm transition-colors",
                tab === value
                  ? "border-sky-600 font-semibold text-foreground dark:border-sky-400"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`game-config-panel-${tab}`}
          aria-labelledby={`game-config-tab-${tab}`}
          className="min-h-0 flex-1 overflow-y-auto px-6 py-4"
        >
          {tab === "features" ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Un groupe active d&apos;un coup tout ce dont un genre de jeu a besoin. Dépliez-le pour
                couper une fonctionnalité précise.
              </p>
              <GameFeatureGroups gameId={game.id} gameName={game.name} initial={game.features} variant="panel" />
            </div>
          ) : (
            <GameAppearanceForm game={game} />
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-border px-6 py-3.5">
          <span className="min-w-0 flex-1 text-sm text-muted-foreground">
            Deck builder, langues, boosters, lieux, tournois…
          </span>
          <Link href={adminHref} className="text-sm font-semibold text-sky-700 hover:underline dark:text-sky-400">
            Tous les réglages →
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}

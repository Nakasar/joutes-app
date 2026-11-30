"use client";

import { useCallback, useEffect, useState } from "react";
import { Link } from "@/i18n/navigation.ts";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import {
  Layers,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  Coins,
  Package,
  Sparkles,
  Boxes,
  Gamepad2,
  Loader2,
  BookOpen,
  Library,
  Brush,
  Swords,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import CollectionValueSection from "./CollectionValueSection.tsx";
import { formatCardPrice } from "@/lib/prices/display.ts";
import type { CollectionValue } from "@/lib/collection/value.ts";
import type { CollectionOverview as CollectionOverviewData, GameCollectionStats } from "@/lib/db/collection.ts";
import type { ProductCollectionStats } from "@/lib/db/products-collection.ts";

export function pct(owned: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((owned / total) * 1000) / 10);
}

export function CompletionBar({
  label,
  hint,
  owned,
  total,
  tone,
  icon,
}: {
  label: string;
  hint?: string;
  owned: number;
  total: number;
  /** `paint` sert la progression de peinture des figurines. */
  tone: "master" | "game" | "paint";
  icon: React.ReactNode;
}) {
  const value = pct(owned, total);
  const barColor = tone === "master" ? "bg-primary" : tone === "paint" ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-medium">
          {icon}
          {label}
          {hint ? <span className="hidden text-xs font-normal text-muted-foreground sm:inline">· {hint}</span> : null}
        </span>
        <span className="tabular-nums text-muted-foreground">
          <span className="font-semibold text-foreground">{owned}</span> / {total}
          <span className="ml-1.5 tabular-nums">({value}%)</span>
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${barColor} transition-all`} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function StatTile({ icon, value, label }: { icon: React.ReactNode; value: string | number; label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card p-4">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="truncate text-2xl font-bold tabular-nums leading-tight">{value}</div>
        <div className="truncate text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}

function GameCard({ game, basePath }: { game: GameCollectionStats; basePath: string }) {
  const t = useTranslations("Collection");
  const locale = useLocale();
  const [showSets, setShowSets] = useState(false);
  const hasSets = game.sets.length > 0;

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-3 border-b p-4">
        <div
          className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted"
          style={game.color ? { backgroundColor: `${game.color}20` } : undefined}
        >
          {game.icon ? (
            <Image src={game.icon} alt={game.name} width={44} height={44} unoptimized className="size-11 object-contain" />
          ) : (
            <Gamepad2 className="size-5 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold leading-tight">{game.name}</h3>
          <p className="text-xs text-muted-foreground">
            {t("game.copies", { count: game.copies })}
            {hasSets ? ` · ${t("game.sets", { count: game.sets.length })}` : ""}
          </p>
        </div>
        <Button asChild size="sm" variant="secondary" className="shrink-0">
          <Link href={`${basePath}/${game.slug ?? game.gameId}`}>{t("game.open")}</Link>
        </Button>
      </div>

      <div className="space-y-3 p-4">
        <CompletionBar
          label={t("masterSet.label")}
          hint={t("masterSet.hint")}
          owned={game.masterOwned}
          total={game.masterTotal}
          tone="master"
          icon={<Layers className="size-4 text-primary" />}
        />
        <CompletionBar
          label={t("gameSet.label")}
          hint={t("gameSet.hint")}
          owned={game.gameOwned}
          total={game.gameTotal}
          tone="game"
          icon={<LayoutGrid className="size-4 text-emerald-500" />}
        />

        {/* La valeur du jeu se lit ici, telle qu'elle a été calculée ; elle se
            recalcule sur la page du jeu, où l'on voit ce qu'elle compte. */}
        {game.value ? (
          <p className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Coins className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              {t("value.title")}
            </span>
            <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatCardPrice(
                { amount: game.value.amount, currency: game.value.currency },
                locale
              )}
            </span>
          </p>
        ) : null}

        {hasSets ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-full justify-center gap-1 text-xs text-muted-foreground"
              onClick={() => setShowSets((v) => !v)}
            >
              {showSets ? t("game.hideSets") : t("game.showSets")}
              {showSets ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </Button>
            {showSets ? (
              <div className="space-y-3 rounded-lg bg-muted/40 p-3">
                {game.sets.map((set) => (
                  <div key={set.setCode} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {set.setCode}
                      </Badge>
                    </div>
                    <CompletionBar
                      label={t("masterSet.short")}
                      owned={set.masterOwned}
                      total={set.masterTotal}
                      tone="master"
                      icon={<Layers className="size-3.5 text-primary" />}
                    />
                    <CompletionBar
                      label={t("gameSet.short")}
                      owned={set.gameOwned}
                      total={set.gameTotal}
                      tone="game"
                      icon={<LayoutGrid className="size-3.5 text-emerald-500" />}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Carte d'un jeu à produits : une gamme de figurines ou de jeu de rôle. Elle
 * reprend la carte d'un jeu de cartes, avec les complétions de son monde —
 * figurines et peinture, ou titres et livres de base.
 */
function productSectionOf(game: ProductCollectionStats): "miniatures" | "books" | "other" {
  if (game.profile === "books") return "books";
  return game.type === "Miniatures" ? "miniatures" : "other";
}

function ProductGameCard({ game, basePath }: { game: ProductCollectionStats; basePath: string }) {
  const t = useTranslations("Collection");
  const books = game.books;
  const paintable = productSectionOf(game) === "miniatures";

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-3 border-b p-4">
        <div
          className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted"
          style={game.color ? { backgroundColor: `${game.color}20` } : undefined}
        >
          {game.icon ? (
            <Image src={game.icon} alt={game.name} width={44} height={44} unoptimized className="size-11 object-contain" />
          ) : books ? (
            <BookOpen className="size-5 text-muted-foreground" />
          ) : (
            <Swords className="size-5 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold leading-tight">{game.name}</h3>
          <p className="text-xs text-muted-foreground">
            {t("game.copies", { count: game.copies })}
            {game.edition ? ` · ${game.edition}` : ""}
          </p>
        </div>
        <Button asChild size="sm" variant="secondary" className="shrink-0">
          <Link href={`${basePath}/${game.slug ?? game.gameId}/products`}>{t("game.open")}</Link>
        </Button>
      </div>

      <div className="space-y-3 p-4">
        {books ? (
          <>
            <CompletionBar
              label={t("products.stats.titles")}
              owned={books.titlesOwned}
              total={books.titlesTotal}
              tone="master"
              icon={<Library className="size-4 text-primary" />}
            />
            <CompletionBar
              label={t("products.stats.core")}
              owned={books.coreOwned}
              total={books.coreTotal}
              tone="paint"
              icon={<BookOpen className="size-4 text-amber-500" />}
            />
          </>
        ) : (
          <>
            <CompletionBar
              label={t("products.stats.units")}
              owned={game.unitsOwned}
              total={game.unitsTotal}
              tone="game"
              icon={<Package className="size-4 text-emerald-500" />}
            />
            {paintable && (
              <CompletionBar
                label={t("products.stats.paint")}
                owned={game.paintedCopies}
                total={game.paintableCopies}
                tone="paint"
                icon={<Brush className="size-4 text-amber-500" />}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

type CollectionOverviewProps = {
  initialOverview: CollectionOverviewData;
  /** Link prefix for per-game pages. Override for a play-group's collection. */
  basePath?: string;
  /** API prefix for reads. Override to view a play-group's shared collection instead of the current user's. */
  apiBasePath?: string;
  /**
   * Route de recalcul de la valeur (POST). La collection personnelle comme
   * celle d'un groupe de jeu en ont une ; absente, la valeur s'affiche sans
   * bouton, en lecture seule.
   */
  valuePath?: string;
  title?: string;
  subtitle?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Liens vers les autres écrans de la collection (decks, wishlists…), sous le titre. */
  shortcuts?: React.ReactNode;
  /**
   * Affiche les jeux à produits (figurines, jeu de rôle). Seule la collection
   * personnelle a leurs pages : la collection d'un groupe de jeu n'en a pas
   * encore, et ses cartes mèneraient à une 404.
   */
  showProductGames?: boolean;
};

export default function CollectionOverview({
  initialOverview,
  basePath = "/collection",
  apiBasePath = "/api/collection",
  showProductGames = true,
  valuePath,
  title,
  subtitle,
  emptyTitle,
  emptyDescription,
  shortcuts,
}: CollectionOverviewProps) {
  const t = useTranslations("Collection");
  const [overview, setOverview] = useState(initialOverview);
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (withEmpty: boolean) => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBasePath}?includeEmpty=${withEmpty}`);
      if (res.ok) {
        setOverview(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [apiBasePath]);

  // Refetch when the toggle changes (skip the very first render — SSR data is "owned only").
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!mounted) {
      setMounted(true);
      return;
    }
    void load(includeEmpty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeEmpty]);

  /**
   * Le recalcul renvoie les valeurs par jeu et leur total : elles remplacent
   * celles de la vue sans recharger tout le reste, qui n'a pas bougé.
   *
   * Elles les remplacent **toutes**, y compris par une absence : un jeu que le
   * recalcul ne renvoie pas n'a plus de valeur, et laisser la précédente à
   * l'écran ferait passer un chiffre périmé pour celui qu'on vient de
   * demander. Même chose pour le total, nul quand il n'y a plus rien à
   * estimer.
   */
  const applyValues = useCallback((payload: unknown) => {
    const { values, value } = (payload ?? {}) as {
      values?: Record<string, CollectionValue>;
      value?: (CollectionValue & { games: number }) | null;
    };
    if (!values) return;

    setOverview((previous) => ({
      ...previous,
      games: previous.games.map((game) => ({ ...game, value: values[game.gameId] })),
      value: value ?? undefined,
    }));
  }, []);

  const hasAnyItems =
    initialOverview.games.some((g) => g.copies > 0) ||
    (showProductGames && (initialOverview.productGames ?? []).some((g) => g.copies > 0));

  // Les jeux à produits se rangent par monde : figurines, gammes de jeu de
  // rôle, et les autres (les coffrets d'un jeu de cartes, d'un jeu de
  // plateau) à part, sans barre de peinture. Les jeux de cartes gardent la
  // grille du haut.
  const productGames = showProductGames
    ? (overview.productGames ?? []).filter((game) => includeEmpty || game.copies > 0)
    : [];
  const productSections = (["miniatures", "books", "other"] as const)
    .map((section) => ({ profile: section, games: productGames.filter((game) => productSectionOf(game) === section) }))
    .filter((section) => section.games.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">{title ?? t("title")}</h1>
        <p className="text-muted-foreground">{subtitle ?? t("subtitle")}</p>
      </div>

      {shortcuts}

      {!hasAnyItems && !includeEmpty ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <Boxes className="size-10 text-muted-foreground" />
          <div>
            <p className="font-semibold">{emptyTitle ?? t("empty.title")}</p>
            <p className="text-sm text-muted-foreground">{emptyDescription ?? t("empty.description")}</p>
          </div>
          <Button asChild>
            <Link href="/games">{t("empty.cta")}</Link>
          </Button>
        </div>
      ) : (
        <>
          {/* Overall stats */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile icon={<Package className="size-5" />} value={overview.totalCopies} label={t("stats.copies")} />
            <StatTile icon={<Layers className="size-5" />} value={overview.masterOwned} label={t("stats.items")} />
            <StatTile
              icon={<Sparkles className="size-5" />}
              value={`${pct(overview.masterOwned, overview.masterTotal)}%`}
              label={t("stats.completion")}
            />
            <StatTile icon={<Gamepad2 className="size-5" />} value={overview.gamesWithItems} label={t("stats.games")} />
          </div>

          {/* Valeur de toute la collection. `totalCopies` est le nombre
              d'exemplaires d'aujourd'hui : c'est lui qui dit si le calcul a
              vieilli. */}
          <CollectionValueSection
            value={overview.value}
            copies={overview.totalCopies}
            recomputePath={valuePath}
            onRecomputed={applyValues}
          />

          {/* Toggle */}
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-sm">
              <button
                type="button"
                onClick={() => setIncludeEmpty(false)}
                aria-pressed={!includeEmpty}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  !includeEmpty ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("toggle.owned")}
              </button>
              <button
                type="button"
                onClick={() => setIncludeEmpty(true)}
                aria-pressed={includeEmpty}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  includeEmpty ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("toggle.all")}
              </button>
            </div>
            {loading ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
          </div>

          {/* Games grid */}
          {overview.games.length === 0 && productSections.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">{t("empty.noGames")}</p>
          ) : (
            <>
              {overview.games.length > 0 && (
                <section className="space-y-3">
                  {productSections.length > 0 && (
                    <h2 className="flex items-center gap-2 text-lg font-semibold">
                      <Layers className="size-5 text-primary" />
                      {t("productSections.cards")}
                    </h2>
                  )}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {overview.games.map((game) => (
                      <GameCard key={game.gameId} game={game} basePath={basePath} />
                    ))}
                  </div>
                </section>
              )}

              {productSections.map((section) => (
                <section key={section.profile} className="space-y-3">
                  <h2 className="flex items-center gap-2 text-lg font-semibold">
                    {section.profile === "books" ? (
                      <BookOpen className="size-5 text-primary" />
                    ) : section.profile === "other" ? (
                      <Package className="size-5 text-primary" />
                    ) : (
                      <Swords className="size-5 text-primary" />
                    )}
                    {t(`productSections.${section.profile}`)}
                    {section.profile === "books" && (
                      <span className="text-sm font-normal text-muted-foreground">
                        {t("productSections.booksHint", { count: section.games.length })}
                      </span>
                    )}
                  </h2>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {section.games.map((game) => (
                      <ProductGameCard key={game.gameId} game={game} basePath={basePath} />
                    ))}
                  </div>
                </section>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}

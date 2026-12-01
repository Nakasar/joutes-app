"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  Boxes,
  Clock,
  Crown,
  Dices,
  Brush,
  Library,
  Loader2,
  Package,
  PackageX,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { SearchableSelect } from "@/components/ui/searchable-select.tsx";
import { CompletionBar } from "@/app/[locale]/(app)/collection/CollectionOverview.tsx";
import { CardSearchInput } from "@/components/cards/CardSearchInput.tsx";
import {
  EMPTY_PRODUCT_FILTERS,
  ProductFilterChips,
  ProductFilters,
  type ProductFilterState,
} from "@/components/products/ProductFilters.tsx";
import { writeProductBrowseState, type ProductBrowseState } from "@/lib/products/browse-state.ts";
import { useUrlQuerySync } from "@/lib/navigation/use-url-query-sync.ts";
import { sameQuery } from "@/lib/navigation/url-query.ts";
import { ALL_EDITIONS } from "@/lib/constants/product-editions.ts";
import { countActiveFacetFilters, serializeCardSearchCriteria } from "@/lib/cards/search-filters.ts";
import { buildProductSearchFields } from "@/lib/products/search.ts";
import type { ProductCollectionItem, ProductCollectionResult } from "@/lib/db/products-collection.ts";
import ProductTile from "@/components/products/ProductTile.tsx";
import { formatPlayDuration } from "@/lib/products/play-format.ts";
import type { PlayLog } from "@/lib/products/tracking.ts";
import ProductSheetDialog, { type OpenProduct } from "@/components/products/ProductSheetDialog.tsx";
import ProductScanner from "@/components/products/ProductScanner.tsx";
import type { OpenedProduct } from "@/lib/products/opened-product.ts";
import { BackLink } from "@/components/navigation/BackLink.tsx";

export default function ProductsBrowser({
  gameId,
  opened,
  gameSlug,
  gameName,
  initialData,
  initialState: requestedState,
  currentEdition,
  basePath = "/collection",
  apiBasePath = "/api/collection",
}: {
  gameId: string;
  /** Fiche demandée par l'adresse (`?product=`), ouverte dès le rendu. */
  opened?: OpenedProduct | null;
  gameSlug: string;
  gameName: string;
  initialData: ProductCollectionResult;
  /** Saisie, filtres et page relus de l'adresse : ceux de `initialData`. */
  initialState: ProductBrowseState;
  /** Édition en cours du jeu : ce que la route rend déjà par défaut. */
  currentEdition?: string;
  basePath?: string;
  apiBasePath?: string;
}) {
  // « Mon suivi » est personnel : sans compte, ou dans la collection d'un
  // groupe, un `?suivi=` d'un lien partagé est ignoré plutôt qu'affiché en
  // pastille sans effet.
  const trackingAvailable = apiBasePath === "/api/collection";
  const initialState: ProductBrowseState =
    trackingAvailable || requestedState.filters.tracking === "all"
      ? requestedState
      : { ...requestedState, filters: { ...requestedState.filters, tracking: "all" } };
  const t = useTranslations("Collection.products");

  const [items, setItems] = useState<ProductCollectionItem[]>(initialData.items);
  const [stats, setStats] = useState(initialData.stats);
  // Le carnet de jeu ne suit aucun filtre : il n'est relu qu'après un
  // changement de suivi, pas à chaque page ou recherche.
  const [playLogState, setPlayLog] = useState(initialData.stats?.playLog);
  const [setCodes] = useState(initialData.setCodes);
  const [editions] = useState(initialData.editions);
  const [facets] = useState(initialData.facets);
  const profile = initialData.profile;
  const [total, setTotal] = useState(initialData.total);
  const [page, setPage] = useState(initialData.page);
  const [totalPages, setTotalPages] = useState(initialData.totalPages);

  const [search, setSearch] = useState(initialState.search);
  const [filters, setFilters] = useState<ProductFilterState>(initialState.filters);
  // Ce que la grille montre — ou est en train de charger —, recopié dans
  // l'adresse : revenir d'une fiche rouvre la même recherche, à la même page.
  const [shown, setShown] = useState<ProductBrowseState>({ ...initialState, page: initialData.page });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [managed, setManaged] = useState<OpenProduct | null>(() =>
    opened ? { ...opened.product, code: opened.code } : null
  );
  const [from, setFrom] = useState(opened?.from ?? null);

  // La fiche ouverte fait partie de l'adresse : le lien se partage.
  const urlState = writeProductBrowseState(shown, currentEdition);
  if (managed) urlState.set("product", managed.id);
  useUrlQuerySync(urlState);

  const controllerRef = useRef<AbortController | null>(null);

  // Le vocabulaire de la saisie vient du catalogue du jeu, comme les filtres :
  // `faction:Rebelles`, `points<=8`, `set:LEG`… Rien n'est codé par jeu.
  const searchFields = useMemo(
    () => buildProductSearchFields(facets, { setCodes }),
    [facets, setCodes]
  );

  const fetchPage = useCallback(
    async (next: { search: string; filters: ProductFilterState; page: number }, options?: { withPlayLog?: boolean }) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setShown(next);

      setLoading(true);
      setLoadError(false);
      try {
        const params = new URLSearchParams({ page: String(next.page), limit: String(initialData.limit) });
        if (next.search.trim()) params.set("search", next.search.trim());
        if (next.filters.setCode !== "all") params.set("setCode", next.filters.setCode);
        // Toujours transmis : sans le paramètre, la route appliquerait son
        // propre défaut, et « toutes les éditions » ne lèverait rien.
        params.set("edition", next.filters.edition);
        if (next.filters.kind !== "all") params.set("kind", next.filters.kind);
        if (next.filters.ownership !== "all") params.set("owned", String(next.filters.ownership === "owned"));
        if (next.filters.shape !== "all") params.set("containers", String(next.filters.shape === "containers"));
        if (next.filters.tracking !== "all") params.set("tracking", next.filters.tracking);
        if (options?.withPlayLog) params.set("playLog", "1");
        for (const [key, value] of serializeCardSearchCriteria(next.filters.criteria)) {
          params.set(key, value);
        }

        const response = await fetch(
          `${apiBasePath}/games/${encodeURIComponent(gameSlug)}/products?${params}`,
          { signal: controller.signal }
        );
        if (!response.ok) throw new Error("failed");
        const data: ProductCollectionResult = await response.json();

        setItems(data.items);
        setStats(data.stats);
        if (data.stats?.playLog) setPlayLog(data.stats.playLog);
        setTotal(data.total);
        setPage(data.page);
        setTotalPages(data.totalPages);
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setLoadError(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [apiBasePath, gameSlug, initialData.limit]
  );

  // Le rendu serveur fournit déjà la page demandée par l'adresse : la recherche
  // n'est relancée que si la saisie ou les filtres s'écartent de ce qui est
  // affiché — pas au montage, ni quand on revient sur la page.
  useEffect(() => {
    if (search === shown.search && sameQuery(filters, shown.filters)) {
      return;
    }

    const timeout = setTimeout(() => {
      void fetchPage({ search, filters, page: 1 });
    }, 300);

    return () => clearTimeout(timeout);
  }, [search, filters, fetchPage, shown.search, shown.filters]);

  const goToPage = (next: number) => {
    void fetchPage({ search, filters, page: next });
    // Les boutons sont sous la grille : sans cela, la nouvelle page s'affiche
    // hors de vue et il faut remonter à la main pour la lire.
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const changeFilters = (next: Partial<ProductFilterState>) =>
    setFilters((current) => ({ ...current, ...next }));

  /** Remet tout à zéro d'un geste — saisie comprise, comme la recherche de cartes. */
  const resetAll = () => {
    setSearch("");
    setFilters({ ...EMPTY_PRODUCT_FILTERS, edition: currentEdition ?? ALL_EDITIONS });
  };

  /**
   * Mise à jour immédiate de la tuile ouverte, pour que le dialogue et la
   * grille ne se contredisent pas.
   *
   * La page entière est rechargée à la fermeture, et non ici : ajouter une
   * figurine change aussi la complétude des boîtes qui la contiennent, y
   * compris hors de l'écran. Une seule requête à la fin plutôt qu'une à chaque
   * clic dans le dialogue.
   */
  const dirtyRef = useRef(false);
  const refreshQuantity = (productId: string, quantity: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== productId || item.quantity === quantity) return item;
        dirtyRef.current = true;
        return { ...item, quantity };
      })
    );
  };

  /** Relit la grille si une fiche ou le scanner a changé la collection. */
  const refreshIfDirty = () => {
    if (dirtyRef.current) {
      dirtyRef.current = false;
      void fetchPage({ search, filters, page }, { withPlayLog: true });
    }
  };

  const closeManager = () => {
    setManaged(null);
    setFrom(null);
    refreshIfDirty();
  };

  // Une gamme de jeu de rôle n'a pas d'édition à choisir ici, mais ses
  // statistiques se lisent quand même dans ce cadre.
  const showStatsBox = stats !== null || editions.length > 0;

  const activeSet =
    filters.setCode !== "all" ? stats?.sets.find((row) => row.setCode === filters.setCode) : undefined;
  const productsOwned = activeSet?.productsOwned ?? stats?.productsOwned ?? 0;
  const productsTotal = activeSet?.productsTotal ?? stats?.productsTotal ?? 0;
  const unitsOwned = activeSet?.unitsOwned ?? stats?.unitsOwned ?? 0;
  const unitsTotal = activeSet?.unitsTotal ?? stats?.unitsTotal ?? 0;

  // L'édition annoncée est celle que les nombres couvrent vraiment ; sans
  // statistiques — un catalogue vide pour cette édition —, celle qui est
  // demandée, faute de mieux.
  const statsEdition =
    stats?.edition ?? (filters.edition !== ALL_EDITIONS ? filters.edition : undefined);

  const activeFilterCount = countActiveFacetFilters(filters.criteria);
  // L'édition est mise à part : elle est toujours posée, et une grille vide
  // s'explique autrement selon qu'elle est seule en cause ou non.
  const narrowed =
    search.trim().length > 0 ||
    filters.setCode !== "all" ||
    filters.kind !== "all" ||
    filters.ownership !== "all" ||
    filters.shape !== "all" ||
    filters.tracking !== "all" ||
    activeFilterCount > 0;
  const resettable = narrowed || filters.edition !== (currentEdition ?? ALL_EDITIONS);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <BackLink
          href={`${basePath}/${gameSlug}`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          label={t("backToCollection", { game: gameName })}
        >
          <ArrowLeft className="size-4" />
        </BackLink>
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle", { game: gameName })}</p>
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Sur bureau les filtres vivent dans une colonne à demeure, comme la
            recherche de cartes : ils restent lisibles pendant qu'on parcourt le
            catalogue. Sur mobile, la colonne se déplie. */}
        <aside className={`${filtersOpen ? "block" : "hidden"} lg:block lg:w-72 lg:shrink-0`}>
          <ProductFilters
            state={filters}
            onChange={changeFilters}
            setCodes={setCodes}
            editions={editions}
            facets={facets}
            showOwnership
            // Le suivi est personnel : pas dans la collection d'un groupe.
            showTracking={trackingAvailable}
            profile={profile}
            // L'édition se choisit au-dessus des statistiques : c'est elle qui
            // décide de ce qu'elles comptent, la ranger ici la couperait de ses
            // barres de complétion.
            showEdition={false}
            resettable={resettable}
            onReset={resetAll}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {showStatsBox && (
            <div className="flex flex-col gap-4 rounded-xl border bg-card p-4">
              {/* Le sélecteur est rendu même sans statistiques : une édition en
                  cours dont le catalogue est vide n'en donne aucune, et sans lui
                  rien ne permettrait plus d'aller voir les autres éditions. */}
              {editions.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="text-sm font-semibold">{t("stats.title")}</span>
                    <span className="text-xs text-muted-foreground">
                      {statsEdition ? t("stats.scopedTo", { edition: statsEdition }) : t("stats.allEditions")}
                    </span>
                  </div>
                  <SearchableSelect
                    label={t("filters.edition")}
                    value={filters.edition}
                    onValueChange={(edition) => changeFilters({ edition })}
                    allLabel={t("filters.allEditions")}
                    allValue={ALL_EDITIONS}
                    options={editions.map((value) => ({ value, label: value }))}
                    className="w-auto min-w-[12rem]"
                  />
                </div>
              )}

              {stats?.books ? (
                <>
                  <BookStats books={stats.books} activeLine={filters.setCode} productsOwned={productsOwned} productsTotal={productsTotal} />
                  {playLogState ? <PlayLogStats log={playLogState} /> : null}
                </>
              ) : stats && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <CompletionBar
                    label={t("stats.catalog")}
                    hint={t("stats.catalogHint")}
                    owned={productsOwned}
                    total={productsTotal}
                    tone="master"
                    icon={<Boxes className="size-4 text-primary" />}
                  />
                  <CompletionBar
                    label={t("stats.units")}
                    hint={t("stats.unitsHint")}
                    owned={unitsOwned}
                    total={unitsTotal}
                    tone="game"
                    icon={<Package className="size-4 text-emerald-500" />}
                  />
                  <CompletionBar
                    label={t("stats.paint")}
                    hint={t("stats.paintHint")}
                    owned={stats.paintedCopies}
                    total={stats.paintableCopies}
                    tone="paint"
                    icon={<Brush className="size-4 text-amber-500" />}
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-[240px] flex-1 items-center">
              <CardSearchInput
                value={search}
                onChange={setSearch}
                fields={searchFields}
                placeholder={t("filters.searchPlaceholder")}
              />
            </div>

            <ProductScanner
              gameId={gameId}
              gameSlug={gameSlug}
              gameName={gameName}
              signedIn={true}
              basePath="/collection"
              apiBasePath={apiBasePath}
              onOpenProduct={(product, code) => setManaged({ ...product, code })}
              onAdded={() => {
                dirtyRef.current = true;
              }}
              onClose={refreshIfDirty}
            />

            <Button
              type="button"
              variant="outline"
              onClick={() => setFiltersOpen((open) => !open)}
              className="h-10 lg:hidden"
            >
              <SlidersHorizontal className="h-4 w-4" />
              {t("filters.title")}
              {activeFilterCount > 0 ? (
                <span className="rounded-full bg-primary/10 px-1.5 text-xs text-primary">{activeFilterCount}</span>
              ) : null}
            </Button>
          </div>

          <ProductFilterChips
            search={search}
            onSearchChange={setSearch}
            fields={searchFields}
            state={filters}
            onChange={changeFilters}
            editions={editions}
            profile={profile}
          />

          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{t("filters.results", { count: total })}</span>
            {loading && <Loader2 className="size-4 animate-spin" />}
          </div>

          {loadError ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
              <SlidersHorizontal className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{t("empty.loadError")}</p>
              <Button variant="outline" size="sm" onClick={() => void fetchPage({ search, filters, page })}>
                {t("filters.retry")}
              </Button>
            </div>
          ) : items.length === 0 && !loading ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-16 text-center">
              <PackageX className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {narrowed
                  ? t("empty.noResults")
                  : filters.edition !== ALL_EDITIONS
                    ? t("empty.noEdition")
                    : t("empty.noCatalog", { game: gameName })}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
              {items.map((item) => (
                <ProductTile
                  key={item.id}
                  product={item}
                  profile={profile}
                  kindLabel={t(`kinds.${item.kind}`)}
                  editionLabel={
                    item.edition && item.edition !== currentEdition
                      ? t("tile.edition", { edition: item.edition })
                      : undefined
                  }
                  onManage={() => setManaged({ id: item.id, name: item.name })}
                />
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-3 text-sm">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => goToPage(page - 1)}
              >
                {t("filters.previous")}
              </Button>
              <span className="text-muted-foreground tabular-nums">
                {t("filters.pageOf", { page, totalPages })}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => goToPage(page + 1)}
              >
                {t("filters.next")}
              </Button>
            </div>
          )}
        </div>
      </div>

      <ProductSheetDialog
        product={managed}
        gameSlug={gameSlug}
        gameName={gameName}
        apiBasePath={apiBasePath}
        from={from}
        backHref={from ? `/collection/${encodeURIComponent(from.slug)}/products` : undefined}
        onClose={closeManager}
        onTrackingChanged={() => {
          dirtyRef.current = true;
        }}
        onChanged={(quantity) => managed && refreshQuantity(managed.id, quantity)}
      />
    </div>
  );
}

/**
 * Complétion d'une gamme de jeu de rôle : en titres, la VF et la VO d'un même
 * livre comptant une fois. Les impressions — chaque langue à part — restent
 * lisibles en troisième barre, pour qui collectionne les deux.
 *
 * Quand une ligne est filtrée, seule sa barre est mise en avant : les autres
 * restent visibles, pour situer la ligne dans la gamme.
 */
function BookStats({
  books,
  activeLine,
  productsOwned,
  productsTotal,
}: {
  books: NonNullable<NonNullable<ProductCollectionResult["stats"]>["books"]>;
  activeLine: string;
  productsOwned: number;
  productsTotal: number;
}) {
  const t = useTranslations("Collection.products");

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <CompletionBar
          label={t("stats.titles")}
          hint={t("stats.titlesHint")}
          owned={books.titlesOwned}
          total={books.titlesTotal}
          tone="master"
          icon={<Library className="size-4 text-primary" />}
        />
        <CompletionBar
          label={t("stats.core")}
          hint={t("stats.coreHint")}
          owned={books.coreOwned}
          total={books.coreTotal}
          tone="paint"
          icon={<BookMarked className="size-4 text-amber-500" />}
        />
        <CompletionBar
          label={t("stats.prints")}
          hint={t("stats.printsHint")}
          owned={productsOwned}
          total={productsTotal}
          tone="game"
          icon={<BookOpen className="size-4 text-emerald-500" />}
        />
      </div>

      {books.lines.length > 1 && (
        <div className="grid gap-3 border-t pt-3 sm:grid-cols-2 xl:grid-cols-3">
          {books.lines.map((line) => (
            <div
              key={line.setCode}
              className={activeLine !== "all" && activeLine !== line.setCode ? "opacity-50" : undefined}
            >
              <CompletionBar
                label={line.setCode}
                owned={line.titlesOwned}
                total={line.titlesTotal}
                tone="master"
                icon={<BookOpen className="size-4 text-muted-foreground" />}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Carnet de jeu (issue #460) : ce que la personne a joué, mené et lu dans la
 * gamme, d'après son suivi. Un titre compte une fois, VF et VO confondues.
 */
function PlayLogStats({ log }: { log: PlayLog }) {
  const t = useTranslations("Collection.products");
  const locale = useLocale();
  if (log.adventuresTotal === 0 && log.booksTotal === 0) return null;

  const facts = [
    log.adventuresInProgress > 0
      ? { icon: <Dices className="size-3.5" />, text: t("playLog.inProgress", { count: log.adventuresInProgress }) }
      : null,
    log.gmAdventures > 0
      ? { icon: <Crown className="size-3.5" />, text: t("playLog.gm", { count: log.gmAdventures, plays: log.gmPlays }) }
      : null,
    log.minutes > 0
      ? {
          icon: <Clock className="size-3.5" />,
          text: t("playLog.time", { duration: formatPlayDuration(log.minutes, locale), sessions: log.sessions }),
        }
      : null,
  ].filter((fact): fact is { icon: React.ReactElement; text: string } => fact !== null);

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <span className="text-sm font-semibold">{t("playLog.title")}</span>
      <div className="grid gap-4 sm:grid-cols-2">
        {log.adventuresTotal > 0 ? (
          <CompletionBar
            label={t("playLog.adventures")}
            owned={log.adventuresPlayed}
            total={log.adventuresTotal}
            tone="game"
            icon={<Dices className="size-4 text-emerald-500" />}
          />
        ) : null}
        {log.booksTotal > 0 ? (
          <CompletionBar
            label={t("playLog.books")}
            owned={log.booksRead}
            total={log.booksTotal}
            tone="master"
            icon={<BookOpenCheck className="size-4 text-primary" />}
          />
        ) : null}
      </div>
      {facts.length > 0 ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {facts.map((fact) => (
            <span key={fact.text} className="inline-flex items-center gap-1">
              {fact.icon}
              {fact.text}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

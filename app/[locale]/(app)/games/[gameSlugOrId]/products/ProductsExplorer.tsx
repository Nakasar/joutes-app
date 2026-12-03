"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/navigation.ts";
import { useTranslations } from "next-intl";
import { Library, Loader2, PackagePlus, PackageX, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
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
import ProductSheetDialog, { type OpenProduct } from "@/components/products/ProductSheetDialog.tsx";
import ProductScanner from "@/components/products/ProductScanner.tsx";
import ProposeProductDialog from "@/components/contributions/ProposeProductDialog.tsx";
import type { OpenedProduct } from "@/lib/products/opened-product.ts";

/**
 * Catalogue d'un jeu. Le même écran sert connecté et déconnecté : sans session,
 * il n'y a simplement rien à marquer comme possédé, et la grille invite à se
 * connecter plutôt que de mentir avec des tuiles grises.
 */
export default function ProductsExplorer({
  gameId,
  opened,
  gameSlug,
  gameName,
  initialData,
  initialState: requestedState,
  currentEdition,
  signedIn,
}: {
  gameId: string;
  /** Fiche demandée par l'adresse (`?product=`), ouverte dès le rendu. */
  opened?: OpenedProduct | null;
  gameSlug: string;
  gameName: string;
  initialData: ProductCollectionResult;
  /** Saisie, filtres et page relus de l'adresse : ceux de `initialData`. */
  initialState: ProductBrowseState;
  /** Édition en cours du jeu : ce que l'API montre déjà par défaut. */
  currentEdition?: string;
  signedIn: boolean;
}) {
  // « Mon suivi » est personnel : sans compte, ou dans la collection d'un
  // groupe, un `?suivi=` d'un lien partagé est ignoré plutôt qu'affiché en
  // pastille sans effet.
  const trackingAvailable = signedIn;
  const initialState: ProductBrowseState =
    trackingAvailable || requestedState.filters.tracking === "all"
      ? requestedState
      : { ...requestedState, filters: { ...requestedState.filters, tracking: "all" } };
  const t = useTranslations("Collection.products");
  const tContrib = useTranslations("Contributions.sheet");

  const [items, setItems] = useState<ProductCollectionItem[]>(initialData.items);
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
  const [proposing, setProposing] = useState(false);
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
  const dirtyRef = useRef(false);

  const searchFields = useMemo(
    () => buildProductSearchFields(facets, { setCodes }),
    [facets, setCodes]
  );

  const fetchPage = useCallback(
    async (next: { search: string; filters: ProductFilterState; page: number }) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setShown(next);

      setLoading(true);
      setLoadError(false);
      try {
        const params = new URLSearchParams({ page: String(next.page), limit: "48" });
        if (next.search.trim()) params.set("search", next.search.trim());
        if (next.filters.setCode !== "all") params.set("setCode", next.filters.setCode);
        if (next.filters.kind !== "all") params.set("kind", next.filters.kind);
        // Toujours transmis : sans le paramètre, la route appliquerait son
        // propre défaut, et « toutes les éditions » ne lèverait rien.
        params.set("edition", next.filters.edition);
        if (next.filters.shape !== "all") params.set("containers", String(next.filters.shape === "containers"));
        if (next.filters.tracking !== "all") params.set("tracking", next.filters.tracking);
        for (const [key, value] of serializeCardSearchCriteria(next.filters.criteria)) {
          params.set(key, value);
        }

        // Connecté, la route de collection rend le même catalogue annoté de la
        // possession ; sinon, la route publique le rend nu.
        const url = signedIn
          ? `/api/collection/games/${encodeURIComponent(gameSlug)}/products?${params}`
          : `/api/games/${encodeURIComponent(gameSlug)}/products?${params}`;

        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("failed");
        const data: ProductCollectionResult = await response.json();

        setItems(data.items);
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
    [gameSlug, signedIn]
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

  const changeFilters = (next: Partial<ProductFilterState>) =>
    setFilters((current) => ({ ...current, ...next }));

  const resetAll = () => {
    setSearch("");
    setFilters({ ...EMPTY_PRODUCT_FILTERS, edition: currentEdition ?? ALL_EDITIONS });
  };

  /** Relit la grille si une fiche ou le scanner a changé la collection. */
  const refreshIfDirty = () => {
    if (dirtyRef.current) {
      dirtyRef.current = false;
      void fetchPage({ search, filters, page });
    }
  };

  const closeManager = () => {
    setManaged(null);
    setFrom(null);
    refreshIfDirty();
  };

  const activeFilterCount = countActiveFacetFilters(filters.criteria);
  const narrowed =
    search.trim().length > 0 ||
    filters.setCode !== "all" ||
    filters.kind !== "all" ||
    filters.shape !== "all" ||
    filters.tracking !== "all" ||
    activeFilterCount > 0;
  const resettable = narrowed || filters.edition !== (currentEdition ?? ALL_EDITIONS);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">{t("explorerTitle", { game: gameName })}</h1>
          <p className="text-muted-foreground">{t("explorerSubtitle")}</p>
        </div>
        {signedIn && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setProposing(true)}>
              <PackagePlus className="size-4" />
              {tContrib("proposeProduct")}
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/collection/${gameSlug}/products`}>
                <Library className="size-4" />
                {t("goToCollection")}
              </Link>
            </Button>
          </div>
        )}
        <ProposeProductDialog
          open={proposing}
          onOpenChange={setProposing}
          gameSlug={gameSlug}
          onDone={(done) => {
            if (done.status === "published") {
              dirtyRef.current = true;
              refreshIfDirty();
            }
          }}
        />
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className={`${filtersOpen ? "block" : "hidden"} lg:block lg:w-72 lg:shrink-0`}>
          <ProductFilters
            state={filters}
            onChange={changeFilters}
            setCodes={setCodes}
            editions={editions}
            profile={profile}
            facets={facets}
            showTracking={trackingAvailable}
            resettable={resettable}
            onReset={resetAll}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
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
              signedIn={signedIn}
              basePath="/games"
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

          {!signedIn && items.length > 0 && (
            <p className="rounded-xl border border-dashed p-3 text-center text-sm text-muted-foreground">
              {t("signedOutHint")}{" "}
              <Link href="/login" className="text-primary hover:underline">
                {t("signIn")}
              </Link>
            </p>
          )}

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
                onClick={() => void fetchPage({ search, filters, page: page - 1 })}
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
                onClick={() => void fetchPage({ search, filters, page: page + 1 })}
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
        from={from}
        backHref={from ? `/games/${encodeURIComponent(from.slug)}/products` : undefined}
        publicView={!signedIn}
        onClose={closeManager}
        onTrackingChanged={() => {
          dirtyRef.current = true;
        }}
        onChanged={() => {
          dirtyRef.current = true;
        }}
      />
    </div>
  );
}

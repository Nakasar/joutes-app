"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/navigation.ts";
import CardImage from "@/components/cards/CardImage.tsx";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Minus,
  Plus,
  SlidersHorizontal,
  Layers,
  LayoutGrid,
  Package,
  Boxes,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import CollectionManager from "@/app/[locale]/(app)/games/[gameSlugOrId]/cards/[cardId]/CollectionManager.tsx";
import AddToWishlistButton from "@/components/AddToWishlistButton.tsx";
import { CompletionBar } from "@/app/[locale]/(app)/collection/CollectionOverview.tsx";
import CollectionTransfer, { type CollectionFormatOption } from "./CollectionTransfer.tsx";
import AddSetDialog from "./AddSetDialog.tsx";
import CollectionValueSection from "@/app/[locale]/(app)/collection/CollectionValueSection.tsx";
import type { CollectionValue } from "@/lib/collection/value.ts";
import type { CardVariant, CollectionItem, GameCollectionResult } from "@/lib/db/collection.ts";
import { CardPriceTag } from "@/components/cards/CardPriceTag.tsx";
import {
  collectionApiParams,
  writeCollectionBrowseState,
  type CardOwnershipFilter,
  type CollectionBrowseState,
} from "@/lib/collection/browse-state.ts";
import { CardSearchToolbar } from "@/components/cards/CardSearchToolbar.tsx";
import { SearchTokenChips } from "@/components/cards/SearchTokenChips.tsx";
import {
  parseCardSearchCriteria,
  serializeCardSearchCriteria,
  type CardFilterFacet,
  type CardSearchCriteria,
} from "@/lib/cards/search-filters.ts";
import { parseSearchSyntax, type SearchField } from "@/lib/cards/search-syntax.ts";
import { useUrlQuerySync } from "@/lib/navigation/use-url-query-sync.ts";
import { sameQuery } from "@/lib/navigation/url-query.ts";
import { BackLink } from "@/components/navigation/BackLink.tsx";

type Props = {
  gameSlug: string;
  gameName: string;
  initialData: GameCollectionResult;
  /** Saisie, filtres et page relus de l'adresse : ceux de `initialData`. */
  initialState: CollectionBrowseState;
  /** Link prefix for the overview/sets/boosters/card-detail navigation. Override for a play-group's collection. */
  basePath?: string;
  /** API prefix for reads/writes. Override to manage a play-group's shared collection instead of the current user's. */
  apiBasePath?: string;
  /** Boosters aren't tracked per play-group yet, so group pages hide the link. */
  showBoosters?: boolean;
  /** Le jeu a un catalogue de produits : la collection de figurines est accessible d'ici. */
  hasProducts?: boolean;
  /** Set when browsing a play-group's shared collection — enables username autocompletion when marking a card borrowed. */
  playGroupId?: string;
  /**
   * Route de recalcul de la valeur du jeu (POST). La collection personnelle
   * comme celle d'un groupe de jeu en ont une ; absente, la valeur s'affiche
   * sans bouton, en lecture seule.
   */
  valuePath?: string;
  /**
   * Formats d'import/export proposés. Absent = pas de transfert : les routes
   * correspondantes ne visent que la collection personnelle.
   */
  transferFormats?: CollectionFormatOption[];
  /** Langues réglées pour le jeu, proposées à l'ajout d'un exemplaire (cf. `CollectionManager`). */
  languages?: string[];
  /**
   * Facettes et vocabulaire de la barre de recherche, ceux de la galerie de
   * cartes plus `owned`, `foil` et `cond` (cf. `lib/collection/query.ts`).
   */
  searchSetup: { facets: CardFilterFacet[]; fields: SearchField[] };
};

type ManageableCard = Pick<
  CollectionItem,
  "id" | "name" | "setCode" | "collectorNumber" | "image" | "orientation" | "quantity" | "foil" | "printings"
>;

export default function GameCollectionBrowser({
  gameSlug,
  gameName,
  initialData,
  initialState,
  basePath = "/collection",
  apiBasePath = "/api/collection",
  showBoosters = true,
  hasProducts = false,
  playGroupId,
  valuePath,
  transferFormats,
  languages,
  searchSetup,
}: Props) {
  const t = useTranslations("Collection");
  const tProducts = useTranslations("Collection.products");

  const [items, setItems] = useState<CollectionItem[]>(initialData.items);
  const [stats, setStats] = useState(initialData.stats);
  const [total, setTotal] = useState(initialData.total);
  const [page, setPage] = useState(initialData.page);
  const [totalPages, setTotalPages] = useState(initialData.totalPages);

  const [search, setSearch] = useState(initialState.search);
  const [filters, setFilters] = useState<[string, string][]>(initialState.filters);
  const [ownership, setOwnership] = useState<CardOwnershipFilter>(initialState.ownership);
  // Ce que la grille montre — ou est en train de charger —, recopié dans
  // l'adresse : revenir d'une fiche rouvre la même recherche, à la même page.
  const [shown, setShown] = useState<CollectionBrowseState>({ ...initialState, page: initialData.page });
  useUrlQuerySync(writeCollectionBrowseState(shown));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [manageCard, setManageCard] = useState<ManageableCard | null>(null);
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [variants, setVariants] = useState<CardVariant[] | null>(null);
  const [variantsLoading, setVariantsLoading] = useState(false);

  const controllerRef = useRef<AbortController | null>(null);

  // Ids des cartes déjà présentes dans une wishlist de l'utilisateur connecté
  // (cœur rouge sur les tuiles). Best-effort : ignoré si non connecté.
  const [wishlistedIds, setWishlistedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/wishlists/mine/card-ids?gameSlug=${encodeURIComponent(gameSlug)}`);
        if (!res.ok) return;
        const data: { cardIds?: string[] } = await res.json();
        if (!cancelled && Array.isArray(data.cardIds)) {
          setWishlistedIds(new Set(data.cardIds));
        }
      } catch {
        // Sans cette info, les cœurs restent neutres.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gameSlug]);

  const fetchPage = useCallback(
    async (opts: CollectionBrowseState) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setShown(opts);
      setLoading(true);
      // Effacé dès le départ : garder le message d'échec pendant le nouvel essai
      // masquerait la grille et donnerait, là encore, l'impression que le clic
      // n'a rien déclenché.
      setLoadError(false);
      try {
        const params = collectionApiParams(opts);

        const res = await fetch(`${apiBasePath}/games/${gameSlug}?${params.toString()}`, {
          signal: controller.signal,
        });
        // Une réponse en échec laissait la liste précédente à l'écran sans rien
        // dire : une recherche qui échoue paraissait alors n'avoir aucun effet.
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: GameCollectionResult = await res.json();
        if (controller.signal.aborted) return;
        setItems(data.items);
        setStats(data.stats);
        setTotal(data.total);
        setPage(data.page);
        setTotalPages(data.totalPages);
        setLoadError(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Failed to load collection:", error);
        setLoadError(true);
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
          setLoading(false);
        }
      }
    },
    [gameSlug, apiBasePath]
  );

  // Debounced refetch on filter changes. Le rendu serveur fournit déjà la page
  // demandée par l'adresse : rien n'est relancé tant que les filtres sont ceux
  // affichés — ni au montage, ni quand on revient sur la page.
  useEffect(() => {
    const asked = { search, filters, ownership };
    const displayed = { search: shown.search, filters: shown.filters, ownership: shown.ownership };
    if (sameQuery(asked, displayed)) {
      return;
    }
    const delay = search.trim() ? 300 : 0;
    const timer = window.setTimeout(() => {
      void fetchPage({ search, filters, ownership, page: 1 });
    }, delay);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, filters, ownership, shown]);

  // Fetch other printings of the open card's name (only re-fetches when the name
  // changes, so clicking between variants of the same card doesn't re-fetch).
  useEffect(() => {
    if (!manageCard) {
      setVariants(null);
      return;
    }
    const controller = new AbortController();
    setVariantsLoading(true);
    fetch(`${apiBasePath}/games/${gameSlug}/variants?name=${encodeURIComponent(manageCard.name)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((data: CardVariant[]) => {
        if (!controller.signal.aborted) setVariants(data);
      })
      .catch((err) => {
        if (err.name !== "AbortError") setVariants([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setVariantsLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manageCard?.name, gameSlug, apiBasePath]);

  const goToPage = (next: number) => {
    if (next < 1 || next > totalPages || loading) return;
    void fetchPage({ search, filters, ownership, page: next });
    // Les boutons sont sous la grille : sans cela, la nouvelle page s'affiche
    // hors de vue et il faut remonter à la main pour la lire.
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const setQuantity = (cardId: string, quantity: number) => {
    setItems((prev) => prev.map((it) => (it.id === cardId ? { ...it, quantity } : it)));
  };

  const addOne = async (card: CollectionItem) => {
    setBusyCardId(card.id);
    const previous = card.quantity;
    setQuantity(card.id, previous + 1); // optimistic
    try {
      const res = await fetch(`${apiBasePath}/cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: card.id,
          name: card.name,
          setCode: card.setCode,
          collectorNumber: String(card.collectorNumber),
          image: card.image,
        }),
      });
      if (!res.ok) setQuantity(card.id, previous);
    } catch {
      setQuantity(card.id, previous);
    } finally {
      setBusyCardId(null);
    }
  };

  const removeOne = async (card: CollectionItem) => {
    if (card.quantity <= 0) return;
    setBusyCardId(card.id);
    const previous = card.quantity;
    setQuantity(card.id, previous - 1); // optimistic
    try {
      const res = await fetch(`${apiBasePath}/cards/${encodeURIComponent(card.id)}`, { method: "DELETE" });
      if (!res.ok) setQuantity(card.id, previous);
    } catch {
      setQuantity(card.id, previous);
    } finally {
      setBusyCardId(null);
    }
  };

  const resultRange =
    total === 0
      ? { start: 0, end: 0 }
      : { start: (page - 1) * initialData.limit + 1, end: Math.min(page * initialData.limit, total) };

  // L'extension filtrée se lit dans la saisie (`set:OGN`) : c'est elle dont on
  // montre la complétion.
  const setCode = useMemo(
    () => parseSearchSyntax(shown.search, searchSetup.fields).setCode,
    [shown.search, searchSetup.fields]
  );
  const activeSetStats = useMemo(
    () => (setCode ? stats?.sets.find((s) => s.setCode === setCode) ?? null : null),
    [stats, setCode]
  );
  const criteria = useMemo<CardSearchCriteria>(
    () => parseCardSearchCriteria(new URLSearchParams(filters), searchSetup.facets),
    [filters, searchSetup.facets]
  );
  const reload = () => fetchPage({ search, filters, ownership, page: 1 });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3">
        {/* La collection personnelle porte le fil d'Ariane du jeu, posé par la
            page ; celle d'un groupe garde son retour vers le groupe. */}
        {basePath !== "/collection" && (
          <BackLink
            href={basePath}
            className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            label={t("game.backToOverview")}
          >
            <ArrowLeft className="size-4" />
          </BackLink>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-tight">{gameName}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" className="gap-2">
              <Link href={`${basePath}/${gameSlug}/sets`}>
                <Boxes className="size-4" />
                {t("sets.title")}
              </Link>
            </Button>
            {showBoosters && (
              <Button asChild variant="outline" className="gap-2">
                <Link href={`${basePath}/${gameSlug}/boosters`}>
                  <Package className="size-4" />
                  {t("boosters.title")}
                </Link>
              </Button>
            )}
            {hasProducts && (
              <Button asChild variant="outline" className="gap-2">
                <Link href={`${basePath}/${gameSlug}/products`}>
                  <Boxes className="size-4" />
                  {tProducts("title")}
                </Link>
              </Button>
            )}
            {transferFormats && transferFormats.length > 0 && (
              <CollectionTransfer
                gameSlug={gameSlug}
                formats={transferFormats}
                onImported={reload}
                searchParams={collectionApiParams(shown).toString()}
                searchText={shown.search}
              />
            )}
            {/* L'ajout d'une extension ne vise, comme l'import, que la
                collection personnelle : ses routes ne connaissent pas les groupes. */}
            {transferFormats && (
              <AddSetDialog
                key={setCode ?? "all"}
                gameSlug={gameSlug}
                initialSetCode={setCode}
                catalogLanguage={languages?.[0]}
                onAdded={reload}
              />
            )}
          </div>
        </div>
      </div>

      {/* Completion — whole game, or the selected set when a set filter is active */}
      {activeSetStats ? (
        <div className="grid grid-cols-1 gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
          <CompletionBar
            label={`${t("masterSet.label")} · ${activeSetStats.setCode}`}
            hint={t("masterSet.hint")}
            owned={activeSetStats.masterOwned}
            total={activeSetStats.masterTotal}
            tone="master"
            icon={<Layers className="size-4 text-primary" />}
          />
          <CompletionBar
            label={`${t("gameSet.label")} · ${activeSetStats.setCode}`}
            hint={t("gameSet.hint")}
            owned={activeSetStats.gameOwned}
            total={activeSetStats.gameTotal}
            tone="game"
            icon={<LayoutGrid className="size-4 text-emerald-500" />}
          />
        </div>
      ) : stats ? (
        <div className="grid grid-cols-1 gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
          <CompletionBar
            label={t("masterSet.label")}
            hint={t("masterSet.hint")}
            owned={stats.masterOwned}
            total={stats.masterTotal}
            tone="master"
            icon={<Layers className="size-4 text-primary" />}
          />
          <CompletionBar
            label={t("gameSet.label")}
            hint={t("gameSet.hint")}
            owned={stats.gameOwned}
            total={stats.gameTotal}
            tone="game"
            icon={<LayoutGrid className="size-4 text-emerald-500" />}
          />
        </div>
      ) : null}

      {/* Valeur du jeu. Elle porte sur toute la collection de ce jeu, pas sur
          l'extension filtrée : un total qui changerait avec un filtre ne se
          comparerait plus à rien. */}
      {stats ? (
        <CollectionValueSection
          value={stats.value}
          copies={stats.copies}
          recomputePath={valuePath}
          onRecomputed={(payload) => {
            const { value } = (payload ?? {}) as { value?: CollectionValue };
            if (value) setStats((previous) => (previous ? { ...previous, value } : previous));
          }}
        />
      ) : null}

      {/* Recherche : la barre de la galerie et des boosters, avec sa syntaxe. */}
      <div className="flex flex-col gap-2">
        <CardSearchToolbar
          query={search}
          onQueryChange={setSearch}
          criteria={criteria}
          onCriteriaChange={(next) => setFilters(serializeCardSearchCriteria(next))}
          facets={searchSetup.facets}
          fields={searchSetup.fields}
          placeholder={t("filters.searchPlaceholder")}
        >
          <div className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-sm">
            <button
              type="button"
              onClick={() => setOwnership("all")}
              aria-pressed={ownership === "all"}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                ownership === "all" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("filters.all")}
            </button>
            <button
              type="button"
              onClick={() => setOwnership("owned")}
              aria-pressed={ownership === "owned"}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                ownership === "owned" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("filters.ownedOnly")}
            </button>
            <button
              type="button"
              onClick={() => setOwnership("unowned")}
              aria-pressed={ownership === "unowned"}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                ownership === "unowned" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("filters.notOwned")}
            </button>
          </div>
        </CardSearchToolbar>
        <SearchTokenChips value={search} onChange={setSearch} fields={searchSetup.fields} />
      </div>

      {/* Result meta */}
      <div className="flex min-h-5 items-center justify-between text-sm text-muted-foreground">
        <span>{t("filters.results", { count: total })}</span>
        {loading ? <Loader2 className="size-4 animate-spin" /> : null}
      </div>

      {/* Grid */}
      {loadError ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <SlidersHorizontal className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t("filters.loadError")}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchPage({ search, filters, ownership, page })}
          >
            {t("filters.retry")}
          </Button>
        </div>
      ) : items.length === 0 && !loading ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-16 text-center">
          <SlidersHorizontal className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t("filters.noResults")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((card, index) => {
            const owned = card.quantity > 0;
            return (
              <div
                // `cards.id` n'est pas unique : deux tirages d'une même carte
                // partagent extension et numéro, donc leur identifiant (deux
                // « Astral Heron VEN 044 », par exemple). Des clés en double
                // rendent la réconciliation de React indéfinie — elle laissait
                // les tuiles du résultat précédent à l'écran, et la recherche
                // paraissait sans effet. Le rang lève l'ambiguïté, rien d'autre
                // ne distinguant deux tirages jumeaux.
                key={`${card.id}-${index}`}
                className={`group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md ${
                  owned ? "ring-1 ring-emerald-500/40" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => setManageCard(card)}
                  className="relative block aspect-[3/4] w-full overflow-hidden bg-muted"
                  aria-label={t("card.manage", { name: card.name })}
                >
                  <CardImage
                    src={card.image}
                    alt={card.name}
                    orientation={card.orientation}
                    frame="3/4"
                    loading="lazy"
                    className={`absolute inset-0 h-full w-full object-cover transition-transform group-hover:scale-[1.03] ${owned ? "" : "opacity-60 grayscale-[35%]"}`}
                  />
                  {owned ? (
                    <span className="absolute right-1.5 top-1.5 rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-bold text-white shadow tabular-nums">
                      ×{card.quantity}
                    </span>
                  ) : null}
                </button>
                <div className="absolute left-1.5 top-1.5 z-10">
                  <AddToWishlistButton
                    iconOnly
                    cardId={card.id}
                    gameSlug={gameSlug}
                    cardName={card.name}
                    setCode={card.setCode}
                    collectorNumber={String(card.collectorNumber)}
                    image={card.image}
                    cardFoil={card.foil === true}
                    printings={card.printings}
                    inWishlist={wishlistedIds.has(card.id)}
                    onAdded={() => setWishlistedIds((prev) => new Set(prev).add(card.id))}
                  />
                </div>
                <div className="flex flex-1 flex-col gap-2 p-2">
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-start justify-between gap-1.5">
                      <p className="min-w-0 flex-1 truncate text-sm font-medium leading-tight" title={card.name}>
                        {card.name}
                      </p>
                      <CardPriceTag price={card.marketPrice} className="text-[11px] leading-tight" />
                    </div>
                    <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                      <span className="truncate">
                        {card.setCode} #{card.collectorNumber}
                      </span>
                      {card.variantsOwned > 0 ? (
                        <span
                          className="inline-flex shrink-0 items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary"
                          title={t("card.variantsBadgeHint")}
                        >
                          {t("card.variantsBadge", { count: card.variantsOwned })}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="mt-auto flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="size-7"
                      disabled={!owned || busyCardId === card.id}
                      onClick={() => removeOne(card)}
                      aria-label={t("card.removeOne")}
                    >
                      <Minus className="size-3.5" />
                    </Button>
                    <span className="flex-1 text-center text-sm font-semibold tabular-nums">{card.quantity}</span>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="size-7"
                      disabled={busyCardId === card.id}
                      onClick={() => addOne(card)}
                      aria-label={t("card.addOne")}
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 ? (
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <p className="text-sm text-muted-foreground">
            {t("filters.range", { start: resultRange.start, end: resultRange.end, total })}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={page === 1 || loading} onClick={() => goToPage(page - 1)}>
              {t("filters.previous")}
            </Button>
            <span className="text-sm text-muted-foreground">
              {t("filters.pageOf", { page, totalPages })}
            </span>
            <Button variant="outline" size="sm" disabled={page === totalPages || loading} onClick={() => goToPage(page + 1)}>
              {t("filters.next")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Manage dialog (full attributes) */}
      <Dialog open={manageCard !== null} onOpenChange={(open) => !open && setManageCard(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          {manageCard ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {manageCard.name}
                  <span className="text-sm font-normal text-muted-foreground">
                    {manageCard.setCode} #{manageCard.collectorNumber}
                  </span>
                </DialogTitle>
              </DialogHeader>
              <div className="flex flex-col gap-4 sm:flex-row">
                <div className="mx-auto flex w-40 flex-col gap-2 sm:mx-0">
                  <CardImage
                    src={manageCard.image}
                    alt={manageCard.name}
                    orientation={manageCard.orientation}
                    className="h-auto w-40 rounded-lg shadow"
                  />
                  <Button asChild variant="outline" size="sm" className="gap-1.5">
                    <Link href={`/games/${gameSlug}/cards/${manageCard.id}`}>
                      <ExternalLink className="size-3.5" />
                      {t("card.viewDetails")}
                    </Link>
                  </Button>
                  <AddToWishlistButton
                    cardId={manageCard.id}
                    gameSlug={gameSlug}
                    cardName={manageCard.name}
                    setCode={manageCard.setCode}
                    collectorNumber={String(manageCard.collectorNumber)}
                    image={manageCard.image}
                    cardFoil={manageCard.foil === true}
                    printings={manageCard.printings}
                    inWishlist={wishlistedIds.has(manageCard.id)}
                    onAdded={() => setWishlistedIds((prev) => new Set(prev).add(manageCard.id))}
                  />
                </div>
                <div className="flex-1">
                  <CollectionManager
                    cardId={manageCard.id}
                    gameSlug={gameSlug}
                    cardName={manageCard.name}
                    setCode={manageCard.setCode}
                    collectorNumber={String(manageCard.collectorNumber)}
                    image={manageCard.image}
                    alwaysFoil={manageCard.foil === true}
                    printings={manageCard.printings}
                    onChange={(quantity) => setQuantity(manageCard.id, quantity)}
                    apiBasePath={apiBasePath}
                    playGroupId={playGroupId}
                    languages={languages}
                  />
                </div>
              </div>

              {/* Other printings of this same card (e.g. alt arts) */}
              {(() => {
                const otherVariants = (variants ?? []).filter(
                  (v) => !(v.setCode === manageCard.setCode && v.collectorNumber === manageCard.collectorNumber)
                );
                if (!variantsLoading && otherVariants.length === 0) return null;
                return (
                  <div className="mt-2 border-t pt-3">
                    <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                      {t("card.variantsSectionTitle")}
                      {variantsLoading ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {otherVariants.map((variant, index) => (
                        <button
                          // Même collision que la grille : deux tirages jumeaux
                          // partagent extension et numéro.
                          key={`${variant.setCode}-${variant.collectorNumber}-${index}`}
                          type="button"
                          onClick={() => setManageCard(variant)}
                          className="flex items-center gap-2 rounded-lg border p-1.5 text-left transition-colors hover:bg-accent"
                        >
                          <CardImage
                            src={variant.image}
                            alt={variant.name}
                            orientation={variant.orientation}
                            frame="10/14"
                            loading="lazy"
                            className="h-14 w-10 shrink-0 rounded object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs text-muted-foreground">
                              {variant.setCode} #{variant.collectorNumber}
                            </p>
                            <p
                              className={`text-xs font-semibold tabular-nums ${
                                variant.quantity > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                              }`}
                            >
                              ×{variant.quantity}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

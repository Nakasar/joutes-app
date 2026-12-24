"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input.tsx";
import { BoosterCard } from "@/lib/types/booster.ts";
import { Link, usePathname, useRouter } from "@/i18n/navigation.ts";
import CardImage from "@/components/cards/CardImage.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useSession } from "@/lib/auth-client.ts";
import AddToWishlistButton from "@/components/AddToWishlistButton.tsx";
import { LayoutGrid, Link2, List, Minus, Plus, SlidersHorizontal, X } from "lucide-react";
import type { CardPrinting } from "@/lib/types/card.ts";
import {
  EMPTY_CRITERIA,
  countActiveFacetFilters,
  parseCardSearchCriteria,
  serializeCardSearchCriteria,
  sortableKeys,
  withToggledValue,
  withoutRange,
  type CardFilterFacet,
  type CardSearchCriteria,
} from "@/lib/cards/search-filters.ts";
import {
  buildSearchFields,
  currentWord,
  parseSearchSyntax,
  removeSearchWord,
} from "@/lib/cards/search-syntax.ts";
import { CardFacetFilters, FilterSection, useFacetLabel } from "@/components/cards/CardFacetFilters.tsx";
import { CardSearchInput } from "@/components/cards/CardSearchInput.tsx";
import { CardPriceTag } from "@/components/cards/CardPriceTag.tsx";
import { bareCollectorNumber } from "@/lib/cards/search-query.ts";
import { setOptions } from "@/lib/cards/set-names.ts";
import { SearchableSelect } from "@/components/ui/searchable-select.tsx";
import type { MarketPrice } from "@/lib/prices/display.ts";

// La recherche renvoie le document de catalogue : il porte aussi les variantes
// d'impression de la carte, absentes d'un simple exemplaire de collection.
type CardWithType = BoosterCard & { type?: string; printings?: CardPrinting[]; marketPrice?: MarketPrice };
type CardsApiResponse = {
  cards: CardWithType[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  setCodes: string[];
  types: string[];
  languages: string[];
  facets?: CardFilterFacet[];
  /** L'index n'accepte pas encore les filtres d'attributs : les résultats les ignorent. */
  filtersUnavailable?: boolean;
};

const PAGE_SIZE = 24;

/**
 * Largeur minimale d'une tuile, du plus dense au plus large. Parcourir un
 * catalogue et détailler une illustration ne demandent pas la même taille : le
 * réglage reste à portée de main au-dessus des résultats.
 */
const TILE_WIDTHS = [120, 152, 190, 240];
const DEFAULT_DENSITY = 2;

/**
 * Sans tri choisi, la galerie suit l'ordre des classeurs : extension puis
 * numéro de collection. Le texte cherché reste prioritaire (Meilisearch ne
 * départage par le tri qu'à pertinence égale). Ce tri par défaut n'est pas
 * écrit dans l'URL : un lien partagé ne garde que le tri choisi.
 */
const DEFAULT_SORT = { key: "collectorNumber", direction: "asc" } as const;
const DEFAULT_SORT_VALUE = `${DEFAULT_SORT.key}:${DEFAULT_SORT.direction}`;

function withDefaultSort(criteria: CardSearchCriteria | URLSearchParams): [string, string][] {
  if (criteria instanceof URLSearchParams) {
    const entries = [...criteria.entries()];
    return criteria.has("sort") ? entries : [...entries, ["sort", DEFAULT_SORT_VALUE]];
  }
  return serializeCardSearchCriteria(criteria.sort ? criteria : { ...criteria, sort: { ...DEFAULT_SORT } });
}

/**
 * `defaultLanguage` est la langue sur laquelle la galerie s'ouvre tant que le
 * visiteur n'en a pas choisi une (`defaultGalleryLanguage`).
 */
export function CardsComponent({ gameSlug, defaultLanguage }: { gameSlug: string; defaultLanguage: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const initialSearchQuery = searchParams.get("searchQuery") ?? "";
  const initialPage = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [selectedSetCode, setSelectedSetCode] = useState("all");
  const [selectedType, setSelectedType] = useState("all");
  // `null` tant que rien n'est choisi : c'est ce qui distingue « toutes les
  // langues », demandé, de la langue par défaut.
  const [chosenLanguage, setChosenLanguage] = useState<string | null>(null);
  // Les facettes arrivent avec la première réponse : elles décrivent les
  // attributs du jeu et bornent ce que les critères peuvent demander.
  const [facets, setFacets] = useState<CardFilterFacet[]>([]);
  // Tant qu'aucune réponse n'est arrivée, une liste vide ne veut rien dire :
  // sans ce drapeau, l'écran affirmerait dès le premier rendu que le jeu n'a
  // aucun attribut à filtrer.
  const [facetsKnown, setFacetsKnown] = useState(false);
  const [criteria, setCriteria] = useState<CardSearchCriteria>(EMPTY_CRITERIA);
  // La barre latérale est toujours là sur bureau ; sur mobile elle se déplie.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filtersUnavailable, setFiltersUnavailable] = useState(false);
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [density, setDensity] = useState(DEFAULT_DENSITY);
  const [linkCopied, setLinkCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const resultsTopRef = useRef<HTMLDivElement | null>(null);
  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    },
    []
  );
  // Critères lus de l'URL avant de connaître les facettes : ils sont transmis
  // tels quels à la première requête, puis relus dès que les facettes arrivent,
  // pour qu'un lien partagé s'ouvre bien sur ses filtres.
  const pendingCriteriaRef = useRef<URLSearchParams | null>(null);
  const [cards, setCards] = useState<CardWithType[]>([]);
  const [setCodes, setSetCodes] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const hasInitializedRef = useRef(false);
  // Dernière saisie effectivement cherchée. Seule la saisie est « débouncée » :
  // tous les autres contrôles lancent eux-mêmes leur recherche, et sans cette
  // mémoire leur changement d'état reprogrammerait 300 ms plus tard un second
  // appel — et un second `router.replace` — pour la requête qui vient de partir.
  const lastSearchedQueryRef = useRef<string | null>(null);
  const pendingRequestKeyRef = useRef<string | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);
  const t = useTranslations("Games");
  const facetLabel = useFacetLabel();

  // Ids des cartes déjà présentes dans une wishlist de l'utilisateur (cœur
  // rouge sur les tuiles). Chargés une fois par session/jeu.
  const [wishlistedIds, setWishlistedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!session) {
      // Déconnexion / session expirée : plus aucun cœur rouge.
      setWishlistedIds(new Set());
      return;
    }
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
        // Best-effort : sans cette info, les cœurs restent neutres.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, gameSlug]);

  /**
   * La langue réellement cherchée. Une extension choisie passe devant la langue
   * par défaut : une extension chinoise s'ouvrirait sinon sur une page vide.
   */
  const effectiveLanguage = useCallback(
    (language: string | null, setCode: string) => language ?? (setCode === "all" ? defaultLanguage : "all"),
    [defaultLanguage]
  );
  const selectedLanguage = effectiveLanguage(chosenLanguage, selectedSetCode);

  const fetchCards = useCallback(
    async (
      query: string,
      setCode: string,
      type: string,
      language: string | null,
      pageNumber: number,
      searchCriteria: CardSearchCriteria | URLSearchParams = EMPTY_CRITERIA
    ) => {
      const trimmedQuery = query.trim();
      lastSearchedQueryRef.current = trimmedQuery;
      const normalizedSetCode = setCode && setCode !== "all" ? setCode : "all";
      const normalizedType = type && type !== "all" ? type : "all";
      const normalizedLanguage = effectiveLanguage(language, normalizedSetCode);
      const criteriaEntries = withDefaultSort(searchCriteria);
      const requestKey = `${trimmedQuery}|${normalizedSetCode}|${normalizedType}|${normalizedLanguage}|${pageNumber}|${new URLSearchParams(criteriaEntries).toString()}`;

      if (pendingRequestKeyRef.current === requestKey) {
        return;
      }

      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;
      pendingRequestKeyRef.current = requestKey;
      setIsLoading(true);
      try {
        const params = new URLSearchParams();

        if (trimmedQuery) {
          params.set("searchQuery", trimmedQuery);
        }

        if (normalizedSetCode !== "all") {
          params.set("setCode", normalizedSetCode);
        }

        if (normalizedType !== "all") {
          params.set("type", normalizedType);
        }

        if (normalizedLanguage !== "all") {
          params.set("lang", normalizedLanguage);
        }

        for (const [key, value] of criteriaEntries) {
          params.set(key, value);
        }

        params.set("page", String(pageNumber));
        params.set("limit", String(PAGE_SIZE));

        const response = await fetch(`/api/games/${gameSlug}/cards?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = (await response.json()) as CardsApiResponse | CardWithType[];
        const nextCards = Array.isArray(data)
          ? data.filter((card): card is CardWithType => Boolean(card))
          : data.cards ?? [];
        const nextSetCodes = Array.isArray(data) ? [] : data.setCodes ?? [];
        const nextTypes = Array.isArray(data) ? [] : data.types ?? [];
        const nextLanguages = Array.isArray(data) ? [] : data.languages ?? [];
        const nextPagination = Array.isArray(data)
          ? {
              page: 1,
              limit: PAGE_SIZE,
              total: nextCards.length,
              totalPages: Math.max(1, Math.ceil(nextCards.length / PAGE_SIZE)),
            }
          : {
              page: data.page ?? pageNumber,
              limit: data.limit ?? PAGE_SIZE,
              total: data.total ?? nextCards.length,
              totalPages: data.totalPages ?? Math.max(1, Math.ceil((data.total ?? nextCards.length) / PAGE_SIZE)),
            };

        if (controller.signal.aborted) {
          return;
        }

        setCards(nextCards);
        setSetCodes(nextSetCodes);
        setTypes(nextTypes);
        setLanguages(nextLanguages);
        setPagination(nextPagination);

        const nextFacets = Array.isArray(data) ? [] : data.facets ?? [];
        setFacets(nextFacets);
        setFacetsKnown(true);
        setFiltersUnavailable(Array.isArray(data) ? false : data.filtersUnavailable === true);

        // Les critères de l'URL n'ont pu être lus qu'une fois les facettes
        // connues : c'est ici qu'un lien partagé retrouve ses filtres.
        if (pendingCriteriaRef.current) {
          const parsed = parseCardSearchCriteria(pendingCriteriaRef.current, nextFacets);
          pendingCriteriaRef.current = null;
          setCriteria(parsed);
          if (countActiveFacetFilters(parsed) > 0) {
            setFiltersOpen(true);
          }
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        console.error("Erreur lors de la recherche:", error);
        setCards([]);
        setSetCodes([]);
        setTypes([]);
        setLanguages([]);
        setPagination({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 });
      } finally {
        if (activeControllerRef.current === controller) {
          activeControllerRef.current = null;
        }
        if (pendingRequestKeyRef.current === requestKey) {
          pendingRequestKeyRef.current = null;
        }
        setIsLoading(false);
      }
    },
    [gameSlug, effectiveLanguage]
  );

  const updateURL = useCallback((query: string, setCode: string, type: string, language: string | null, page: number, searchCriteria: CardSearchCriteria = EMPTY_CRITERIA) => {
    const params = new URLSearchParams();

    if (query.trim()) {
      params.set("searchQuery", query.trim());
    }

    if (setCode && setCode !== "all") {
      params.set("setCode", setCode);
    }

    if (type && type !== "all") {
      params.set("type", type);
    }

    if (language) {
      params.set("lang", language);
    }

    for (const [key, value] of serializeCardSearchCriteria(searchCriteria)) {
      params.set(key, value);
    }

    if (page > 1) {
      params.set("page", String(page));
    }

    const nextSearch = params.toString();
    router.replace(`${pathname}${nextSearch ? `?${nextSearch}` : ""}`, { scroll: false });
  }, [pathname, router]);

  // Initial load from URL parameters
  useEffect(() => {
    if (hasInitializedRef.current) {
      return;
    }

    hasInitializedRef.current = true;
    const urlQuery = searchParams.get("searchQuery") ?? "";
    const urlPage = Number.parseInt(searchParams.get("page") ?? "1", 10) || 1;
    const urlSetCode = searchParams.get("setCode") ?? "all";
    const urlType = searchParams.get("type") ?? "all";
    const urlLanguage = searchParams.get("lang");

    setSearchQuery(urlQuery);
    setCurrentPage(urlPage);
    setSelectedSetCode(urlSetCode);
    setSelectedType(urlType);
    setChosenLanguage(urlLanguage);

    const urlCriteria = new URLSearchParams(searchParams.toString());
    pendingCriteriaRef.current = urlCriteria;

    void fetchCards(urlQuery, urlSetCode, urlType, urlLanguage, urlPage, urlCriteria);
  }, [fetchCards, searchParams]);

  // Debounced search when typing
  useEffect(() => {
    if (!hasInitializedRef.current) {
      return;
    }

    const trimmedQuery = searchQuery.trim();

    // La requête est déjà celle qui a été cherchée : c'est un autre contrôle qui
    // a changé, et il s'est déjà chargé de relancer la recherche.
    if (lastSearchedQueryRef.current === trimmedQuery) {
      return undefined;
    }

    // Un numéro de collection se cherche dès le premier chiffre, comme dans
    // les éditeurs de booster.
    if (trimmedQuery.length === 0 || trimmedQuery.length > 2 || bareCollectorNumber(trimmedQuery)) {
      const timer = window.setTimeout(() => {
        void fetchCards(trimmedQuery, selectedSetCode, selectedType, chosenLanguage, 1, criteria);
        setCurrentPage(1);
        updateURL(trimmedQuery, selectedSetCode, selectedType, chosenLanguage, 1, criteria);
      }, trimmedQuery.length === 0 ? 0 : 300);

      return () => window.clearTimeout(timer);
    }

    // Une ou deux lettres ne cherchent pas. La mémoire est effacée avec la
    // liste, pour que revenir à la requête précédente la relance vraiment.
    lastSearchedQueryRef.current = null;
    setCards([]);
    setSetCodes([]);
    setTypes([]);
    setLanguages([]);
    setPagination({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 });
    return undefined;
  }, [searchQuery, selectedSetCode, selectedType, chosenLanguage, criteria, fetchCards, updateURL]);

  const handleSearch = () => {
    const newPage = 1;
    setCurrentPage(newPage);
    void fetchCards(searchQuery, selectedSetCode, selectedType, chosenLanguage, newPage, criteria);
    updateURL(searchQuery, selectedSetCode, selectedType, chosenLanguage, newPage, criteria);
  };

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > pagination.totalPages || isLoading) {
      return;
    }

    // Les boutons sont sous la grille : sans cela, la page suivante s'afficherait
    // hors de vue. On ne remonte que si le haut de la grille est caché.
    const resultsTop = resultsTopRef.current;
    if (resultsTop && resultsTop.getBoundingClientRect().top < 0) {
      resultsTop.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    setCurrentPage(nextPage);
    void fetchCards(searchQuery, selectedSetCode, selectedType, chosenLanguage, nextPage, criteria);
    updateURL(searchQuery, selectedSetCode, selectedType, chosenLanguage, nextPage, criteria);
  };

  const handleSetCodeChange = (value: string) => {
    const newPage = 1;
    setSelectedSetCode(value);
    setCurrentPage(newPage);
    void fetchCards(searchQuery, value, selectedType, chosenLanguage, newPage, criteria);
    updateURL(searchQuery, value, selectedType, chosenLanguage, newPage, criteria);
  };

  const handleTypeChange = (value: string) => {
    const newPage = 1;
    setSelectedType(value);
    setCurrentPage(newPage);
    void fetchCards(searchQuery, selectedSetCode, value, chosenLanguage, newPage, criteria);
    updateURL(searchQuery, selectedSetCode, value, chosenLanguage, newPage, criteria);
  };

  const handleLanguageChange = (value: string) => {
    const newPage = 1;
    setChosenLanguage(value);
    setCurrentPage(newPage);
    void fetchCards(searchQuery, selectedSetCode, selectedType, value, newPage, criteria);
    updateURL(searchQuery, selectedSetCode, selectedType, value, newPage, criteria);
  };

  const applyCriteria = (next: CardSearchCriteria) => {
    setCriteria(next);
    setCurrentPage(1);
    void fetchCards(searchQuery, selectedSetCode, selectedType, chosenLanguage, 1, next);
    updateURL(searchQuery, selectedSetCode, selectedType, chosenLanguage, 1, next);
  };

  const toggleValue = (key: string, value: string) => applyCriteria(withToggledValue(criteria, key, value));

  const changeSort = (value: string) => {
    if (value === DEFAULT_SORT_VALUE) {
      applyCriteria({ ...criteria, sort: undefined });
      return;
    }
    const [key, direction] = value.split(":");
    applyCriteria({ ...criteria, sort: { key, direction: direction === "desc" ? "desc" : "asc" } });
  };

  const removeRange = (key: string) => applyCriteria(withoutRange(criteria, key));

  /** Remet tout à zéro d'un geste : listes déroulantes, attributs et saisie. */
  const resetAll = () => {
    setSelectedSetCode("all");
    setSelectedType("all");
    setChosenLanguage(null);
    setSearchQuery("");
    setCurrentPage(1);
    // Le tri part avec le reste : « tout réinitialiser » le laisserait sinon en
    // place, alors que rien à l'écran ne dirait plus qu'il est actif.
    setCriteria(EMPTY_CRITERIA);
    void fetchCards("", "all", "all", null, 1, EMPTY_CRITERIA);
    updateURL("", "all", "all", null, 1, EMPTY_CRITERIA);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      // Un clic répété repart de zéro : sans ça, le premier délai éteindrait la
      // confirmation que le second vient d'allumer.
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setLinkCopied(false);
      }, 2000);
    } catch {
      // Presse-papiers refusé par le navigateur : l'URL reste celle de la barre d'adresse.
    }
  };

  const activeFilterCount = countActiveFacetFilters(criteria);

  // Les champs communs ont un nom traduit ; les attributs du jeu gardent le leur.
  const sortFieldLabel = (key: string) =>
    key === "collectorNumber" || key === "name" ? t(`cards.search.filters.sortFields.${key}`) : facetLabel(key);

  const getLanguageLabel = (language: string) => {
    if (language === "all") {
      return t("cards.search.filters.allLanguages");
    }

    const translationKey = `cards.collection.languages.${language.toLowerCase()}`;
    const translated = t(translationKey);
    return translated === translationKey ? language.toUpperCase() : translated;
  };

  // Le vocabulaire de la barre de recherche vient du catalogue du jeu, comme
  // les filtres : `domain:fury`, `energy<=3`, `set:OGN`… Rien n'est codé par jeu.
  const searchFields = buildSearchFields(facets, { setCodes, types, languages });
  const parsedQuery = parseSearchSyntax(searchQuery, searchFields);
  // Le mot en cours de frappe est forcément incomplet : l'annoncer comme
  // invalide reviendrait à signaler une faute à chaque lettre tapée.
  const typing = currentWord(searchQuery);
  const rejectedTokens = parsedQuery.rejected.filter((rejected) => rejected.raw !== typing);
  // Ce qui est filtré, dit d'un coup d'œil et retirable d'un clic — sans avoir
  // à rouvrir la liste déroulante ou la section d'où le filtre vient.
  const activeChips: { key: string; label: string; remove: () => void }[] = [];
  parsedQuery.tokens.forEach((token, index) => {
    activeChips.push({
      // L'index fait partie de la clé : rien n'empêche de taper deux fois le
      // même token, et chaque pastille en retire alors une occurrence.
      key: `token-${index}-${token.raw}`,
      label: token.label,
      remove: () => setSearchQuery(removeSearchWord(searchQuery, token.raw)),
    });
  });
  if (selectedSetCode !== "all") {
    activeChips.push({
      key: "set",
      label: `${t("cards.search.filters.setCode")} · ${selectedSetCode}`,
      remove: () => handleSetCodeChange("all"),
    });
  }
  if (selectedType !== "all") {
    activeChips.push({
      key: "type",
      label: `${t("cards.search.filters.type")} · ${selectedType}`,
      remove: () => handleTypeChange("all"),
    });
  }
  if (selectedLanguage !== "all") {
    activeChips.push({
      key: "lang",
      label: `${t("cards.search.filters.language")} · ${getLanguageLabel(selectedLanguage)}`,
      remove: () => handleLanguageChange("all"),
    });
  }
  for (const [key, range] of Object.entries(criteria.ranges)) {
    const bounds =
      range.min !== undefined && range.max !== undefined
        ? `${range.min}–${range.max}`
        : range.min !== undefined
          ? `≥ ${range.min}`
          : `≤ ${range.max}`;
    activeChips.push({ key: `range-${key}`, label: `${facetLabel(key)} ${bounds}`, remove: () => removeRange(key) });
  }
  for (const [key, values] of Object.entries(criteria.values)) {
    for (const value of values) {
      activeChips.push({
        key: `value-${key}-${value}`,
        label: `${facetLabel(key)} · ${value}`,
        remove: () => toggleValue(key, value),
      });
    }
  }

  // Les attributs numériques font aussi de bonnes colonnes en vue liste — sans
  // rien coder par jeu, puisqu'ils viennent des facettes.
  const listColumns = facets.filter((facet) => facet.type === "number").slice(0, 3);
  const cardAttribute = (card: CardWithType, key: string) => {
    const value = (card as unknown as Record<string, unknown>)[key];
    return typeof value === "number" || typeof value === "string" ? String(value) : "—";
  };

  const cardRef = (card: CardWithType) => `#${card.setCode}-${card.collectorNumber}`;

  const wishlistButton = (card: CardWithType) =>
    session ? (
      <AddToWishlistButton
        iconOnly
        cardId={card.id}
        gameSlug={gameSlug}
        cardName={card.name}
        setCode={card.setCode}
        collectorNumber={String(card.collectorNumber)}
        image={card.image}
        type={card.type}
        cardFoil={card.foil === true}
        printings={card.printings}
        inWishlist={wishlistedIds.has(card.id)}
        onAdded={() => setWishlistedIds((prev) => new Set(prev).add(card.id))}
      />
    ) : null;

  const sidebar = (
    <div className="flex flex-col gap-5 rounded-xl border bg-card p-4 lg:sticky lg:top-[calc(var(--nav-top)+1.5rem)] lg:max-h-[calc(100vh-var(--nav-top)-3rem)] lg:overflow-y-auto">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">{t("cards.search.filters.title")}</span>
        {activeChips.length > 0 || searchQuery.trim() ? (
          <button
            type="button"
            onClick={resetAll}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            {t("cards.search.filters.reset")}
          </button>
        ) : null}
      </div>

      <FilterSection title={t("cards.search.filters.setCode")}>
        <SearchableSelect
          label={t("cards.search.filters.setCode")}
          value={selectedSetCode}
          onValueChange={handleSetCodeChange}
          allLabel={t("cards.search.filters.allSets")}
          options={setOptions(gameSlug, setCodes)}
          mono
        />
      </FilterSection>

      <FilterSection title={t("cards.search.filters.type")}>
        <SearchableSelect
          label={t("cards.search.filters.type")}
          value={selectedType}
          onValueChange={handleTypeChange}
          allLabel={t("cards.search.filters.allTypes")}
          options={types.map((type) => ({ value: type, label: type }))}
        />
      </FilterSection>

      <FilterSection title={t("cards.search.filters.language")}>
        <SearchableSelect
          label={t("cards.search.filters.language")}
          value={selectedLanguage}
          onValueChange={handleLanguageChange}
          allLabel={t("cards.search.filters.allLanguages")}
          options={languages.map((language) => ({
            value: language,
            label: getLanguageLabel(language),
            keywords: language,
          }))}
        />
      </FilterSection>

      <CardFacetFilters
        facets={facets}
        criteria={criteria}
        onChange={applyCriteria}
        unavailable={filtersUnavailable}
        pending={!facetsKnown}
      />
    </div>
  );

  return (
    <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
      {/* Sur bureau la recherche vit dans une colonne à demeure : les filtres
          restent lisibles pendant qu'on parcourt les résultats, au lieu de
          replier un panneau à chaque essai. Sur mobile, elle se déplie. */}
      <aside className={`${filtersOpen ? "block" : "hidden"} lg:block lg:w-72 lg:shrink-0`}>{sidebar}</aside>

      <div ref={resultsTopRef} className="flex min-w-0 flex-1 scroll-mt-4 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-[240px] flex-1 items-center">
            <CardSearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              fields={searchFields}
              placeholder={t("cards.search.placeholder")}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleSearch();
              }}
            />
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => setFiltersOpen((open) => !open)}
            className="h-10 lg:hidden"
          >
            <SlidersHorizontal className="h-4 w-4" />
            {t("cards.search.filters.title")}
            {activeFilterCount > 0 ? (
              <span className="rounded-full bg-primary/10 px-1.5 text-xs text-primary">{activeFilterCount}</span>
            ) : null}
          </Button>

          <Select
            value={criteria.sort ? `${criteria.sort.key}:${criteria.sort.direction}` : DEFAULT_SORT_VALUE}
            onValueChange={changeSort}
          >
            <SelectTrigger className="h-10 w-full sm:w-64" aria-label={t("cards.search.filters.sort")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sortableKeys(facets).flatMap((key) => [
                <SelectItem key={`${key}:asc`} value={`${key}:asc`}>
                  {t("cards.search.filters.sortAsc", { field: sortFieldLabel(key) })}
                </SelectItem>,
                <SelectItem key={`${key}:desc`} value={`${key}:desc`}>
                  {t("cards.search.filters.sortDesc", { field: sortFieldLabel(key) })}
                </SelectItem>,
              ])}
            </SelectContent>
          </Select>

          <div className="flex h-10 items-center gap-1 rounded-md border p-1">
            <button
              type="button"
              onClick={() => setLayout("grid")}
              aria-pressed={layout === "grid"}
              title={t("cards.search.filters.viewGrid")}
              className={`flex h-8 items-center gap-1.5 rounded px-2 text-xs ${
                layout === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              <span className="hidden sm:inline">{t("cards.search.filters.viewGrid")}</span>
            </button>
            <button
              type="button"
              onClick={() => setLayout("list")}
              aria-pressed={layout === "list"}
              title={t("cards.search.filters.viewList")}
              className={`flex h-8 items-center gap-1.5 rounded px-2 text-xs ${
                layout === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
              }`}
            >
              <List className="h-4 w-4" />
              <span className="hidden sm:inline">{t("cards.search.filters.viewList")}</span>
            </button>
          </div>

          {layout === "grid" ? (
            <div className="flex h-10 items-center gap-1 rounded-md border px-2">
              <button
                type="button"
                onClick={() => setDensity((value) => Math.max(0, value - 1))}
                disabled={density === 0}
                aria-label={t("cards.search.filters.densitySmaller")}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-40"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-4 text-center font-mono text-[11px] text-muted-foreground">{density + 1}</span>
              <button
                type="button"
                onClick={() => setDensity((value) => Math.min(TILE_WIDTHS.length - 1, value + 1))}
                disabled={density === TILE_WIDTHS.length - 1}
                aria-label={t("cards.search.filters.densityBigger")}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          <Button onClick={handleSearch} disabled={isLoading} className="h-10">
            {isLoading ? t("cards.search.searching") : t("cards.search.search")}
          </Button>
        </div>

        <div className="flex min-h-6 flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">
            {t("cards.search.resultCount", { count: pagination.total })}
          </span>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.remove}
              className="inline-flex items-center gap-1.5 rounded-full border bg-muted px-2.5 py-1 text-xs hover:bg-muted/70"
            >
              {chip.label}
              <X className="h-3 w-3 text-muted-foreground" />
            </button>
          ))}
          <div className="flex-1" />
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex min-h-6 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <Link2 className="h-3.5 w-3.5" />
            {linkCopied ? t("cards.search.linkCopied") : t("cards.search.copyLink")}
          </button>
        </div>

        {/* Un token dont le champ est connu mais la valeur inutilisable ne
            filtre rien : le taire donnerait une liste large sans explication. */}
        {rejectedTokens.length > 0 ? (
          <ul className="flex flex-col gap-0.5 text-xs text-amber-700 dark:text-amber-400">
            {rejectedTokens.map((rejected, index) => (
              <li key={`${index}-${rejected.raw}`}>
                {t(`cards.search.syntax.rejected.${rejected.reason}`, {
                  token: rejected.raw,
                  field: rejected.field,
                })}
              </li>
            ))}
          </ul>
        ) : null}

        {isLoading && cards.length === 0 ? (
          <p className="mt-8 text-center text-muted-foreground">{t("cards.search.searching")}</p>
        ) : null}

        {layout === "grid" ? (
          <div
            className="grid gap-3"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${TILE_WIDTHS[density]}px, 1fr))` }}
          >
            {cards.map((card) => (
              <div
                key={`${card.cardId}-${card.setCode}-${card.collectorNumber}`}
                className="relative overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md"
              >
                <Link href={`/games/${gameSlug}/cards/${card.id}`} className="block">
                  {/* Une carte toujours foil se reconnaît dans la liste comme sur sa fiche. */}
                  <div className={`relative overflow-hidden ${card.foil ? "foil-shine" : ""}`}>
                    <CardImage
                      src={card.image}
                      alt={card.name}
                      orientation={card.orientation}
                      loading="lazy"
                      className="w-full"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 px-2.5 py-2">
                    <span className="flex min-w-0 items-start justify-between gap-1.5">
                      <span className="min-w-0 text-[13px] font-semibold leading-tight">{card.name}</span>
                      <CardPriceTag price={card.marketPrice} className="text-[11px] leading-tight" />
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">{cardRef(card)}</span>
                    {card.type ? (
                      <span className="truncate text-[11px] text-muted-foreground">{card.type}</span>
                    ) : null}
                  </div>
                </Link>
                {session ? <div className="absolute right-1.5 top-1.5 z-10">{wishlistButton(card)}</div> : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border">
            <div className="hidden items-center gap-3 border-b bg-muted/50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:flex">
              <span className="w-8" />
              <span className="flex-1">{t("cards.search.columns.name")}</span>
              <span className="w-28">{t("cards.search.columns.type")}</span>
              {listColumns.map((facet) => (
                <span key={facet.key} className="w-16 text-right">
                  {facetLabel(facet.key)}
                </span>
              ))}
              <span className="w-8" />
            </div>
            {cards.map((card) => (
              <div
                key={`${card.cardId}-${card.setCode}-${card.collectorNumber}`}
                className="flex items-center gap-3 border-b px-3 py-2 last:border-b-0 hover:bg-muted/40"
              >
                <Link
                  href={`/games/${gameSlug}/cards/${card.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3"
                >
                  <span className={`relative w-8 shrink-0 overflow-hidden rounded ${card.foil ? "foil-shine" : ""}`}>
                    <CardImage
                      src={card.image}
                      alt={card.name}
                      orientation={card.orientation}
                      loading="lazy"
                      className="w-full"
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{card.name}</span>
                      <CardPriceTag price={card.marketPrice} className="text-xs" />
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">{cardRef(card)}</span>
                  </span>
                  <span className="hidden w-28 truncate text-xs text-muted-foreground sm:block">{card.type ?? "—"}</span>
                  {listColumns.map((facet) => (
                    <span key={facet.key} className="hidden w-16 text-right font-mono text-xs sm:block">
                      {cardAttribute(card, facet.key)}
                    </span>
                  ))}
                </Link>
                <span className="w-8 shrink-0">{wishlistButton(card)}</span>
              </div>
            ))}
          </div>
        )}

        {!isLoading && cards.length === 0 ? (
          <p className="mt-8 text-center text-muted-foreground">
            {searchQuery.trim()
              ? t("cards.search.noResults", { query: searchQuery })
              : t("cards.search.emptyState")}
          </p>
        ) : null}

        {pagination.totalPages > 1 ? (
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {t("cards.search.pagination.results", {
                start: pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1,
                end: Math.min(pagination.page * pagination.limit, pagination.total),
                total: pagination.total,
              })}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage === 1 || isLoading}
              >
                {t("cards.search.pagination.previous")}
              </Button>
              <span className="text-sm text-muted-foreground">
                {t("cards.search.pagination.page", {
                  currentPage,
                  totalPages: pagination.totalPages,
                })}
              </span>
              <Button
                variant="outline"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage === pagination.totalPages || isLoading}
              >
                {t("cards.search.pagination.next")}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

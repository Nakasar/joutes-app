"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Library, Loader2, Plus, Search, SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { FacetChip } from "@/components/cards/CardFacetFilters";
import { SegmentedControl } from "@/components/decks/SegmentedControl";
import { Link } from "@/i18n/navigation";
import { RESOURCE_KINDS, RESOURCE_LANGUAGES } from "@/lib/library/model";
import { LENGTH_BUCKETS, LIBRARY_SORTS, PLAYER_BUCKETS } from "@/lib/schemas/library.schema";
import { sameQuery, writePage } from "@/lib/navigation/url-query";
import { useUrlQuerySync } from "@/lib/navigation/use-url-query-sync";
import type { ResourcePage } from "@/lib/db/library-resources";
import { KIND_ICONS } from "./kind-icons";
import { ResourceCard } from "./ResourceCard";
import { EMPTY_RESOURCE_FILTERS, buildResourceParams, type ResourceFilters } from "./library-params";

const FILTER_DEBOUNCE_MS = 400;
const SEARCH_DEBOUNCE_MS = 250;
const PAGE_SIZE = 24;

/**
 * Le rayon « Ressources » de la librairie : mêmes usages que la librairie de
 * decks (filtres à gauche, recherche et tri en tête, état dans l'adresse).
 */
export function LibraryBrowser({
  initialData,
  initialFilters,
  games,
  signedIn,
  lockedGameId,
}: {
  initialData: ResourcePage;
  initialFilters: ResourceFilters;
  games: { id: string; name: string }[];
  signedIn: boolean;
  /**
   * Sur la librairie d'un jeu (/games/<jeu>/library) : le jeu est fixé, son
   * filtre disparaît et l'adresse ne le porte pas — la page le nomme déjà.
   */
  lockedGameId?: string;
}) {
  const t = useTranslations("Library");
  const [filters, setFilters] = useState(initialFilters);
  const [search, setSearch] = useState(initialFilters.q);
  const [data, setData] = useState(initialData);
  const [loading, setLoading] = useState(false);
  const [applied, setApplied] = useState({ filters: initialFilters, page: initialData.page });
  const controllerRef = useRef<AbortController | null>(null);

  const urlParams = buildResourceParams(applied.filters);
  if (lockedGameId) urlParams.delete("gameId");
  writePage(urlParams, applied.page);
  useUrlQuerySync(urlParams);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setFilters((current) => (current.q === search ? current : { ...current, q: search })),
      SEARCH_DEBOUNCE_MS
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  const fetchPage = useCallback(async (current: ResourceFilters, page: number) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setApplied({ filters: current, page });
    setLoading(true);
    try {
      const params = buildResourceParams(current);
      params.set("sort", current.sort);
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
      const response = await fetch(`/api/library/resources?${params.toString()}`, { signal: controller.signal });
      if (!response.ok) throw new Error(String(response.status));
      const result: ResourcePage = await response.json();
      if (!controller.signal.aborted) setData(result);
    } catch (error) {
      if (!controller.signal.aborted) console.error("Recherche dans la librairie en échec", error);
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (sameQuery(filters, applied.filters)) return;
    const timer = window.setTimeout(() => void fetchPage(filters, 1), FILTER_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filters, applied.filters, fetchPage]);

  const update = (patch: Partial<ResourceFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const toggle = <K extends keyof ResourceFilters>(key: K, value: ResourceFilters[K]) =>
    update({ [key]: filters[key] === value ? "" : value } as Partial<ResourceFilters>);

  const sorts = LIBRARY_SORTS.filter((sort) => sort !== "favorites" || signedIn);

  const newHref = lockedGameId ? `/library/new?gameId=${lockedGameId}` : "/library/new";

  const chips = [
    !lockedGameId && filters.gameId && {
      label: games.find((game) => game.id === filters.gameId)?.name ?? t("filters.game"),
      clear: () => update({ gameId: "" }),
    },
    filters.kind && { label: t(`kinds.${filters.kind}`), clear: () => update({ kind: "" }) },
    filters.language && { label: t(`languages.${filters.language}`), clear: () => update({ language: "" }) },
    filters.players && {
      label: `${t("filters.players")} · ${t(`filters.playersBuckets.${filters.players}`)}`,
      clear: () => update({ players: "" }),
    },
    filters.length && { label: t(`filters.lengthBuckets.${filters.length}`), clear: () => update({ length: "" }) },
    filters.format && { label: t(`filters.formats.${filters.format}`), clear: () => update({ format: "" }) },
  ].filter(Boolean) as { label: string; clear: () => void }[];

  return (
    <div className="grid gap-6 lg:grid-cols-[272px_1fr] lg:items-start">
      <aside className="flex flex-col gap-4 rounded-xl border bg-card p-4 lg:sticky lg:top-[calc(var(--nav-top)+1rem)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm font-semibold">
            <SlidersHorizontal className="size-4" />
            {t("filters.title")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              setFilters({ ...EMPTY_RESOURCE_FILTERS, sort: filters.sort, gameId: lockedGameId ?? "" });
            }}
          >
            {t("filters.reset")}
          </Button>
        </div>

        {!lockedGameId && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="library-game">{t("filters.game")}</Label>
          <SearchableSelect
            id="library-game"
            label={t("filters.game")}
            value={filters.gameId || "all"}
            onValueChange={(value) => update({ gameId: value === "all" ? "" : value })}
            allLabel={t("filters.allGames")}
            options={games.map((game) => ({ value: game.id, label: game.name }))}
          />
        </div>
        )}

        <FilterGroup title={t("filters.kind")}>
          {RESOURCE_KINDS.map((kind) => {
            const Icon = KIND_ICONS[kind];
            return (
              <FacetChip key={kind} active={filters.kind === kind} onClick={() => toggle("kind", kind)}>
                {filters.kind === kind ? null : <Icon className="size-3" />}
                {t(`kinds.${kind}`)}
              </FacetChip>
            );
          })}
        </FilterGroup>

        <FilterGroup title={t("filters.players")}>
          {PLAYER_BUCKETS.map((bucket) => (
            <FacetChip key={bucket} active={filters.players === bucket} onClick={() => toggle("players", bucket)}>
              {t(`filters.playersBuckets.${bucket}`)}
            </FacetChip>
          ))}
        </FilterGroup>

        <FilterGroup title={t("filters.length")}>
          {LENGTH_BUCKETS.map((bucket) => (
            <FacetChip key={bucket} active={filters.length === bucket} onClick={() => toggle("length", bucket)}>
              {t(`filters.lengthBuckets.${bucket}`)}
            </FacetChip>
          ))}
        </FilterGroup>

        <FilterGroup title={t("filters.language")}>
          {RESOURCE_LANGUAGES.map((language) => (
            <FacetChip
              key={language}
              active={filters.language === language}
              onClick={() => toggle("language", language)}
            >
              {t(`languages.${language}`)}
            </FacetChip>
          ))}
        </FilterGroup>

        <FilterGroup title={t("filters.format")}>
          {(["online", "files"] as const).map((format) => (
            <FacetChip key={format} active={filters.format === format} onClick={() => toggle("format", format)}>
              {t(`filters.formats.${format}`)}
            </FacetChip>
          ))}
        </FilterGroup>
      </aside>

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("filters.search")}
              className="h-10 pl-9"
              aria-label={t("filters.searchLabel")}
            />
          </div>
          <SegmentedControl
            label={t("sorts.label")}
            value={filters.sort}
            options={sorts.map((sort) => ({ value: sort, label: t(`sorts.${sort}`) }))}
            onChange={(value) => update({ sort: value })}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{t("results", { count: data.total })}</span>
          {loading ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" />
              {t("loading")}
            </span>
          ) : null}
          {chips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.clear}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-muted px-2.5 py-1 text-xs hover:bg-muted/70"
            >
              {chip.label}
              <X className="size-3" />
            </button>
          ))}
        </div>

        {data.resources.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-xl border bg-card p-12 text-center">
            <Library className="size-16 text-muted-foreground" />
            <p className="text-lg text-muted-foreground">{t("empty")}</p>
            <Button asChild>
              <Link href={newHref}>
                <Plus />
                {t("emptyCta")}
              </Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {data.resources.map((resource) => (
              <ResourceCard key={resource.id} resource={resource} />
            ))}
          </div>
        )}

        {data.totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={data.page <= 1 || loading}
              onClick={() => void fetchPage(filters, data.page - 1)}
            >
              {t("previous")}
            </Button>
            <span className="text-sm text-muted-foreground">
              {t("pageOf", { page: data.page, total: data.totalPages })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={data.page >= data.totalPages || loading}
              onClick={() => void fetchPage(filters, data.page + 1)}
            >
              {t("next")}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

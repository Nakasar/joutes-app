"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { readPage, writePage } from "@/lib/navigation/url-query.ts";
import { useUrlQuerySync } from "@/lib/navigation/use-url-query-sync.ts";
import { News } from "@/lib/types/News.ts";
import {
  localizeNews,
  newsOriginalLang,
  newsPath,
  resolveNewsLang,
} from "@/lib/news/localize.ts";
import { useLocale } from "next-intl";
import type { Locale } from "@/i18n/config.ts";
import { Game } from "@/lib/types/Game.ts";
import { Link } from "@/i18n/navigation.ts";
import { DateTime } from "luxon";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  ArrowRight,
  Heart,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Newspaper,
  Pencil,
  Calendar,
  RotateCcw,
  Tag,
  Gamepad2,
} from "lucide-react";
import { toast } from "sonner";
import Image from "next/image";
import { UserBadges } from "@/components/UserBadges.tsx";

type NewsListClientProps = {
  games: Game[];
  tags: string[];
  userId?: string;
  canWrite: boolean;
};

type PaginatedNewsResponse = {
  news: News[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

type Filters = {
  gameId: string;
  tag: string;
  dateFrom: string;
  dateTo: string;
};

const EMPTY_FILTERS: Filters = {
  gameId: "all",
  tag: "all",
  dateFrom: "",
  dateTo: "",
};

/** Les filtres et la page relus de l'adresse : revenir d'un article rouvre la même liste. */
function readNewsQuery(params: URLSearchParams): { filters: Filters; page: number } {
  return {
    filters: {
      gameId: params.get("gameId") || "all",
      tag: params.get("tag") || "all",
      dateFrom: params.get("dateFrom") ?? "",
      dateTo: params.get("dateTo") ?? "",
    },
    page: readPage(params),
  };
}

function writeNewsQuery(filters: Filters, page: number): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.gameId !== "all") params.set("gameId", filters.gameId);
  if (filters.tag !== "all") params.set("tag", filters.tag);
  if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) params.set("dateTo", filters.dateTo);
  writePage(params, page);
  return params;
}

export default function NewsListClient({ games, tags, userId, canWrite }: NewsListClientProps) {
  const searchParams = useSearchParams();
  const [initial] = useState(() => readNewsQuery(new URLSearchParams(searchParams.toString())));
  const [data, setData] = useState<PaginatedNewsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(initial.page);
  const [filters, setFilters] = useState<Filters>(initial.filters);
  useUrlQuerySync(writeNewsQuery(filters, page));
  const [likingIds, setLikingIds] = useState<Set<string>>(new Set());

  const hasActiveFilters =
    filters.gameId !== "all" ||
    filters.tag !== "all" ||
    filters.dateFrom !== "" ||
    filters.dateTo !== "";

  const fetchNews = useCallback(async (currentFilters: Filters, currentPage: number) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("page", String(currentPage));
      params.set("limit", "10");
      if (currentFilters.gameId !== "all") params.set("gameId", currentFilters.gameId);
      if (currentFilters.tag !== "all") params.set("tag", currentFilters.tag);
      if (currentFilters.dateFrom) params.set("dateFrom", currentFilters.dateFrom);
      if (currentFilters.dateTo) params.set("dateTo", currentFilters.dateTo);

      const res = await fetch(`/api/news?${params.toString()}`);
      if (!res.ok) throw new Error("Erreur réseau");
      const result: PaginatedNewsResponse = await res.json();
      setData(result);
    } catch {
      toast.error("Impossible de charger les actualités");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNews(filters, page);
  }, [filters, page, fetchNews]);

  const handleFilterChange = (key: keyof Filters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const handleLike = async (newsId: string) => {
    if (!userId) {
      toast.error("Vous devez être connecté pour aimer une actualité");
      return;
    }
    if (likingIds.has(newsId)) return;

    setLikingIds((prev) => new Set(prev).add(newsId));
    try {
      const res = await fetch(`/api/news/${newsId}/like`, { method: "POST" });
      if (!res.ok) throw new Error();
      const { liked, likesCount }: { liked: boolean; likesCount: number } = await res.json();

      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          news: prev.news.map((n) =>
            n.id === newsId ? { ...n, userHasLiked: liked, likesCount } : n
          ),
        };
      });
    } catch {
      toast.error("Erreur lors du like");
    } finally {
      setLikingIds((prev) => {
        const next = new Set(prev);
        next.delete(newsId);
        return next;
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Filtres */}
      <div className="space-y-3 rounded-2xl border border-border/80 bg-card/80 p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Gamepad2 className="size-3.5" aria-hidden />
              Jeu
            </Label>
            <Select
              value={filters.gameId}
              onValueChange={(v) => handleFilterChange("gameId", v)}
            >
              <SelectTrigger aria-label="Jeu">
                <SelectValue placeholder="Tous les jeux" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les jeux</SelectItem>
                {games.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Tag className="size-3.5" aria-hidden />
              Tag
            </Label>
            <Select
              value={filters.tag}
              onValueChange={(v) => handleFilterChange("tag", v)}
            >
              <SelectTrigger aria-label="Tag">
                <SelectValue placeholder="Tous les tags" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les tags</SelectItem>
                {tags.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Calendar className="size-3.5" aria-hidden />
              Depuis le
            </Label>
            <Input aria-label="Depuis le"
              type="date"
              value={filters.dateFrom}
              onChange={(e) => handleFilterChange("dateFrom", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Calendar className="size-3.5" aria-hidden />
              Jusqu&apos;au
            </Label>
            <Input aria-label="Jusqu&apos;au"
              type="date"
              value={filters.dateTo}
              onChange={(e) => handleFilterChange("dateTo", e.target.value)}
            />
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <span className="text-xs text-muted-foreground">
              {data ? `${data.total} ${data.total > 1 ? "résultats" : "résultat"}` : ""}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters} className="h-7 px-2.5 text-xs">
              <RotateCcw className="mr-1.5 size-3.5" aria-hidden />
              Réinitialiser les filtres
            </Button>
          </div>
        )}
      </div>

      {/* Liste */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-8 animate-spin text-muted-foreground" />
        </div>
      ) : !data || data.news.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center text-muted-foreground">
          Aucune actualité pour le moment.
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {data.news.map((item, idx) => (
            <NewsCard
              key={item.id}
              news={item}
              featured={idx === 0 && page === 1 && !hasActiveFilters && data.news.length > 1}
              canWrite={canWrite}
              isLiking={likingIds.has(item.id)}
              onLike={() => handleLike(item.id)}
            />
          ))}
        </div>
      )}

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-4">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || isLoading}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {data.page} sur {data.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            disabled={page >= data.totalPages || isLoading}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

type NewsCardProps = {
  news: News;
  featured?: boolean;
  canWrite: boolean;
  isLiking: boolean;
  onLike: () => void;
};

function NewsCard({ news, featured = false, canWrite, isLiking, onLike }: NewsCardProps) {
  // La liste parle la langue du lecteur : titre, résumé, et le lien qui mène
  // droit à la bonne version plutôt qu'à la VO qu'il faudrait ensuite quitter.
  const locale = useLocale() as Locale;
  const localized = localizeNews(news, resolveNewsLang(news, locale));
  const href = newsPath(news.id, localized.lang, newsOriginalLang(news));

  const date = DateTime.fromJSDate(new Date(news.createdAt))
    .setLocale(localized.lang)
    .toLocaleString(DateTime.DATE_FULL);
  const authorName =
    news.author?.displayName && news.author?.discriminator
      ? `${news.author.displayName}#${news.author.discriminator}`
      : "Auteur inconnu";

  return (
    <article
      className={`group flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-lg ${
        featured ? "md:col-span-2 md:flex-row" : ""
      }`}
    >
      <Link
        href={href}
        className={`relative block overflow-hidden border-border/50 bg-muted/30 ${
          featured
            ? "aspect-[16/9] border-b md:aspect-auto md:w-1/2 md:shrink-0 md:border-r md:border-b-0"
            : "aspect-[16/9] w-full border-b"
        }`}
      >
        {news.banner ? (
          <>
            <Image
              src={news.banner}
              alt={`Bannière : ${localized.title.text}`}
              fill
              className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              unoptimized
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent"
            />
          </>
        ) : (
          <div
            aria-hidden
            className="flex size-full min-h-[180px] items-center justify-center bg-gradient-to-br from-primary/12 via-muted/40 to-card"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--foreground) 10%, transparent) 1px, transparent 0)",
              backgroundSize: "18px 18px",
            }}
          >
            <div className="flex size-12 items-center justify-center rounded-2xl border border-primary/25 bg-card/85 text-primary shadow-sm backdrop-blur-sm">
              <Newspaper className="size-6" />
            </div>
          </div>
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>{date}</span>
            <span aria-hidden>·</span>
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {authorName}
              <UserBadges badges={news.author?.badges} />
            </span>
            {/* Une actualité reprise d'ailleurs le dit dès la liste. */}
            {news.source && (
              <>
                <span aria-hidden>·</span>
                <span>d&apos;après {news.source.name}</span>
              </>
            )}
          </div>
          {canWrite && (
            <Button asChild variant="ghost" size="icon" className="size-8 shrink-0">
              <Link href={`/news/${news.id}/edit`}>
                <Pencil className="size-3.5" aria-hidden />
              </Link>
            </Button>
          )}
        </div>

        <Link href={href} className="mt-2 block">
          <h2
            className={`font-bold leading-snug text-foreground transition-colors group-hover:text-primary ${
              featured ? "text-xl sm:text-2xl" : "line-clamp-2 text-lg"
            }`}
            lang={localized.title.lang}
          >
            {localized.title.text}
          </h2>
        </Link>

        <p
          className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground"
          lang={localized.summary.lang}
        >
          {localized.summary.text}
        </p>

        {(news.games?.length || news.tags.length > 0) && (
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {news.games?.map((g) => (
              <Badge key={g.id} variant="secondary" className="text-xs">
                {g.name}
              </Badge>
            ))}
            {news.tags.map((t) => (
              <Badge key={t} variant="outline" className="text-xs font-normal">
                {t}
              </Badge>
            ))}
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
          <Link
            href={href}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary transition-colors hover:underline"
          >
            <span>Lire la suite</span>
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>

          <button
            type="button"
            onClick={onLike}
            disabled={isLiking}
            className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/60 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-red-500/40 hover:text-red-500 disabled:opacity-50"
          >
            <Heart
              className={`size-3.5 ${news.userHasLiked ? "fill-red-500 text-red-500" : ""}`}
              aria-hidden
            />
            <span>{news.likesCount}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

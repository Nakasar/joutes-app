import { Suspense } from "react";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { BookMarked, Library, Plus, Search } from "lucide-react";

import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CollectionCard } from "@/components/library/CollectionCard";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import { LibraryTabs } from "@/components/library/LibraryTabs";
import { parseResourceFilters } from "@/components/library/library-params";
import { Link } from "@/i18n/navigation";
import { auth } from "@/lib/auth";
import { getAllGames } from "@/lib/db/games";
import { listPublicCollections } from "@/lib/db/library-collections";
import { searchResources } from "@/lib/db/library-resources";
import { readPage, toURLSearchParams, type RawSearchParams } from "@/lib/navigation/url-query";

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const { vue } = await searchParams;
  const t = await getTranslations("PageMetadata.library");
  return {
    alternates: await pageAlternates(vue === "collections" ? "/library?vue=collections" : "/library"),
    title: t("title"),
    description: t("description"),
  };
}

type SearchParams = Promise<RawSearchParams>;

const COLLECTIONS_PER_PAGE = 24;

async function LibraryContent({ searchParams }: { searchParams: SearchParams }) {
  const [session, raw, t] = await Promise.all([
    auth.api.getSession({ headers: await headers() }),
    searchParams,
    getTranslations("Library"),
  ]);
  const params = toURLSearchParams(raw);
  const view = params.get("vue") === "collections" ? "collections" : "resources";
  const userId = session?.user?.id;

  const header = (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="flex items-center gap-2 text-4xl font-bold tracking-tight">
            <Library className="size-8 text-primary" />
            {t("title")}
          </h1>
          <p className="text-xl text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Button asChild>
          <Link href="/library/new">
            <Plus />
            {t("publish")}
          </Link>
        </Button>
      </div>
      <LibraryTabs active={view} />
    </header>
  );

  if (view === "collections") {
    const q = (params.get("q") ?? "").slice(0, 120);
    const page = readPage(params);
    const { collections, total } = await listPublicCollections({ q, page, limit: COLLECTIONS_PER_PAGE });
    const totalPages = Math.ceil(total / COLLECTIONS_PER_PAGE);
    const pageHref = (target: number) =>
      `/library?vue=collections${q ? `&q=${encodeURIComponent(q)}` : ""}${target > 1 ? `&page=${target}` : ""}`;

    return (
      <div className="container mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8">
        {header}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">{t("collections.title")}</h2>
            <p className="text-sm text-muted-foreground">{t("collections.subtitle")}</p>
          </div>
          <form action="/library" className="relative min-w-56 flex-1 sm:max-w-sm">
            <input type="hidden" name="vue" value="collections" />
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={t("collections.search")} name="q" defaultValue={q} placeholder={t("collections.search")} className="h-10 pl-9" />
          </form>
        </div>
        {collections.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-xl border bg-card p-12 text-center">
            <BookMarked className="size-16 text-muted-foreground" />
            <p className="text-lg text-muted-foreground">{t("collections.empty")}</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {collections.map((collection) => (
              <CollectionCard key={collection.id} collection={collection} />
            ))}
          </div>
        )}
        {totalPages > 1 ? (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={pageHref(page - 1)}>{t("previous")}</Link>
              </Button>
            ) : null}
            <span className="text-sm text-muted-foreground">{t("pageOf", { page, total: totalPages })}</span>
            {page < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={pageHref(page + 1)}>{t("next")}</Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  const filters = parseResourceFilters(params);
  const sort = filters.sort === "favorites" && !userId ? "popular" : filters.sort;
  const [games, initialData] = await Promise.all([
    getAllGames(),
    searchResources(
      {
        q: filters.q || undefined,
        gameId: filters.gameId || undefined,
        kind: filters.kind || undefined,
        language: filters.language || undefined,
        players: filters.players || undefined,
        length: filters.length || undefined,
        format: filters.format || undefined,
        sort,
        page: readPage(params),
        limit: 24,
      },
      userId
    ),
  ]);

  return (
    <div className="container mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8">
      {header}
      <LibraryBrowser
        initialData={initialData}
        initialFilters={{ ...filters, sort }}
        games={games
          .map((game) => ({ id: game.id, name: game.name }))
          .sort((a, b) => a.name.localeCompare(b.name, "fr"))}
        signedIn={Boolean(userId)}
      />
    </div>
  );
}

/** La librairie est publique : elle se rend aussi pour un visiteur non connecté. */
export default function LibraryPage(props: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto max-w-7xl px-4 py-8">
          <CollectionSkeleton tiles={6} label="Chargement de la librairie" />
        </div>
      }
    >
      <LibraryContent {...props} />
    </Suspense>
  );
}

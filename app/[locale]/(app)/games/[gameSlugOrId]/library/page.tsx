import { Suspense } from "react";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { Plus } from "lucide-react";
import { auth } from "@/lib/auth";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { searchResources } from "@/lib/db/library-resources";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import { parseResourceFilters } from "@/components/library/library-params";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar";
import { GameToolsNavBarSkeleton } from "@/components/games/GameToolSkeletons";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import { readPage, toURLSearchParams, type RawSearchParams } from "@/lib/navigation/url-query";

type Params = Promise<{ gameSlugOrId: string }>;
type SearchParams = Promise<RawSearchParams>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([readGameBySlugOrId(gameSlugOrId), getTranslations("Games.detail.library")]);
  return { alternates: await pageAlternates(`/games/${game?.slug ?? gameSlugOrId}/library`), title: t("title", { game: game?.name ?? "" }) };
}

/**
 * La librairie d'un jeu : la librairie de ressources, le jeu fixé, sous son fil
 * d'Ariane. Publique comme la librairie ; ouverte par le fanion `library`.
 */
export default function GameLibraryPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="container mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <Suspense fallback={<GameToolsNavBarSkeleton />}>
        <NavBar params={params} />
      </Suspense>
      <Suspense fallback={<CollectionSkeleton tiles={6} label="Chargement de la librairie" />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NavBar({ params }: { params: Params }) {
  const { gameSlugOrId } = await params;
  return <GameToolsNavBar gameSlug={gameSlugOrId} currentTab="library" />;
}

async function Content({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ gameSlugOrId }, raw] = await Promise.all([params, searchParams]);
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game || !game.features?.library) notFound();

  await connection();
  const [session, t, tl] = await Promise.all([
    auth.api.getSession({ headers: await headers() }),
    getTranslations("Games.detail.library"),
    getTranslations("Library"),
  ]);
  const userId = session?.user?.id;
  const query = toURLSearchParams(raw);
  const filters = { ...parseResourceFilters(query), gameId: game.id };
  const sort = filters.sort === "favorites" && !userId ? "popular" : filters.sort;
  const initialData = await searchResources(
    {
      q: filters.q || undefined,
      gameId: game.id,
      kind: filters.kind || undefined,
      language: filters.language || undefined,
      players: filters.players || undefined,
      length: filters.length || undefined,
      format: filters.format || undefined,
      sort,
      page: readPage(query),
      limit: 24,
    },
    userId
  );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">{t("title", { game: game.name })}</h1>
          <p className="text-muted-foreground">{tl("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/library" className="text-sm text-primary hover:underline">
            {t("everything")}
          </Link>
          <Button asChild>
            <Link href={`/library/new?gameId=${game.id}`}>
              <Plus /> {t("publish")}
            </Link>
          </Button>
        </div>
      </header>
      <LibraryBrowser
        initialData={initialData}
        initialFilters={{ ...filters, sort }}
        games={[{ id: game.id, name: game.name }]}
        signedIn={Boolean(userId)}
        lockedGameId={game.id}
      />
    </div>
  );
}

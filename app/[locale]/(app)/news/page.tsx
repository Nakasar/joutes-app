import { auth } from "@/lib/auth.ts";
import { getTranslations } from "next-intl/server";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { headers } from "next/headers";
import { readAllGames } from "@/lib/db/games-cached.ts";
import { getAllTags } from "@/lib/db/news.ts";
import { hasPermission } from "@/lib/db/permissions.ts";
import { Metadata } from "next";
import { Suspense } from "react";
import { Newspaper, PenSquare } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { Button } from "@/components/ui/button.tsx";
import NewsListClient from "./NewsListClient.tsx";
import { ContentListSkeleton } from "@/components/ContentListSkeleton.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("PageMetadata.news");
  return {
    alternates: await pageAlternates("/news"),
    title: t("title"),
    description: t("description"),
    keywords: ["actualités", "news", "annonces", "extensions", "communauté", "jeux de cartes à collectionner"],
  };
}

/**
 * Le titre et l'accroche ne dépendent de rien : ils restent dans la coquille.
 *
 * Cette route n'a **pas de segment dynamique**, donc pas de coquille de repli
 * partagée : ce qui est en dehors des frontières est réellement prérendu, langue
 * comprise. C'est ce qui distingue cette page des outils de jeu, où la coquille
 * se limite au cadre de l'application.
 */
export default function NewsPage() {
  return (
    <div className="container mx-auto max-w-7xl px-4 py-8">
      <div className="space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="mt-0.5 flex size-12 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/12 text-primary shadow-sm">
              <Newspaper className="size-6" aria-hidden />
            </div>
            <div className="space-y-1">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
                Éditorial Joutes
              </p>
              <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                Actualités
              </h1>
              <p className="text-sm text-muted-foreground sm:text-base">
                Restez informé des dernières nouvelles de la communauté
              </p>
            </div>
          </div>
          {/* Pas de silhouette : ce bouton ne s'affiche qu'à la rédaction, et
              lui réserver sa place la ferait sauter pour tous les autres. */}
          <Suspense fallback={null}>
            <WriteNewsButton />
          </Suspense>
        </header>

        <Suspense fallback={<ContentListSkeleton />}>
          <NewsList />
        </Suspense>
      </div>
    </div>
  );
}

async function WriteNewsButton() {
  const canWrite = await hasPermission("news:update").catch(() => false);
  if (!canWrite) return null;

  return (
    <Button asChild>
      <Link href="/news/create">
        <PenSquare className="h-4 w-4 mr-2" />
        Rédiger une actualité
      </Link>
    </Button>
  );
}

async function NewsList() {
  const [session, games, tags, canWrite] = await Promise.all([
    auth.api.getSession({ headers: await headers() }),
    readAllGames(),
    getAllTags(),
    hasPermission("news:update").catch(() => false),
  ]);

  return (
    <NewsListClient
      games={games}
      tags={tags}
      userId={session?.user?.id}
      canWrite={canWrite}
    />
  );
}

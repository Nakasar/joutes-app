import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { pagedPath, pageAlternates } from "@/lib/seo/page-alternates.ts";
import { getQuizzes } from "@/lib/db/quizzes.ts";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Link } from "@/i18n/navigation.ts";
import { ChevronLeft, ChevronRight, PenSquare } from "lucide-react";
import { auth } from "@/lib/auth.ts";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar.tsx";
import { GameToolHeaderSkeleton } from "@/components/games/GameToolSkeletons.tsx";
import QuizCard from "./QuizCard.tsx";
import { QuizzListSkeleton } from "./QuizzSkeletons.tsx";
import DailyQuizBanner from "@/components/daily-quiz/DailyQuizBanner";

const PAGE_SIZE = 9;

type GameParams = Promise<{ gameSlugOrId: string }>;

/**
 * Le jeu, à condition qu'il ouvre ses quizz.
 *
 * Le fanion se pose depuis l'administration, et un jeu qui ne l'a pas n'a pas
 * de page de quizz : la refermer ici plutôt que de la rendre vide évite qu'une
 * adresse partagée survive à la fonctionnalité qu'on vient d'éteindre.
 */
async function requireGameWithQuizz(gameSlugOrId: string) {
  const game = await readGameBySlugOrId(gameSlugOrId);

  if (!game?.features?.quizz) {
    notFound();
  }

  return game;
}

interface GameQuizzPageProps {
  params: GameParams;
  searchParams: Promise<{ page?: string }>;
}

export async function generateMetadata({ params, searchParams }: GameQuizzPageProps): Promise<Metadata> {
  const [{ gameSlugOrId }, { page }] = await Promise.all([params, searchParams]);
  const game = await readGameBySlugOrId(gameSlugOrId);
  const [t, tQuizz] = await Promise.all([
    getTranslations("Games.quizz"),
    getTranslations("Quizz.metadata"),
  ]);

  if (!game?.features?.quizz) {
    return { title: t("metadata.notFoundTitle") };
  }

  const title = t("metadata.title", { gameName: game.name });
  const description = t("metadata.description", { gameName: game.name });

  return {
    alternates: await pageAlternates(pagedPath(`/games/${game.slug ?? gameSlugOrId}/quizz`, page)),
    title,
    description,
    // Ce qu'on cherche avant de trouver un quizz : le jeu, et ce sur quoi on
    // veut se tester. La liste est traduite avec le reste.
    keywords: [game.name, ...tQuizz("keywords").split(",").map((keyword) => keyword.trim())],
  };
}

/**
 * Deux frontières plutôt qu'une : l'en-tête ne dépend que du jeu, la liste
 * dépend en plus de la page demandée. Les séparer garde le titre en place
 * quand on tourne les pages, au lieu de le faire clignoter avec la liste.
 *
 * La page ne fait plus qu'assembler : les promesses `params` et `searchParams`
 * descendent telles quelles, et ne sont attendues que sous frontière. Les
 * attendre ici rendrait toute la route dynamique.
 */
export default function GameQuizzPage({ params, searchParams }: GameQuizzPageProps) {
  return (
    <div className="container mx-auto px-4 py-8 max-w-7xl space-y-6">
      <Suspense fallback={<GameToolHeaderSkeleton />}>
        <QuizzHeader params={params} />
      </Suspense>

      <Suspense fallback={<QuizzListSkeleton />}>
        <QuizzList params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function QuizzHeader({ params }: { params: GameParams }) {
  const { gameSlugOrId } = await params;
  const game = await requireGameWithQuizz(gameSlugOrId);

  const t = await getTranslations("Games.quizz");

  return (
    <>
      <GameToolsNavBar gameSlug={game.slug ?? game.id} currentTab="quizz" />
      <div className="flex flex-row flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          {game.icon && (
            // eslint-disable-next-line @next/next/no-img-element -- icône du jeu, servie telle quelle
            <img
              src={game.icon}
              alt=""
              className="size-11 shrink-0 rounded-xl border border-border/80 object-cover shadow-sm"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight">{t("title", { gameName: game.name })}</h1>
          </div>
        </div>
        <div className="flex flex-row flex-wrap items-center gap-3">
          {/* Pas de silhouette : ce bouton ne s'affiche qu'aux comptes connectés,
              et lui réserver sa place la ferait sauter aux autres. Sa frontière
              est ici plutôt qu'autour de l'en-tête : la session est lue à la
              requête, le titre n'a pas à l'attendre. */}
          <Suspense fallback={null}>
            <CreateQuizButton gameId={game.id} />
          </Suspense>
        </div>
      </div>
      {/* Le quiz du jour lit la session et tire la question du jour : à part, pour ne pas retenir le titre. */}
      <Suspense fallback={null}>
        <DailyQuizBanner gameId={game.id} gameSlug={game.slug ?? game.id} />
      </Suspense>
    </>
  );
}

/**
 * Le raccourci vers l'éditeur, le jeu déjà rempli.
 *
 * Écrire un quizz est ouvert à tout compte connecté ; sans compte, le bouton
 * disparaît plutôt que de mener à un formulaire dont l'envoi serait refusé.
 */
async function CreateQuizButton({ gameId }: { gameId: string }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;

  const t = await getTranslations("Games.quizz");

  return (
    <Button asChild>
      <Link href={`/quizz/create?gameId=${gameId}`}>
        <PenSquare className="mr-2 size-4" aria-hidden />
        {t("create")}
      </Link>
    </Button>
  );
}

async function QuizzList({ params, searchParams }: GameQuizzPageProps) {
  const { gameSlugOrId } = await params;
  const game = await requireGameWithQuizz(gameSlugOrId);

  const { page: pageParam } = await searchParams;
  const currentPage = Math.max(1, parseInt(pageParam ?? "1", 10) || 1);

  const [t, { quizzes, totalPages }] = await Promise.all([
    getTranslations("Games.quizz"),
    getQuizzes({ gameId: game.id, page: currentPage, limit: PAGE_SIZE }),
  ]);

  return (
    <div className="space-y-6">
      {quizzes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-16 text-center text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {quizzes.map((quiz) => (
            <QuizCard key={quiz.id} quiz={quiz} />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-4">
          {currentPage <= 1 ? (
            <Button variant="outline" size="sm" disabled>
              <ChevronLeft className="h-4 w-4" />
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link href={`/games/${game.slug ?? gameSlugOrId}/quizz?page=${currentPage - 1}`}>
                <ChevronLeft className="h-4 w-4" />
              </Link>
            </Button>
          )}
          <span className="text-sm text-muted-foreground">
            {t("pageLabel", { currentPage, totalPages })}
          </span>
          {currentPage >= totalPages ? (
            <Button variant="outline" size="sm" disabled>
              <ChevronRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button asChild variant="outline" size="sm">
              <Link href={`/games/${game.slug ?? gameSlugOrId}/quizz?page=${currentPage + 1}`}>
                <ChevronRight className="h-4 w-4" />
              </Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

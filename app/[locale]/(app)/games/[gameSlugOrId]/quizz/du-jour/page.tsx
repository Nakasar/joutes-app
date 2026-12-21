import type { Metadata } from "next";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { History } from "lucide-react";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar.tsx";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import DailyQuizToday from "@/components/daily-quiz/DailyQuizToday";
import { getToday } from "@/lib/daily-quiz/service";
import { sessionUserId } from "@/lib/daily-quiz/http";
import { questionMentions } from "@/lib/daily-quiz/mentions";
import type { DailyQuestionView } from "@/lib/daily-quiz/view";
import type { Locale } from "@/i18n/config";

type Props = { params: Promise<{ gameSlugOrId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("DailyQuiz");
  if (!game?.features?.quizz) return { title: t("title", { gameName: "" }) };
  return { alternates: await pageAlternates(`/games/${game.slug ?? gameSlugOrId}/quizz/du-jour`), title: t("title", { gameName: game.name }), description: t("shareDescription", { gameName: game.name }) };
}

/** Le quiz du jour d'un jeu : une situation de règles, la même pour tous, chaque jour à minuit (Paris). */
export default async function DailyQuizPage({ params }: Props) {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game?.features?.quizz) notFound();
  const locale = (await getLocale()) as Locale;
  const userId = await sessionUserId();
  const [t, today] = await Promise.all([getTranslations("DailyQuiz"), getToday(game.id, userId, locale)]);
  const views = [today.question, today.expert && !today.expert.locked ? today.expert.question : null].filter((view): view is DailyQuestionView => !!view);
  const mentions = await questionMentions(game.id, views);
  const gameSlug = game.slug ?? game.id;

  return (
    <div className="container mx-auto max-w-4xl space-y-6 px-4 py-8">
      <GameToolsNavBar gameSlug={gameSlug} currentTab="quizz" />

      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          {game.icon && (
            // eslint-disable-next-line @next/next/no-img-element -- icône du jeu, servie telle quelle
            <img
              src={game.icon}
              alt=""
              className="mt-0.5 size-12 shrink-0 rounded-xl border border-border/80 object-cover shadow-sm"
            />
          )}
          <div className="min-w-0 space-y-1">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              {t("bannerKicker")}
            </p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("title", { gameName: game.name })}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{t("intro")}</p>
          </div>
        </div>

        <Button asChild variant="outline" size="sm" className="w-fit shrink-0">
          <Link href={`/games/${gameSlug}/quizz/du-jour/archives`}>
            <History className="mr-1.5 size-4" aria-hidden />
            {t("archives")}
          </Link>
        </Button>
      </header>

      <DailyQuizToday
        gameId={game.id}
        gameSlug={gameSlug}
        question={today.question}
        expert={today.expert}
        streak={today.streak}
        subscription={today.subscription ? { channels: today.subscription.channels, hour: today.subscription.hour } : null}
        cards={today.cards}
        cardIdByName={mentions.cardIdByName}
        cardsById={mentions.cardsById}
        signedIn={!!userId}
        ruleLang={locale === "fr" ? "fr" : "en"}
      />
    </div>
  );
}

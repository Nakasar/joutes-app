import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar.tsx";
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
  return { title: t("title", { gameName: game.name }), description: t("shareDescription", { gameName: game.name }) };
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
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">{t("title", { gameName: game.name })}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
      </div>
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

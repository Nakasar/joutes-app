import type { Metadata } from "next";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ChevronLeft } from "lucide-react";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar.tsx";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import DailyQuestionPlayer from "@/components/daily-quiz/DailyQuestionPlayer";
import { DailyQuizError, getQuestionView } from "@/lib/daily-quiz/service";
import { sessionUserId } from "@/lib/daily-quiz/http";
import { questionMentions } from "@/lib/daily-quiz/mentions";
import type { Locale } from "@/i18n/config";

type Props = { params: Promise<{ gameSlugOrId: string; questionId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { gameSlugOrId, questionId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("DailyQuiz");
  if (!game?.features?.quizz) return { title: t("title", { gameName: "" }) };
  return { alternates: await pageAlternates(`/games/${game.slug ?? gameSlugOrId}/quizz/du-jour/${questionId}`), title: t("pastQuestionTitle", { gameName: game.name }), description: t("pastQuestionDescription", { gameName: game.name }) };
}

/** Une question passée : on la rejoue pour réviser (sans compter pour la série), ou on revoit sa réponse. */
export default async function DailyQuestionPage({ params }: Props) {
  const { gameSlugOrId, questionId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game?.features?.quizz) notFound();
  const locale = (await getLocale()) as Locale;
  const userId = await sessionUserId();
  const t = await getTranslations("DailyQuiz");
  const gameSlug = game.slug ?? game.id;

  let data: Awaited<ReturnType<typeof getQuestionView>>;
  try {
    data = await getQuestionView(questionId, userId, locale);
  } catch (error) {
    if (error instanceof DailyQuizError && error.code === "expert-only") {
      return (
        <div className="container mx-auto max-w-4xl space-y-6 px-4 py-8">
          <GameToolsNavBar gameSlug={gameSlug} currentTab="quizz" />
          <div className="rounded-2xl border border-violet-400/50 bg-violet-500/5 p-6">
            <h1 className="mb-1 text-xl font-semibold">{t("expertLockedTitle")}</h1>
            <p className="mb-4 text-muted-foreground">{t("expertLockedText")}</p>
            <Button asChild>
              <Link href="/account?tab=subscription">{t("expertLockedCta")}</Link>
            </Button>
          </div>
        </div>
      );
    }
    notFound();
  }
  if (data.question.gameId !== game.id) notFound();
  const mentions = await questionMentions(game.id, [data.question]);

  return (
    <div className="container mx-auto max-w-4xl space-y-6 px-4 py-8">
      <GameToolsNavBar gameSlug={gameSlug} currentTab="quizz" />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/games/${gameSlug}/quizz/du-jour/archives`}>
            <ChevronLeft />
            {t("archives")}
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/games/${gameSlug}/quizz/du-jour`}>{t("todayLink")}</Link>
        </Button>
      </div>
      <DailyQuestionPlayer
        initial={data.question}
        cards={data.cards}
        cardIdByName={mentions.cardIdByName}
        cardsById={mentions.cardsById}
        gameSlug={gameSlug}
        signedIn={!!userId}
        ruleLang={locale === "fr" ? "fr" : "en"}
        bonus={data.question.expertOnly}
      />
    </div>
  );
}

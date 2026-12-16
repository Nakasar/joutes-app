import { getLocale, getTranslations } from "next-intl/server";
import { CalendarCheck, Flame } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getToday } from "@/lib/daily-quiz/service";
import { sessionUserId } from "@/lib/daily-quiz/http";
import type { Locale } from "@/i18n/config";

/** L'encart du quiz du jour en tête de la page des quizz d'un jeu. */
export default async function DailyQuizBanner({ gameId, gameSlug }: { gameId: string; gameSlug: string }) {
  const [t, locale, userId] = await Promise.all([getTranslations("DailyQuiz"), getLocale(), sessionUserId()]);
  const today = await getToday(gameId, userId, locale as Locale);
  const question = today.question;
  const answered = !!question?.mine;

  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card p-5 sm:flex-row sm:items-center">
      <CalendarCheck className="size-8 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold tracking-wide text-primary uppercase">{t("bannerKicker")}</div>
        <div className="text-lg font-semibold">{question ? question.title : t("noQuestion")}</div>
        <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
          {today.streak && today.streak.current > 0 && (
            <span className="inline-flex items-center gap-1 text-orange-700 dark:text-orange-400">
              <Flame className="size-4" />
              {t("streak", { count: today.streak.current })}
            </span>
          )}
          {answered ? <span>{question?.mine?.found ? t("found") : t("missed")}</span> : question ? <span>{t("bannerHint")}</span> : null}
        </div>
      </div>
      <Button asChild>
        <Link href={`/games/${gameSlug}/quizz/du-jour`}>{answered ? t("seeAnswer") : t("answer")}</Link>
      </Button>
    </section>
  );
}

import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, CalendarCheck, CheckCircle2, Flame, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  const found = question?.mine?.found;

  return (
    <section className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/12 via-card to-card p-5 shadow-sm sm:p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-primary/10 blur-3xl"
      />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/15 text-primary shadow-sm">
          <CalendarCheck className="size-6" aria-hidden />
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              {t("bannerKicker")}
            </span>
            {today.streak && today.streak.current > 0 && (
              <Badge
                variant="secondary"
                className="gap-1 border border-orange-500/25 bg-orange-500/12 px-2 py-0.5 text-xs font-semibold text-orange-700 dark:text-orange-400"
              >
                <Flame className="size-3.5" aria-hidden />
                {t("streak", { count: today.streak.current })}
              </Badge>
            )}
            {answered && (
              <Badge
                variant="secondary"
                className={
                  found
                    ? "gap-1 border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400"
                    : "gap-1 border border-destructive/25 bg-destructive/12 px-2 py-0.5 text-xs font-medium text-destructive"
                }
              >
                {found ? <CheckCircle2 className="size-3.5" aria-hidden /> : <XCircle className="size-3.5" aria-hidden />}
                {found ? t("found") : t("missed")}
              </Badge>
            )}
          </div>

          <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
            {question ? question.title : t("noQuestion")}
          </h2>

          {!answered && question && (
            <p className="text-sm text-muted-foreground">{t("bannerHint")}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <Button asChild size="default" className="group">
            <Link href={`/games/${gameSlug}/quizz/du-jour`}>
              {answered ? t("seeAnswer") : t("answer")}
              <ArrowRight className="ml-1.5 size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

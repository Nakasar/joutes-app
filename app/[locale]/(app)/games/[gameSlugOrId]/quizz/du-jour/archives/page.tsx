import type { Metadata } from "next";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { getLocale, getTranslations } from "next-intl/server";
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Sparkles, XCircle } from "lucide-react";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import CursorPager from "@/components/daily-quiz/CursorPager";
import { listArchive } from "@/lib/db/daily-quiz";
import { getAnswersFor, isExpert } from "@/lib/daily-quiz/service";
import { sessionUserId } from "@/lib/daily-quiz/http";
import { decodeCursor, readOffset } from "@/lib/daily-quiz/cursor";
import { dayOf } from "@/lib/daily-quiz/days";
import { localizeQuestion, successRate } from "@/lib/daily-quiz/view";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const DIFFICULTY_STYLES: Record<number, string> = {
  1: "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  2: "border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-400",
  3: "border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-400",
};

type Props = {
  params: Promise<{ gameSlugOrId: string }>;
  searchParams: Promise<{ after?: string; before?: string; n?: string }>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ gameSlugOrId }, { after }] = await Promise.all([params, searchParams]);
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("DailyQuiz");
  if (!game?.features?.quizz) return { title: t("title", { gameName: "" }) };
  return { alternates: await pageAlternates(`/games/${game.slug ?? gameSlugOrId}/quizz/du-jour/archives${typeof after === "string" && after ? `?after=${encodeURIComponent(after)}` : ""}`), title: t("archivesTitle", { gameName: game.name }), description: t("shareDescription", { gameName: game.name }) };
}

/** Les questions déjà posées, plus récentes d'abord, par pages de 20. */
export default async function DailyQuizArchivesPage({ params, searchParams }: Props) {
  const { gameSlugOrId } = await params;
  const query = await searchParams;
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game?.features?.quizz) notFound();
  const locale = (await getLocale()) as Locale;
  const userId = await sessionUserId();
  const gameSlug = game.slug ?? game.id;
  const [t, expert] = await Promise.all([getTranslations("DailyQuiz"), isExpert(userId)]);
  const page = await listArchive(
    game.id,
    { today: dayOf(), includeExpert: expert },
    { limit: PAGE_SIZE, after: decodeCursor(query.after), before: decodeCursor(query.before) }
  );
  const mine = userId ? await getAnswersFor(userId, page.items.map((question) => question.id)) : new Map();
  const base = `/games/${gameSlug}/quizz/du-jour/archives`;
  const href = ({ after, before, n }: { after?: string; before?: string; n?: number }) => {
    const search = new URLSearchParams();
    if (after) search.set("after", after);
    if (before) search.set("before", before);
    if (n) search.set("n", String(n));
    return search.size ? `${base}?${search.toString()}` : base;
  };

  return (
    <div className="container mx-auto max-w-4xl space-y-6 px-4 py-8">
      <GameToolsNavBar gameSlug={gameSlug} currentTab="quizz" />

      <div className="space-y-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground hover:text-foreground">
          <Link href={`/games/${gameSlug}/quizz/du-jour`}>
            <ChevronLeft className="mr-1 size-4" aria-hidden />
            {t("todayLink")}
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {t("archivesTitle", { gameName: game.name })}
          </h1>
        </div>
      </div>

      {page.items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center text-muted-foreground">
          {t("archivesEmpty")}
        </div>
      ) : (
        <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm">
          {page.items.map((question) => {
            const localized = localizeQuestion(question, locale);
            const answer = mine.get(question.id);
            const rate = successRate(question.stats);
            return (
              <li key={question.id}>
                <Link
                  href={`/games/${gameSlug}/quizz/du-jour/${question.id}`}
                  className="group flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-accent/40 sm:px-5"
                >
                  {answer ? (
                    answer.found ? (
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-4" aria-label={t("found")} />
                      </span>
                    ) : (
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/12 text-destructive">
                        <XCircle className="size-4" aria-label={t("missed")} />
                      </span>
                    )
                  ) : (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted/60 text-muted-foreground">
                      <Circle className="size-4" aria-label={t("notAnswered")} />
                    </span>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground transition-colors group-hover:text-primary">
                        {localized.title}
                      </span>
                      <Badge variant="outline" className={cn("text-[11px] font-medium", DIFFICULTY_STYLES[question.difficulty])}>
                        {t(`player.difficulty.${question.difficulty}`)}
                      </Badge>
                      {question.expertOnly && (
                        <Badge className="gap-1 bg-violet-600 text-[11px] text-white">
                          <Sparkles className="size-3" aria-hidden />
                          Joutes Expert
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                      {question.usedOn && (
                        <span>
                          {DateTime.fromISO(question.usedOn).setLocale(locale).toLocaleString(DateTime.DATE_FULL)}
                        </span>
                      )}
                      {rate !== null && (
                        <>
                          <span aria-hidden>·</span>
                          <span>{t("successRateShort", { rate })}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                    aria-hidden
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <CursorPager offset={readOffset(query.n)} shown={page.items.length} total={page.total} next={page.next} prev={page.prev} href={href} pageSize={PAGE_SIZE} />
    </div>
  );
}

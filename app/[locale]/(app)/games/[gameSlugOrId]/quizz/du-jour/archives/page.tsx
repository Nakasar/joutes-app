import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { getLocale, getTranslations } from "next-intl/server";
import { CheckCircle2, ChevronLeft, Circle, XCircle } from "lucide-react";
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

const PAGE_SIZE = 20;

type Props = {
  params: Promise<{ gameSlugOrId: string }>;
  searchParams: Promise<{ after?: string; before?: string; n?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("DailyQuiz");
  if (!game?.features?.quizz) return { title: t("title", { gameName: "" }) };
  return { title: t("archivesTitle", { gameName: game.name }), description: t("shareDescription", { gameName: game.name }) };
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
      <Button asChild variant="ghost" size="sm">
        <Link href={`/games/${gameSlug}/quizz/du-jour`}>
          <ChevronLeft />
          {t("todayLink")}
        </Link>
      </Button>
      <h1 className="text-3xl font-bold">{t("archivesTitle", { gameName: game.name })}</h1>
      {page.items.length === 0 ? (
        <p className="text-muted-foreground">{t("archivesEmpty")}</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {page.items.map((question) => {
            const localized = localizeQuestion(question, locale);
            const answer = mine.get(question.id);
            const rate = successRate(question.stats);
            return (
              <li key={question.id}>
                <Link href={`/games/${gameSlug}/quizz/du-jour/${question.id}`} className="flex items-center gap-3 p-4 hover:bg-accent/40">
                  {answer ? (
                    answer.found ? (
                      <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-label={t("found")} />
                    ) : (
                      <XCircle className="size-5 shrink-0 text-destructive" aria-label={t("missed")} />
                    )
                  ) : (
                    <Circle className="size-5 shrink-0 text-muted-foreground" aria-label={t("notAnswered")} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{localized.title}</span>
                      {question.expertOnly && <Badge className="bg-violet-600 text-white">Joutes Expert</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {question.usedOn ? DateTime.fromISO(question.usedOn).setLocale(locale).toLocaleString(DateTime.DATE_FULL) : ""}
                      {rate !== null ? ` · ${t("successRateShort", { rate })}` : ""}
                    </div>
                  </div>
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

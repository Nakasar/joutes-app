import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight, ShieldCheck } from "lucide-react";
import { auth } from "@/lib/auth.ts";
import { Link } from "@/i18n/navigation.ts";
import { Button } from "@/components/ui/button.tsx";
import { FramedAvatar, RankLabel } from "@/components/contributions/ContributionBadges.tsx";
import {
  contributorPosition,
  countContributors,
  getContributor,
  listContributorsByReputation,
} from "@/lib/db/contribution-proposals.ts";
import { getPeople } from "@/lib/contributions/view.ts";
import { rankOf } from "@/lib/contributions/reputation.ts";
import { cn } from "@/lib/utils.ts";

export const metadata: Metadata = {
  title: "Classement des contributeurs",
  robots: { index: false, follow: false },
};

const PAGE_SIZE = 30;

function readPage(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 1 ? Math.min(parsed, 10_000) : 1;
}

/**
 * Le classement des contributeurs : la Réputation de chacun, son rang, ses
 * publications et ses relectures, 30 par page. La Réputation est globale, le
 * classement aussi. Connecté, on voit sa place même hors de la page.
 */
export default async function ContributorsLeaderboardPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await connection();
  const [params, session, t] = await Promise.all([
    searchParams,
    auth.api.getSession({ headers: await headers() }),
    getTranslations("Contributions.leaderboard"),
  ]);
  const page = readPage(params.page);
  const userId = session?.user?.id;

  const [total, rows, me] = await Promise.all([
    countContributors(),
    listContributorsByReputation((page - 1) * PAGE_SIZE, PAGE_SIZE),
    userId ? getContributor(userId) : Promise.resolve(null),
  ]);
  const people = await getPeople(rows.map((row) => row.id));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const myReputation = me?.summary.reputation ?? 0;
  const myPosition = myReputation > 0 ? await contributorPosition(myReputation) : null;
  const href = (target: number) => (target <= 1 ? "/contributions/classement" : `/contributions/classement?page=${target}`);

  return (
    <div className="container mx-auto flex max-w-3xl flex-col gap-5 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>

      {userId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
          <span>
            {myPosition ? t("myPosition", { position: myPosition, total, points: myReputation }) : t("notRanked")}
          </span>
          <Link href="/account?tab=contributions" className="text-primary hover:underline">
            {t("myContributions")}
          </Link>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ol className="divide-y overflow-hidden rounded-xl border bg-card">
          {rows.map((row, index) => {
            const person = people.get(row.id);
            const position = (page - 1) * PAGE_SIZE + index + 1;
            const rank = rankOf(row.summary.reputation);
            const mine = row.id === userId;
            return (
              <li key={row.id} className={cn("flex items-center gap-3 px-4 py-2.5", mine && "bg-primary/5")}>
                <span
                  className={cn(
                    "w-8 shrink-0 text-right font-mono text-sm tabular-nums",
                    position <= 3 ? "font-bold text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                  )}
                >
                  {position}
                </span>
                <FramedAvatar rank={rank} name={person?.name ?? "?"} src={person?.avatar} size={32} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {person ? (
                      <Link href={person.profilePath} className="truncate font-medium hover:underline">
                        {person.name}
                      </Link>
                    ) : (
                      <span className="truncate text-muted-foreground">{t("deletedAccount")}</span>
                    )}
                    {row.summary.trusted && (
                      <ShieldCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label={t("trusted")} />
                    )}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    <RankLabel rank={rank} /> · {t("stats", { published: row.summary.published, reviews: row.summary.reviews })}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">{row.summary.reputation}</span>
              </li>
            );
          })}
        </ol>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground tabular-nums">{t("page", { page, pages })}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild={page > 1} disabled={page <= 1}>
              {page > 1 ? (
                <Link href={href(page - 1)}>
                  <ChevronLeft />
                  {t("previous")}
                </Link>
              ) : (
                <span>
                  <ChevronLeft />
                  {t("previous")}
                </span>
              )}
            </Button>
            <Button variant="outline" size="sm" asChild={page < pages} disabled={page >= pages}>
              {page < pages ? (
                <Link href={href(page + 1)}>
                  {t("next")}
                  <ChevronRight />
                </Link>
              ) : (
                <span>
                  {t("next")}
                  <ChevronRight />
                </span>
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

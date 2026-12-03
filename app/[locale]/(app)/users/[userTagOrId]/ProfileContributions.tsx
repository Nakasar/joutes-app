import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { Hammer, ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { getContributor, publishedByGame } from "@/lib/db/contribution-proposals.ts";
import { getGameSummariesByIds } from "@/lib/db/games.ts";
import { rankOf, rankProgress } from "@/lib/contributions/reputation.ts";
import { RANK_STYLES } from "@/lib/contributions/rank-styles.ts";
import { cn } from "@/lib/utils.ts";
import { requireProfile } from "./profile-data.ts";

/*
 * Ce que les contributions au catalogue disent d'un joueur sur son profil :
 * son rang et sa confiance à côté de son nom, le cadre de son avatar, et une
 * carte de ce qu'il a publié, jeu par jeu. Rien n'apparaît tant qu'il n'a ni
 * Réputation ni publication : un Page sans contribution n'a rien à montrer.
 */

export const readProfileContributor = cache(async (userTagOrId: string) => {
  const subject = await requireProfile(userTagOrId);
  const contributor = await getContributor(subject.user.id);
  const summary = contributor?.summary;
  if (!summary || (summary.reputation <= 0 && summary.published <= 0)) return null;
  return { summary, rank: rankOf(summary.reputation) };
});

/** Le rang et la confiance, à côté du nom. */
export async function ProfileContributorBadge({ userTagOrId }: { userTagOrId: string }) {
  const [contributor, t] = await Promise.all([readProfileContributor(userTagOrId), getTranslations("Contributions")]);
  if (!contributor) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 text-xs">
      <Hammer className={cn("size-3.5", RANK_STYLES[contributor.rank].text)} aria-hidden />
      <span className={cn("font-medium", RANK_STYLES[contributor.rank].text)}>{t(`ranks.${contributor.rank}`)}</span>
      {contributor.summary.trusted && (
        <>
          <span className="text-muted-foreground">·</span>
          <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <span className="text-emerald-700 dark:text-emerald-400">{t("profile.trusted")}</span>
        </>
      )}
    </span>
  );
}

/** La carte « Contributions » de la colonne : Réputation, rang suivant, publications par jeu. */
export async function ProfileContributionsCard({ userTagOrId }: { userTagOrId: string }) {
  const [subject, contributor, t] = await Promise.all([
    requireProfile(userTagOrId),
    readProfileContributor(userTagOrId),
    getTranslations("Contributions"),
  ]);
  if (!contributor) return null;
  const rows = await publishedByGame(subject.user.id);
  const games = await getGameSummariesByIds(rows.map((row) => row.gameId));
  const names = new Map(games.map((game) => [game.id, game]));
  const progress = rankProgress(contributor.summary.reputation);

  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{t("profile.title")}</h2>
        <Link href="/contributions/classement" className="text-xs text-muted-foreground hover:underline">
          {t("profile.leaderboard")}
        </Link>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className={cn("font-medium", RANK_STYLES[contributor.rank].text)}>{t(`ranks.${contributor.rank}`)}</span>
          <span className="font-mono text-xs text-muted-foreground">{t("profile.reputation", { points: contributor.summary.reputation })}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full" style={{ width: `${Math.round(progress.ratio * 100)}%`, background: RANK_STYLES[contributor.rank].ring }} />
        </div>
        {progress.next && (
          <p className="text-xs text-muted-foreground">
            {t("profile.toNext", { points: progress.toNext, rank: t(`ranks.${progress.next}`) })}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-2 text-center">
        <div className="rounded-lg border bg-background px-2 py-1.5">
          <dt className="text-[11px] text-muted-foreground">{t("profile.published")}</dt>
          <dd className="font-mono text-lg font-semibold">{contributor.summary.published}</dd>
        </div>
        <div className="rounded-lg border bg-background px-2 py-1.5">
          <dt className="text-[11px] text-muted-foreground">{t("profile.reviews")}</dt>
          <dd className="font-mono text-lg font-semibold">{contributor.summary.reviews}</dd>
        </div>
      </dl>
      {rows.length > 0 && (
        <ul className="flex flex-col divide-y text-sm">
          {rows.slice(0, 8).map((row) => {
            const game = names.get(row.gameId);
            const kinds = Object.entries(row.byKind)
              .map(([kind, count]) => t(`profile.kinds.${kind.replace(".", "_")}`, { count: count ?? 0 }))
              .join(" · ");
            return (
              <li key={row.gameId} className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0">
                <span className="flex items-baseline justify-between gap-2">
                  {game ? (
                    <Link href={`/games/${game.slug ?? game.id}`} className="truncate font-medium hover:underline">
                      {game.name}
                    </Link>
                  ) : (
                    <span className="truncate font-medium">—</span>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">{row.total}</span>
                </span>
                <span className="text-xs text-muted-foreground">{kinds}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

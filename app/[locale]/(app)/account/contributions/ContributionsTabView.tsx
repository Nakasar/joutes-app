import { Check, FilePen, ListChecks, Trophy, ShieldCheck } from "lucide-react";
import { DateTime } from "luxon";
import { getLocale, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { FramedAvatar } from "@/components/contributions/ContributionBadges.tsx";
import ProposalPager, { FilterChip } from "@/components/contributions/ProposalPager.tsx";
import MyProposalRow from "@/components/contributions/MyProposalRow.tsx";
import {
  countAuthorProposalsByStatus,
  countProposals,
  listProposals,
} from "@/lib/db/contribution-proposals.ts";
import { expireOverdue, getContributorContext } from "@/lib/contributions/service.ts";
import { toProposalViews } from "@/lib/contributions/view.ts";
import {
  PAGE_SIZES,
  decodeProposalCursor,
  isProposalStatus,
  readOffset,
  type ProposalStatus,
} from "@/lib/contributions/proposals.ts";
import { RANK_THRESHOLDS, TRUST_MIN_ACCOUNT_DAYS, TRUST_MIN_RATE, rankLevel, rankProgress } from "@/lib/contributions/reputation.ts";
import { cn } from "@/lib/utils.ts";
import { displayAvatar } from "@/lib/users/document.ts";
import type { User } from "@/lib/types/User";

export type ContributionsTabParams = {
  statut?: string;
  after?: string;
  before?: string;
  n?: string;
};

const STATUS_FILTERS: ProposalStatus[] = ["changesRequested", "pending", "published", "rejected"];

/**
 * L'onglet « Contributions » de l'espace personnel : le rang et la Réputation,
 * la confiance et ce qui y mène, puis toutes les propositions du joueur,
 * filtrées par statut et paginées par 20.
 */
export default async function ContributionsTabView({ user, params }: { user: User; params: ContributionsTabParams }) {
  await expireOverdue();
  const status = isProposalStatus(params.statut) ? params.statut : undefined;
  const after = decodeProposalCursor(params.after);
  const before = decodeProposalCursor(params.before);
  const offset = after || before ? readOffset(params.n) : 0;

  const query = { authorId: user.id, statuses: status ? [status] : undefined };
  const [context, counts, total, page, t, tRanks, locale] = await Promise.all([
    getContributorContext(user.id),
    countAuthorProposalsByStatus(user.id),
    countProposals(query),
    listProposals(query, { limit: PAGE_SIZES.mine, order: "desc", after, before }),
    getTranslations("Contributions.mine"),
    getTranslations("Contributions.ranks"),
    getLocale(),
  ]);
  const items = await toProposalViews(page.items);

  const reputation = context?.summary.reputation ?? 0;
  const progress = rankProgress(reputation);
  const trust = context?.trust;
  const allCount = Object.values(counts).reduce((sum, value) => sum + (value ?? 0), 0);

  const href = (next: { statut?: string; after?: string; before?: string; n?: number }) => {
    const search = new URLSearchParams({ tab: "contributions" });
    if (next.statut) search.set("statut", next.statut);
    if (next.after) search.set("after", next.after);
    if (next.before) search.set("before", next.before);
    if (next.n) search.set("n", String(next.n));
    return `/account?${search.toString()}`;
  };

  const trustChecks: [boolean, string][] = trust
    ? [
        [trust.checks.rank, t("trustRank", { rank: tRanks("knight"), threshold: RANK_THRESHOLDS.knight })],
        [trust.checks.accountAge, t("trustAge", { days: TRUST_MIN_ACCOUNT_DAYS })],
        [
          trust.checks.rateOk,
          trust.checks.rate === null
            ? t("trustRateNone", { rate: Math.round(TRUST_MIN_RATE * 100) })
            : t("trustRate", { rate: Math.round(trust.checks.rate * 100), min: Math.round(TRUST_MIN_RATE * 100) }),
        ],
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-2xl font-bold">
            <FilePen className="h-6 w-6 text-primary" aria-hidden />
            {t("title")}
          </h2>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/contributions/classement">
              <Trophy />
              {t("leaderboard")}
            </Link>
          </Button>
          {context?.rights.review && (
            <Button variant="outline" asChild>
              <Link href="/contributions/relire">
                <ListChecks />
                {t("reviewQueue")}
              </Link>
            </Button>
          )}
        </div>
      </div>

      {context?.suspended && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">{t("suspended")}</p>
      )}

      <section className="grid gap-5 rounded-[10px] border bg-card p-5 md:grid-cols-[auto_1fr_280px] md:items-center">
        <FramedAvatar rank={progress.rank} name={user.displayName || user.username || ""} src={displayAvatar(user)} size={72} />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
            {t("rankLine", { rank: tRanks(progress.rank), level: rankLevel(progress.rank) })}
          </span>
          <span className="flex items-baseline gap-2">
            <span className="text-3xl leading-none font-bold tabular-nums">{reputation}</span>
            <span className="text-sm text-muted-foreground">{t("reputation")}</span>
          </span>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            {progress.next
              ? t("toNext", { points: progress.toNext, rank: tRanks(progress.next), perk: t(`perks.${progress.next}`) })
              : t("maxRank")}
          </span>
        </div>
        <div className="flex flex-col gap-1.5 border-t pt-4 text-[13px] md:border-t-0 md:border-l md:pt-0 md:pl-5">
          <span className="flex items-center gap-2 font-medium">
            <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
            {t("trust")}
            <Badge variant={trust?.trusted ? "default" : "secondary"} className="font-normal">
              {trust?.trusted ? t("trustYes") : trust?.checks.revokedByAdmin ? t("trustRevoked") : t("trustNotYet")}
            </Badge>
          </span>
          {trustChecks.map(([okay, label]) => (
            <span key={label} className={cn("flex items-center gap-2", okay ? "text-foreground" : "text-muted-foreground")}>
              <span
                className={cn(
                  "grid size-4 shrink-0 place-items-center rounded-full border",
                  okay && "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                )}
              >
                {okay ? <Check className="size-3" /> : null}
              </span>
              {label}
            </span>
          ))}
          <span className="text-xs text-muted-foreground">{t("trustHint")}</span>
        </div>
      </section>

      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(
          [
            [counts.published ?? 0, t("stats.published")],
            [counts.pending ?? 0, t("stats.pending")],
            [counts.changesRequested ?? 0, t("stats.changes")],
            [context?.summary.reviews ?? 0, t("stats.reviews")],
          ] as const
        ).map(([value, label]) => (
          <li key={label} className="rounded-[10px] border bg-card px-4 py-3">
            <b className="block text-xl tabular-nums">{value}</b>
            <span className="text-xs text-muted-foreground">{label}</span>
          </li>
        ))}
      </ul>

      <section className="flex flex-col gap-4">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          {t("proposals")} <span className="font-mono text-[12px] font-normal text-muted-foreground">{allCount}</span>
        </h3>
        <div className="flex flex-wrap gap-2">
          <FilterChip href={href({})} active={!status} label={t("filters.all")} />
          {STATUS_FILTERS.map((value) => (
            <FilterChip
              key={value}
              href={href({ statut: value })}
              active={status === value}
              label={t(`filters.${value}`)}
              count={counts[value] ?? 0}
            />
          ))}
        </div>

        {items.length === 0 ? (
          <p className="rounded-[10px] border border-dashed p-6 text-center text-sm text-muted-foreground">
            {status ? t("emptyFiltered") : t("empty")}
          </p>
        ) : (
          <ul className="divide-y rounded-[10px] border bg-card">
            {items.map((item) => (
              <MyProposalRow
                key={item.id}
                proposal={item}
                when={DateTime.fromISO(item.publishedAt ?? item.decision?.at ?? item.createdAt)
                  .setZone("Europe/Paris")
                  .setLocale(locale)
                  .toRelative({ style: "short" }) ?? ""}
                dueAt={
                  item.decision?.dueAt
                    ? DateTime.fromISO(item.decision.dueAt).setZone("Europe/Paris").setLocale(locale).toFormat("d LLL")
                    : undefined
                }
              />
            ))}
          </ul>
        )}

        <ProposalPager
          offset={offset}
          shown={items.length}
          total={total}
          next={page.next}
          prev={page.prev}
          pageSize={PAGE_SIZES.mine}
          href={(pageParams) => href({ statut: status, ...pageParams })}
        />
      </section>
    </div>
  );
}

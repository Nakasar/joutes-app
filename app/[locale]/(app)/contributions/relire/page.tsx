import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Check, ExternalLink, PencilLine, Search, X } from "lucide-react";
import { DateTime } from "luxon";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";

import { Link } from "@/i18n/navigation.ts";
import { auth } from "@/lib/auth.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FramedAvatar, RankLabel, StatusPill, Votes } from "@/components/contributions/ContributionBadges.tsx";
import FieldDiff from "@/components/contributions/FieldDiff.tsx";
import ProposalPager, { FilterChip } from "@/components/contributions/ProposalPager.tsx";
import ReviewActions, { RevertAction } from "@/components/contributions/ReviewActions.tsx";
import { getGameSummariesByIds } from "@/lib/db/games.ts";
import { getGameProduct } from "@/lib/db/products.ts";
import {
  countProposals,
  countQueueByGroup,
  countRewardsSince,
  getProposal,
  getReviews,
  listProposals,
  queueGameIds,
  toObjectId,
  type ProposalDoc,
  type ProposalQuery,
} from "@/lib/db/contribution-proposals.ts";
import { cardSnapshotOf, expireOverdue, getContributorContext, snapshotOf, translationSnapshotOf } from "@/lib/contributions/service.ts";
import { getGameCard } from "@/lib/db/cards.ts";
import { getPeople, toProposalViews, toReviewViews } from "@/lib/contributions/view.ts";
import {
  PAGE_SIZES,
  PROPOSAL_GROUPS,
  TRUSTED_VISIBLE_DAYS,
  conflictsWith,
  isCardKind,
  isCreationKind,
  isProductKind,
  decodeProposalCursor,
  isProposalGroup,
  readOffset,
  type ProposalGroup,
} from "@/lib/contributions/proposals.ts";
import { DECISION_THRESHOLD, RANK_THRESHOLDS, REVIEW_REWARD_DAILY_CAP } from "@/lib/contributions/reputation.ts";
import { cn } from "@/lib/utils.ts";

export const metadata: Metadata = {
  title: "Relire les propositions",
  robots: { index: false, follow: false },
};

type QueueParams = {
  jeu?: string;
  type?: string;
  q?: string;
  ordre?: string;
  after?: string;
  before?: string;
  n?: string;
  p?: string;
};

const GROUPS = Object.keys(PROPOSAL_GROUPS) as ProposalGroup[];

function Mono({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase", className)}>{children}</span>;
}

/**
 * La file de relecture : à gauche les propositions en attente (filtres par jeu,
 * par type, recherche, 20 par page), à droite celle qu'on relit, avec ce
 * qu'elle change, les avis déjà donnés et les boutons d'avis. Les plus
 * anciennes d'abord : ce sont elles qui attendent le plus.
 */
export default async function ReviewQueuePage({ searchParams }: { searchParams: Promise<QueueParams> }) {
  const [params, session] = await Promise.all([searchParams, auth.api.getSession({ headers: await headers() })]);
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;

  const [context, t, tRanks, tAll, locale] = await Promise.all([
    getContributorContext(userId),
    getTranslations("Contributions.queue"),
    getTranslations("Contributions.ranks"),
    getTranslations("Contributions"),
    getLocale(),
  ]);
  if (!context) redirect("/login");

  if (!context.rights.review) {
    return (
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <h1 className="mb-3 text-3xl font-bold tracking-tight">{t("title")}</h1>
        <div className="flex flex-col gap-2 rounded-xl border bg-card p-5 text-sm">
          <p>
            {t("noRights", {
              rank: tRanks("squire"),
              threshold: RANK_THRESHOLDS.squire,
              reputation: context.summary.reputation,
            })}
          </p>
          <Link href="/account?tab=contributions" className="self-start text-primary hover:underline">
            {t("myContributions")}
          </Link>
        </div>
      </div>
    );
  }

  await expireOverdue();

  const now = new Date();
  const gameId = params.jeu ? toObjectId(params.jeu) ?? undefined : undefined;
  const group = isProposalGroup(params.type) ? params.type : undefined;
  const search = params.q?.trim().slice(0, 100) || undefined;
  const newestFirst = params.ordre === "recentes";
  const after = decodeProposalCursor(params.after);
  const before = decodeProposalCursor(params.before);
  const offset = after || before ? readOffset(params.n) : 0;

  const base: ProposalQuery = {
    reviewerId: userId,
    statuses: ["pending"],
    includeRecentDirect: context.rights.revert,
    now,
  };
  const query: ProposalQuery = { ...base, gameId, group, search };
  const rewardsSince = DateTime.fromJSDate(now).setZone("Europe/Paris").startOf("day").toJSDate();

  const [page, total, byGroup, gameIds, rewardsToday] = await Promise.all([
    listProposals(query, { limit: PAGE_SIZES.queue, order: newestFirst ? "desc" : "asc", after, before }),
    countProposals(query),
    countQueueByGroup({ ...base, gameId, search }),
    queueGameIds({ ...base, group, search }),
    countRewardsSince(userId, rewardsSince),
  ]);
  const games = await getGameSummariesByIds(gameIds.map((id) => id.toHexString()));

  // La proposition ouverte : celle de l'adresse, sinon la première de la page.
  let selectedDoc: ProposalDoc | null = null;
  if (params.p) selectedDoc = page.items.find((item) => item._id.toHexString() === params.p) ?? (await getProposal(params.p));
  else selectedDoc = page.items[0] ?? null;

  const [items, selectedViews] = await Promise.all([
    toProposalViews(page.items),
    selectedDoc ? toProposalViews([selectedDoc]) : Promise.resolve([]),
  ]);
  const selected = selectedViews[0];

  const href = (next: Partial<QueueParams> & { n?: string | number }) => {
    const merged: Record<string, string | undefined> = {
      jeu: params.jeu,
      type: group,
      q: search,
      ordre: newestFirst ? "recentes" : undefined,
      after: params.after,
      before: params.before,
      n: params.n,
      p: params.p,
      ...Object.fromEntries(Object.entries(next).map(([key, value]) => [key, value === undefined ? undefined : String(value)])),
    };
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value);
    const text = query.toString();
    return text ? `/contributions/relire?${text}` : "/contributions/relire";
  };
  // Un nouveau filtre repart de la première page.
  const filterHref = (next: Partial<QueueParams>) =>
    href({ after: undefined, before: undefined, n: undefined, p: undefined, ...next });

  // Après un avis : la proposition suivante de la page, sinon la page sans sélection.
  const selectedIndex = selected ? items.findIndex((item) => item.id === selected.id) : -1;
  const following = selectedIndex >= 0 ? (items[selectedIndex + 1] ?? items[selectedIndex - 1]) : items[0];
  const nextHref = following && following.id !== selected?.id ? href({ p: following.id }) : href({ p: undefined });

  const relative = (iso: string) =>
    DateTime.fromISO(iso).setZone("Europe/Paris").setLocale(locale).toRelative({ style: "short" }) ?? "";

  let detail: React.ReactNode = (
    <p className="py-10 text-center text-sm text-muted-foreground">{t("select")}</p>
  );

  if (selected && selectedDoc) {
    const pending = selected.status === "pending";
    const [people, reviewDocs, product, card] = await Promise.all([
      getPeople([selected.authorId]),
      getReviews(selectedDoc._id, selectedDoc.round),
      selected.productId && pending && isProductKind(selected.kind) ? getGameProduct(selectedDoc.gameId, selected.productId) : Promise.resolve(null),
      selected.cardId && pending && isCardKind(selected.kind) ? getGameCard(selectedDoc.gameId, selected.cardId) : Promise.resolve(null),
    ]);
    const reviewers = await getPeople(reviewDocs.map((review) => review.reviewerId));
    const reviews = toReviewViews(reviewDocs, reviewers);
    const author = people.get(selected.authorId);
    const create = isCreationKind(selected.kind);
    const current = product
      ? snapshotOf(product)
      : card
        ? selected.kind === "card.edit"
          ? cardSnapshotOf(card)
          : translationSnapshotOf(card, selected.lang ?? "")
        : null;
    const conflicts = current && !create ? conflictsWith(current, selected.changes) : [];
    const mine = selected.authorId === userId;
    const reviewed = selectedDoc.reviewerIds.includes(userId);
    const canReview = selected.status === "pending" && (!mine || context.admin) && !reviewed && !context.suspended;
    const directPublication = selected.status === "published" && selected.direct;
    // Un Héraut annule une publication directe ; un admin, n'importe quelle publication.
    const canRevert =
      selected.status === "published" &&
      (selected.direct || context.admin) &&
      context.rights.revert &&
      (!mine || context.admin) &&
      !context.suspended;
    const productHref =
      selected.productId && isProductKind(selected.kind) && (selected.status !== "pending" || !create)
        ? `/games/${selected.game.slug}/products?product=${encodeURIComponent(selected.productId)}`
        : selected.cardId && selected.kind !== "product.create"
          ? `/games/${selected.game.slug}/cards/${encodeURIComponent(selected.cardId)}`
          : null;
    const date = (iso: string) => DateTime.fromISO(iso).setZone("Europe/Paris").setLocale(locale);

    detail = (
      <>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <Mono>
              {tAll(`proposalKinds.${selected.kind}`)} · {selected.game.name}
            </Mono>
            <h2 className="text-xl font-bold break-words">
              {selected.targetName}
              {selected.lang && <span className="ml-2 font-mono text-sm font-normal text-muted-foreground uppercase">→ {selected.lang}</span>}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {selected.status !== "pending" && <StatusPill status={selected.status} />}
            {productHref && (
              <Button variant="outline" size="sm" asChild>
                <Link href={productHref}>
                  <ExternalLink />
                  {isProductKind(selected.kind) ? t("openProduct") : t("openCard")}
                </Link>
              </Button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 text-sm">
          <FramedAvatar rank={author?.rank ?? "page"} name={author?.name ?? "?"} src={author?.avatar} size={34} />
          <div className="flex min-w-0 flex-col">
            <span>
              {author ? (
                <>
                  <b className="font-medium">{author.name}</b>
                  <span className="text-muted-foreground">{author.tag.slice(author.tag.lastIndexOf("#"))}</span> ·{" "}
                  <RankLabel rank={author.rank} /> · {t("authorPublished", { count: author.published })}
                </>
              ) : (
                <span className="text-muted-foreground">{t("deletedAccount")}</span>
              )}
            </span>
            <span className="text-xs break-words text-muted-foreground">
              {date(selected.createdAt).toFormat("d LLL, HH:mm")} · {t("source")} « {selected.source} »
            </span>
          </div>
        </div>

        {selected.message && (
          <blockquote className="rounded-lg border bg-secondary/40 px-3 py-2 text-sm break-words">« {selected.message} »</blockquote>
        )}

        {directPublication && (
          <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
            {t("directNote", {
              date: date(selected.publishedAt ?? selected.createdAt).toFormat("d LLL"),
              until: date(selected.publishedAt ?? selected.createdAt).plus({ days: TRUSTED_VISIBLE_DAYS }).toFormat("d LLL"),
            })}
          </p>
        )}

        {conflicts.length > 0 && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm">{t("conflictNote")}</p>
        )}

        <FieldDiff changes={selected.changes} conflicts={conflicts} create={create} />

        {selected.status === "pending" && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 text-sm">
              <b className="font-medium">{t("reviews")}</b>
              <span className="font-mono text-xs text-muted-foreground">
                {t("progress", { for: selected.score.for, against: selected.score.against, threshold: DECISION_THRESHOLD })}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: DECISION_THRESHOLD }, (_, index) => (
                  <span key={index} className={cn("h-2 rounded-sm bg-muted", index < selected.score.for && "bg-emerald-500")} />
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: DECISION_THRESHOLD }, (_, index) => (
                  <span
                    key={index}
                    className={cn("h-2 rounded-sm bg-muted", index >= DECISION_THRESHOLD - selected.score.against && "bg-destructive")}
                  />
                ))}
              </div>
            </div>
            {selected.waitingKnight && <p className="text-xs text-amber-700 dark:text-amber-400">{t("waitingKnightNote")}</p>}
            {selected.disputed && <p className="text-xs text-amber-700 dark:text-amber-400">{t("disputedNote")}</p>}
            {reviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noReviews")}</p>
            ) : (
              <ul className="flex flex-col">
                {reviews.map((review) => (
                  <li
                    key={review.id}
                    className="flex items-start justify-between gap-3 border-b border-dashed py-2 text-sm last:border-b-0"
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      {review.verdict === "approve" ? (
                        <Check className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label={t("verdicts.approve")} />
                      ) : review.verdict === "changes" ? (
                        <PencilLine className="mt-0.5 size-4 shrink-0 text-amber-600" aria-label={t("verdicts.changes")} />
                      ) : (
                        <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-label={t("verdicts.reject")} />
                      )}
                      <span className="min-w-0 break-words">
                        <b className="font-medium">{review.reviewer?.name ?? t("deletedAccount")}</b> ·{" "}
                        {review.admin ? t("admin") : <RankLabel rank={review.rank} />} · {t("weight", { weight: review.weight })}
                        {review.reason && <> · {tAll(`reasons.${review.reason}`)}</>}
                        {review.message && <> · « {review.message} »</>}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{relative(review.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {canReview ? (
          <ReviewActions
            key={selected.id}
            proposalId={selected.id}
            canRequestChanges={context.rights.requestChanges}
            admin={context.admin}
            nextHref={nextHref}
          />
        ) : canRevert ? (
          <RevertAction key={selected.id} proposalId={selected.id} nextHref={nextHref} />
        ) : (
          <p className="border-t pt-4 text-sm text-muted-foreground">
            {context.suspended
              ? t("suspended")
              : selected.status !== "pending" && !directPublication
                ? t("closed")
                : mine
                  ? t("yours")
                  : reviewed
                    ? t("alreadyReviewed")
                    : t("closed")}
          </p>
        )}
      </>
    );
  }

  const allCount = Object.values(byGroup).reduce((sum, value) => sum + value, 0);

  return (
    <div className="container mx-auto max-w-7xl px-4 py-8 lg:px-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">
            {context.admin
              ? t("descriptionAdmin")
              : t("description", {
                  weight: context.rights.weight,
                  rank: tRanks(context.reviewerRank),
                  threshold: DECISION_THRESHOLD,
                })}
          </p>
        </div>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span className="font-mono text-xs">{t("pendingCount", { count: allCount })}</span>
          {!context.admin && (
            <Badge variant="secondary" className="font-mono">
              {t("rewardsToday", { count: rewardsToday, cap: REVIEW_REWARD_DAILY_CAP })}
            </Badge>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[380px_1fr] [&>*]:min-w-0">
        <aside className="flex flex-col overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-col gap-3 border-b p-3">
            <form method="get" className="flex items-center gap-2">
              {params.jeu && <input type="hidden" name="jeu" value={params.jeu} />}
              {group && <input type="hidden" name="type" value={group} />}
              {newestFirst && <input type="hidden" name="ordre" value="recentes" />}
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input name="q" defaultValue={search} placeholder={t("search")} aria-label={t("search")} className="pl-9" />
              </div>
              <Button variant="outline" size="sm" className="h-9" asChild>
                <Link href={filterHref({ ordre: newestFirst ? undefined : "recentes" })} scroll={false}>
                  {newestFirst ? t("newest") : t("oldest")}
                </Link>
              </Button>
            </form>
            {games.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                <FilterChip href={filterHref({ jeu: undefined })} active={!gameId} label={t("allGames")} />
                {games.map((game) => (
                  <FilterChip
                    key={game.id}
                    href={filterHref({ jeu: game.id })}
                    active={gameId?.toHexString() === game.id}
                    label={game.name}
                  />
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              <FilterChip href={filterHref({ type: undefined })} active={!group} label={t("groups.all")} />
              {GROUPS.map((value) => (
                <FilterChip
                  key={value}
                  href={filterHref({ type: value })}
                  active={group === value}
                  label={t(`groups.${value}`)}
                  count={byGroup[value]}
                />
              ))}
            </div>
          </div>

          {items.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {gameId || group || search ? t("emptyFiltered") : t("empty")}
            </p>
          ) : (
            <ul className="divide-y">
              {items.map((item) => {
                const active = item.id === selected?.id;
                return (
                  <li key={item.id}>
                    <Link
                      href={href({ p: item.id })}
                      scroll={false}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "flex flex-col gap-1 px-4 py-3 text-sm hover:bg-accent/40",
                        active && "bg-secondary/60 shadow-[inset_3px_0_0_var(--color-primary)]"
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{item.targetName}</span>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          {relative(item.publishedAt ?? item.createdAt)}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{tAll(`proposalKinds.${item.kind}`)}</span>
                        {games.length > 1 && (
                          <>
                            <span>·</span>
                            <span className="truncate">{item.game.name}</span>
                          </>
                        )}
                        {item.status === "published" ? (
                          <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary">
                            {t("direct")}
                          </Badge>
                        ) : item.disputed ? (
                          <Badge
                            variant="outline"
                            className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                          >
                            {t("disputed")}
                          </Badge>
                        ) : item.waitingKnight ? (
                          <Badge
                            variant="outline"
                            className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                          >
                            {t("waitingKnight")}
                          </Badge>
                        ) : (
                          <Votes score={item.score} />
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-auto border-t px-3 py-2">
            <ProposalPager
              compact
              offset={offset}
              shown={items.length}
              total={total}
              next={page.next}
              prev={page.prev}
              pageSize={PAGE_SIZES.queue}
              href={(pageParams) =>
                href({ after: pageParams.after, before: pageParams.before, n: pageParams.n ? String(pageParams.n) : undefined, p: undefined })
              }
            />
          </div>
        </aside>

        <section className="flex flex-col gap-5 rounded-xl border bg-card p-5">{detail}</section>
      </div>
    </div>
  );
}

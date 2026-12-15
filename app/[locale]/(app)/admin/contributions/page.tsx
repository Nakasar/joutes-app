import { DateTime } from "luxon";
import { Search } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import {
  countAuthorProposalsByStatus,
  countLog,
  countOpenProposalsOf,
  countProposals,
  listLog,
  listProposals,
  queueGameIds,
  toObjectId,
  topContributors,
  type ContributorLogDoc,
  type ProposalQuery,
} from "@/lib/db/contribution-proposals.ts";
import { getGameSummariesByIds } from "@/lib/db/games.ts";
import { expireOverdue, getContributorContext } from "@/lib/contributions/service.ts";
import { getPeople, toProposalViews, type PersonView } from "@/lib/contributions/view.ts";
import {
  PAGE_SIZES,
  PROPOSAL_GROUPS,
  PROPOSAL_KIND_LABELS_FR,
  PROPOSAL_STATUS_LABELS_FR,
  STALE_DAYS,
  decodeProposalCursor,
  isCreationKind,
  isProposalGroup,
  readOffset,
  staleBefore,
  type ProposalGroup,
} from "@/lib/contributions/proposals.ts";
import { decodeContributionCursor } from "@/lib/contributions/feed.ts";
import { RANK_LABELS_FR } from "@/lib/contributions/reputation.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FramedAvatar, RankLabel } from "@/components/contributions/ContributionBadges.tsx";
import ProposalPager, { FilterChip } from "@/components/contributions/ProposalPager.tsx";
import { cn } from "@/lib/utils.ts";
import { AdminPage } from "../_components/AdminPage.tsx";
import AdminProposalTable, { type AdminProposalRow } from "./AdminProposalTable.tsx";
import ContributorActions from "./ContributorActions.tsx";
import FeedView from "./FeedView.tsx";

/**
 * Le centre des contributions : les propositions en relecture (et celles qui
 * attendent un admin), les publications récentes, les contributeurs, et le
 * fil de tout ce que les joueurs publient. L'onglet vit dans `?vue=`.
 */

const VIEWS = ["propositions", "a-trancher", "publications", "contributeurs", "fil"] as const;
type View = (typeof VIEWS)[number];

const VIEW_LABELS: Record<View, string> = {
  propositions: "Propositions",
  "a-trancher": "À trancher",
  publications: "Publications récentes",
  contributeurs: "Contributeurs",
  fil: "Fil des contenus",
};

const GROUP_LABELS: Record<ProposalGroup, string> = {
  create: "Nouveaux produits",
  edit: "Corrections",
  cover: "Images",
  code: "Codes-barres",
  card: "Cartes",
  translation: "Traductions",
  errata: "Errata",
};

type AdminParams = {
  vue?: string;
  type?: string;
  jeu?: string;
  groupe?: string;
  q?: string;
  after?: string;
  before?: string;
  n?: string;
  u?: string;
};

function readView(params: AdminParams): View {
  if (VIEWS.includes(params.vue as View)) return params.vue as View;
  // Les anciennes adresses du fil (`?type=`, `?after=` du fil) y mènent encore.
  if (params.type || (params.after && !decodeProposalCursor(params.after) && decodeContributionCursor(params.after))) {
    return "fil";
  }
  return "propositions";
}

function paris(date: Date | string) {
  return (typeof date === "string" ? DateTime.fromISO(date) : DateTime.fromJSDate(date)).setZone("Europe/Paris").setLocale("fr");
}

function Mono({ children }: { children: React.ReactNode }) {
  return <span className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">{children}</span>;
}

export default async function AdminContributionsPage({ searchParams }: { searchParams: Promise<AdminParams> }) {
  await requireAdmin();
  const params = await searchParams;
  const view = readView(params);
  await expireOverdue();

  const [pendingCount, needsAdminCount] = await Promise.all([
    countProposals({ statuses: ["pending"] }),
    countProposals({ needsAdmin: true }),
  ]);
  const counts: Partial<Record<View, number>> = { propositions: pendingCount, "a-trancher": needsAdminCount };

  const href = (next: Partial<AdminParams>) => {
    const merged: AdminParams = {
      vue: view === "propositions" ? undefined : view,
      jeu: params.jeu,
      groupe: params.groupe,
      q: params.q,
      u: params.u,
      ...next,
    };
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) if (value) search.set(key, value);
    const text = search.toString();
    return text ? `/admin/contributions?${text}` : "/admin/contributions";
  };

  return (
    <AdminPage
      title="Centre des contributions"
      description="Les propositions des joueurs, leurs relectures et leurs auteurs, puis tout ce qu'ils publient."
      width="wide"
    >
      <nav className="flex gap-1 overflow-x-auto border-b" aria-label="Vues des contributions">
        {VIEWS.map((value) => (
          <Link
            key={value}
            href={value === "propositions" ? "/admin/contributions" : `/admin/contributions?vue=${value}`}
            aria-current={view === value ? "page" : undefined}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm whitespace-nowrap",
              view === value ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {VIEW_LABELS[value]}
            {counts[value] ? <span className="font-mono text-[11px] text-muted-foreground">{counts[value]}</span> : null}
          </Link>
        ))}
      </nav>

      {view === "fil" ? (
        <FeedView type={params.type} after={params.after} />
      ) : (
        <div className={cn("grid gap-5 [&>*]:min-w-0", params.u && "xl:grid-cols-[1fr_340px]")}>
          <div className="flex flex-col gap-4">
            {view === "contributeurs" ? (
              <ContributorsView selected={params.u} href={href} />
            ) : view === "publications" ? (
              <PublicationsView params={params} href={href} />
            ) : (
              <ProposalsView view={view} params={params} href={href} />
            )}
          </div>
          {params.u && <ContributorPanel userId={params.u} closeHref={href({ u: undefined })} />}
        </div>
      )}
    </AdminPage>
  );
}

/* ------------------------------------------------------------------ */
/* Propositions et « à trancher »                                      */
/* ------------------------------------------------------------------ */

async function ProposalsView({
  view,
  params,
  href,
}: {
  view: "propositions" | "a-trancher";
  params: AdminParams;
  href: (next: Partial<AdminParams>) => string;
}) {
  const now = new Date();
  const gameId = params.jeu ? (toObjectId(params.jeu) ?? undefined) : undefined;
  const group = isProposalGroup(params.groupe) ? params.groupe : undefined;
  const search = params.q?.trim().slice(0, 100) || undefined;
  const after = decodeProposalCursor(params.after);
  const before = decodeProposalCursor(params.before);
  const offset = after || before ? readOffset(params.n) : 0;

  const base: ProposalQuery = { statuses: ["pending"], needsAdmin: view === "a-trancher" || undefined, now };
  const query: ProposalQuery = { ...base, gameId, group, search };
  const [page, total, gameIds] = await Promise.all([
    listProposals(query, { limit: PAGE_SIZES.admin, order: "asc", after, before }),
    countProposals(query),
    queueGameIds({ ...base, group, search }),
  ]);
  const [items, games, people] = await Promise.all([
    toProposalViews(page.items),
    getGameSummariesByIds(gameIds.map((id) => id.toHexString())),
    getPeople(page.items.map((item) => item.authorId)),
  ]);
  const stale = staleBefore(now).getTime();

  const rows: AdminProposalRow[] = items.map((item) => {
    const author = people.get(item.authorId);
    const fields = Object.keys(item.changes).length;
    const quiet = new Date(item.lastActivityAt).getTime() < stale;
    const note = item.disputed
      ? "avis partagés"
      : item.waitingKnight
        ? "attend un Chevalier"
        : quiet
          ? item.score.for + item.score.against > 0
            ? `sans nouvel avis depuis ${STALE_DAYS} j`
            : `sans avis depuis ${STALE_DAYS} j`
          : undefined;
    return {
      id: item.id,
      title: item.targetName,
      kind:
        isCreationKind(item.kind)
          ? PROPOSAL_KIND_LABELS_FR[item.kind]
          : `${PROPOSAL_KIND_LABELS_FR[item.kind]} · ${fields} champ${fields > 1 ? "s" : ""}`,
      note,
      urgent: item.disputed || quiet,
      game: item.game.name,
      author: author ? { name: author.name, rank: author.rank, href: href({ u: author.id }) } : undefined,
      score: item.score,
      age: paris(item.createdAt).toRelative({ style: "short" }) ?? "",
      reviewHref: `/contributions/relire?p=${item.id}`,
    };
  });

  return (
    <>
      <div className="flex flex-col gap-2">
        <form method="get" className="flex min-w-0 flex-wrap items-center gap-2">
          {view !== "propositions" && <input type="hidden" name="vue" value={view} />}
          {params.jeu && <input type="hidden" name="jeu" value={params.jeu} />}
          {group && <input type="hidden" name="groupe" value={group} />}
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input name="q" defaultValue={search} placeholder="Rechercher une fiche" aria-label="Rechercher une fiche" className="pl-9" />
          </div>
          <Button type="submit" variant="outline">
            Rechercher
          </Button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          <FilterChip href={href({ groupe: undefined })} active={!group} label="Tous les types" />
          {(Object.keys(PROPOSAL_GROUPS) as ProposalGroup[]).map((value) => (
            <FilterChip key={value} href={href({ groupe: value })} active={group === value} label={GROUP_LABELS[value]} />
          ))}
        </div>
        {games.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            <FilterChip href={href({ jeu: undefined })} active={!gameId} label="Tous les jeux" />
            {games.map((game) => (
              <FilterChip key={game.id} href={href({ jeu: game.id })} active={gameId?.toHexString() === game.id} label={game.name} />
            ))}
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {view === "a-trancher" ? "Rien à trancher pour le moment." : "Aucune proposition en relecture."}
        </p>
      ) : (
        <AdminProposalTable
          key={`${view}:${params.after ?? ""}:${params.before ?? ""}:${group ?? ""}:${params.jeu ?? ""}:${search ?? ""}`}
          rows={rows}
          total={total}
          filter={{ view, gameId: params.jeu, group, search }}
        />
      )}

      <ProposalPager
        offset={offset}
        shown={rows.length}
        total={total}
        next={page.next}
        prev={page.prev}
        pageSize={PAGE_SIZES.admin}
        href={(pageParams) =>
          href({ after: pageParams.after, before: pageParams.before, n: pageParams.n ? String(pageParams.n) : undefined })
        }
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Publications récentes                                               */
/* ------------------------------------------------------------------ */

async function PublicationsView({ params, href }: { params: AdminParams; href: (next: Partial<AdminParams>) => string }) {
  const after = decodeProposalCursor(params.after);
  const before = decodeProposalCursor(params.before);
  const offset = after || before ? readOffset(params.n) : 0;
  const query: ProposalQuery = { statuses: ["published", "reverted"] };
  const [page, total] = await Promise.all([
    listProposals(query, { limit: PAGE_SIZES.admin, order: "desc", after, before }),
    countProposals(query),
  ]);
  const [items, people] = await Promise.all([
    toProposalViews(page.items),
    getPeople(page.items.map((item) => item.authorId)),
  ]);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Les propositions publiées, relues ou directes, et celles qui ont été annulées. Ouvrir une publication permet de
        l&apos;annuler : la fiche revient en arrière et l&apos;auteur perd ses points.
      </p>
      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune publication pour le moment.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="min-w-full divide-y divide-border text-sm">
            <thead className="bg-muted/50">
              <tr>
                {["Proposition", "Auteur", "Statut", "Points", "Le", ""].map((head, index) => (
                  <th key={index} className="px-4 py-3 text-left text-xs font-medium tracking-wider text-muted-foreground uppercase">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((item) => {
                const author = people.get(item.authorId);
                const at = item.decision?.at ?? item.publishedAt ?? item.createdAt;
                return (
                  <tr key={item.id}>
                    <td className="max-w-xs px-4 py-3">
                      <p className="truncate font-medium">{item.targetName}</p>
                      <p className="text-xs text-muted-foreground">
                        <Badge variant="secondary" className="mr-1.5">
                          {PROPOSAL_KIND_LABELS_FR[item.kind]}
                        </Badge>
                        {item.game.name}
                        {item.direct && " · directe"}
                      </p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {author ? (
                        <Link href={href({ u: author.id })} className="hover:underline">
                          {author.name} · <RankLabel rank={author.rank} className="font-normal" />
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Compte supprimé</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{PROPOSAL_STATUS_LABELS_FR[item.status]}</td>
                    <td className="px-4 py-3 font-mono text-xs">{item.status === "published" ? `+${item.points ?? 0}` : "–"}</td>
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-muted-foreground">{paris(at).toFormat("dd/MM HH:mm")}</td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/contributions/relire?p=${item.id}`}>Ouvrir</Link>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ProposalPager
        offset={offset}
        shown={items.length}
        total={total}
        next={page.next}
        prev={page.prev}
        pageSize={PAGE_SIZES.admin}
        href={(pageParams) =>
          href({ after: pageParams.after, before: pageParams.before, n: pageParams.n ? String(pageParams.n) : undefined })
        }
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Contributeurs                                                       */
/* ------------------------------------------------------------------ */

async function ContributorsView({ selected, href }: { selected?: string; href: (next: Partial<AdminParams>) => string }) {
  const top = await topContributors(50);
  const people = await getPeople(top.map((row) => row.id));
  const now = new Date().getTime();

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Les 50 contributeurs les plus réputés. Un nom dans les autres vues ouvre aussi sa fiche ici.
      </p>
      {top.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun contributeur pour le moment.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="min-w-full divide-y divide-border text-sm">
            <thead className="bg-muted/50">
              <tr>
                {["Contributeur", "Réputation", "Publiées", "Relectures", "État"].map((head) => (
                  <th key={head} className="px-4 py-3 text-left text-xs font-medium tracking-wider text-muted-foreground uppercase">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {top.map(({ id, summary }) => {
                const person = people.get(id);
                const suspended = summary.suspendedUntil && summary.suspendedUntil.getTime() > now;
                return (
                  <tr key={id} className={cn(selected === id && "bg-primary/5")}>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Link href={href({ u: id })} className="hover:underline">
                        {person?.name ?? id}
                      </Link>{" "}
                      · {person && <RankLabel rank={person.rank} className="font-normal" />}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">{summary.reputation}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{summary.published}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{summary.reviews}</td>
                    <td className="px-4 py-3 text-xs">
                      {suspended ? (
                        <span className="text-destructive">suspendu</span>
                      ) : summary.trustRevokedByAdmin ? (
                        <span className="text-muted-foreground">confiance retirée</span>
                      ) : summary.trusted ? (
                        <span className="text-primary">de confiance</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function logLine(entry: ContributorLogDoc, people: Map<string, PersonView>): string {
  const by = entry.byId ? people.get(entry.byId)?.name : undefined;
  const points = entry.delta ? ` · ${entry.delta > 0 ? "+" : "−"}${Math.abs(entry.delta)}` : "";
  const note = entry.note ? ` · ${entry.note}` : "";
  switch (entry.type) {
    case "published":
      return `Proposition publiée${points}`;
    case "rejected":
      return `Proposition refusée${by ? ` par ${by}` : ""}${note}`;
    case "reverted":
      return `Publication annulée${by ? ` par ${by}` : ""}${note}${points}`;
    case "review-reward":
      return `Relecture confirmée${points}`;
    case "quiz-contest":
      return `Contestation du quiz du jour retenue${note}${points}`;
    case "rank":
      return `Nouveau rang${note}`;
    case "admin-adjust":
      return `Réputation ajustée${by ? ` par ${by}` : ""}${points}${note}`;
    case "suspended":
      return `Suspendu${by ? ` par ${by}` : ""}${note}`;
    case "unsuspended":
      return `Suspension levée${by ? ` par ${by}` : ""}`;
    case "trust-revoked":
      return `Confiance retirée${by ? ` par ${by}` : ""}`;
    case "trust-restored":
      return `Confiance rendue${by ? ` par ${by}` : ""}`;
  }
}

async function ContributorPanel({ userId, closeHref }: { userId: string; closeHref: string }) {
  const [context, people, log, logTotal, openCount, byStatus] = await Promise.all([
    getContributorContext(userId),
    getPeople([userId]),
    listLog(userId, 15),
    countLog(userId),
    countOpenProposalsOf(userId),
    countAuthorProposalsByStatus(userId),
  ]);
  const person = people.get(userId);
  if (!context || !person) {
    return (
      <aside className="h-fit rounded-2xl border bg-card p-5 text-sm text-muted-foreground">
        Compte introuvable. <Link href={closeHref}>Fermer</Link>
      </aside>
    );
  }
  const actors = await getPeople(log.map((entry) => entry.byId ?? "").filter(Boolean));
  const decided = (byStatus.published ?? 0) + (byStatus.rejected ?? 0) + (byStatus.reverted ?? 0);
  const failures = (byStatus.rejected ?? 0) + (byStatus.reverted ?? 0);
  const suspendedUntil =
    context.suspended && context.summary.suspendedUntil ? paris(context.summary.suspendedUntil).toFormat("d LLL yyyy") : undefined;

  return (
    <aside className="flex h-fit flex-col gap-4 rounded-2xl border bg-card p-5">
      <div className="flex items-center justify-between">
        <Mono>Contributeur</Mono>
        <Link href={closeHref} className="text-xs text-muted-foreground hover:text-foreground">
          Fermer
        </Link>
      </div>
      <div className="flex items-center gap-3">
        <FramedAvatar rank={person.rank} name={person.name} src={person.avatar} size={44} />
        <div className="flex min-w-0 flex-col text-sm">
          <Link href={person.profilePath} className="truncate font-medium hover:underline">
            {person.tag}
          </Link>
          <span className="text-xs text-muted-foreground">
            {RANK_LABELS_FR[person.rank]}
            {context.accountCreatedAt && ` · compte créé ${paris(context.accountCreatedAt).toRelative()}`}
          </span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            [String(context.summary.reputation), "Réputation"],
            [`${byStatus.published ?? 0} / ${decided}`, "publiées sur décidées"],
            [String(failures), "refusées ou annulées"],
            [String(context.summary.reviews), "relectures"],
          ] as const
        ).map(([value, label]) => (
          <div key={label} className="rounded-lg border px-3 py-2">
            <b className="block tabular-nums">{value}</b>
            <span className="text-xs text-muted-foreground">{label}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between text-sm">
        <span>Confiance</span>
        <span className="text-muted-foreground">
          {context.trust.trusted ? "de confiance" : context.trust.checks.revokedByAdmin ? "retirée par un admin" : "pas éligible"}
        </span>
      </div>
      {context.suspended && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">Suspendu jusqu&apos;au {suspendedUntil}.</p>
      )}
      <ContributorActions
        userId={userId}
        suspendedUntil={suspendedUntil}
        trustRevoked={Boolean(context.summary.trustRevokedByAdmin)}
        openCount={openCount}
      />
      <Mono>Journal</Mono>
      {log.length === 0 ? (
        <p className="text-xs text-muted-foreground">Rien pour le moment.</p>
      ) : (
        <ul className="flex flex-col gap-2 text-xs text-muted-foreground">
          {log.map((entry) => (
            <li key={entry._id.toHexString()} className="grid grid-cols-[52px_1fr] gap-2">
              <span className="font-mono">{paris(entry.at).toFormat("d LLL")}</span>
              <span>{logLine(entry, actors)}</span>
            </li>
          ))}
        </ul>
      )}
      {logTotal > log.length && <span className="text-xs text-muted-foreground">{logTotal - log.length} lignes plus anciennes.</span>}
    </aside>
  );
}

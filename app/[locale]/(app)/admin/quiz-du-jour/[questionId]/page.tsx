import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { ObjectId } from "mongodb";
import { Link } from "@/i18n/navigation.ts";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import { AdminPage, AdminPanel } from "../../_components/AdminPage.tsx";
import { Badge } from "@/components/ui/badge";
import { FilterChip } from "@/components/contributions/ProposalPager.tsx";
import CursorPager from "@/components/daily-quiz/CursorPager";
import { getGameById } from "@/lib/db/games";
import { getCardsByIds } from "@/lib/db/cards";
import { countContestsByStatus, getQuestion, listContests } from "@/lib/db/daily-quiz";
import { getRuling } from "@/lib/db/daily-quiz-rulings";
import { getPeople } from "@/lib/contributions/view.ts";
import { RANK_LABELS_FR } from "@/lib/contributions/reputation";
import { decodeCursor, readOffset } from "@/lib/daily-quiz/cursor";
import { successRate } from "@/lib/daily-quiz/view";
import { todaySlot } from "@/lib/daily-quiz/service";
import type { DailyContestStatus } from "@/lib/daily-quiz/types";
import QuestionEditor from "../QuestionEditor";
import ContestDecision from "../ContestDecision";

const CONTEST_PAGE = 20;

const CONTEST_FILTERS: { value: DailyContestStatus | "all"; label: string }[] = [
  { value: "open", label: "Ouvertes" },
  { value: "upheld", label: "Retenues" },
  { value: "rejected", label: "Rejetées" },
  { value: "all", label: "Toutes" },
];

type Params = { statut?: string; after?: string; before?: string; n?: string };

export default async function AdminDailyQuestionPage({
  params,
  searchParams,
}: {
  params: Promise<{ questionId: string }>;
  searchParams: Promise<Params>;
}) {
  await requireAdmin();
  const { questionId } = await params;
  const query = await searchParams;
  const question = await getQuestion(questionId);
  if (!question) notFound();
  const game = await getGameById(question.gameId);
  const gameSlug = game?.slug ?? question.gameId;

  const status = (CONTEST_FILTERS.find((filter) => filter.value === query.statut)?.value ?? (question.contests.open ? "open" : "all")) as DailyContestStatus | "all";
  const offset = readOffset(query.n);
  const cardIds = [...new Set(question.parts.flatMap((part) => [...(part.cardIds ?? []), ...(part.correctCardIds ?? []).slice(0, 1)]))];

  const [cards, ruling, contests, contestCounts, slot] = await Promise.all([
    cardIds.length && ObjectId.isValid(question.gameId) ? getCardsByIds(new ObjectId(question.gameId), cardIds) : [],
    question.source.kind === "ruling" ? getRuling(question.source.errataId) : null,
    listContests(question.id, status, { limit: CONTEST_PAGE, after: decodeCursor(query.after), before: decodeCursor(query.before) }),
    countContestsByStatus(question.id),
    todaySlot(question),
  ]);
  const people = await getPeople(contests.items.map((contest) => contest.userId));
  const href = (next: Partial<Params>) => {
    const merged: Params = { statut: status, ...next };
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) if (value) search.set(key, value);
    return `/admin/quiz-du-jour/${question.id}?${search.toString()}#contestations`;
  };
  const rate = successRate(question.stats);

  return (
    <AdminPage
      title={question.title || "Question du jour"}
      back={{ href: `/admin/quiz-du-jour?jeu=${gameSlug}`, label: "Banque de questions" }}
      width="wide"
      description={
        <span className="flex flex-wrap items-center gap-2">
          {question.usedOn ? <span>{slot ? "Posée aujourd'hui" : `Posée le ${question.usedOn}`}</span> : null}
          {question.stats.answered > 0 && (
            <span>
              {question.stats.answered} réponses · {rate} % trouvées · {question.confirmations} confirmations
            </span>
          )}
          {question.usedOn && (
            <Link className="underline" href={`/games/${gameSlug}/quizz/du-jour/${question.id}`}>
              Voir côté joueur
            </Link>
          )}
        </span>
      }
    >
      {ruling && (
        <AdminPanel className="flex flex-col gap-2 p-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">Ruling source</Badge>
            <span>{DateTime.fromJSDate(ruling.errataDate).setLocale("fr").toFormat("d LLL yyyy")}</span>
            {ruling.cardNames.map((name) => (
              <Badge key={name} variant="secondary">
                {name}
              </Badge>
            ))}
            {ruling.source && (
              <a className="underline" href={ruling.source} target="_blank" rel="noreferrer">
                Source
              </a>
            )}
          </div>
          <p className="text-sm whitespace-pre-line">{ruling.details}</p>
          <p className="text-xs text-muted-foreground">Une réponse corrigée ici ne corrige pas le ruling : modifiez aussi l&apos;errata sur la fiche de la carte si besoin.</p>
        </AdminPanel>
      )}

      <QuestionEditor
        questionId={question.id}
        gameSlug={gameSlug}
        gameName={game?.name ?? ""}
        usedOn={question.usedOn}
        live={slot !== null}
        answered={question.stats.answered}
        cards={Object.fromEntries(cards.map((card) => [card.id, { id: card.id, name: card.name, image: card.image }]))}
        initial={{
          gameId: question.gameId,
          status: question.status,
          source: question.source,
          title: question.title,
          situation: question.situation,
          parts: question.parts.map((part) =>
            // L'éditeur ne montre que la carte choisie : les autres impressions sont rajoutées à l'enregistrement.
            part.type === "card" ? { ...part, correctCardIds: (part.correctCardIds ?? []).slice(0, 1) } : part
          ),
          explanation: question.explanation,
          ruleRefs: question.ruleRefs,
          difficulty: question.difficulty,
          expertOnly: question.expertOnly,
          originalLang: question.originalLang,
          translations: question.translations.map(({ updatedAt: _ignored, ...translation }) => translation),
          scheduledFor: question.scheduledFor ?? "",
        }}
      />

      <section id="contestations" className="flex scroll-mt-4 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Contestations</h2>
          {question.flagged && <Badge variant="destructive">Mise de côté : plus tirée tant que ce n&apos;est pas tranché</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          {CONTEST_FILTERS.map((filter) => (
            <FilterChip
              key={filter.value}
              href={href({ statut: filter.value, after: undefined, before: undefined, n: undefined })}
              active={filter.value === status}
              label={filter.label}
              count={filter.value === "all" ? contestCounts.open + contestCounts.upheld + contestCounts.rejected : contestCounts[filter.value]}
            />
          ))}
        </div>
        {contestCounts.open > 0 && <ContestDecision questionId={question.id} open={contestCounts.open} answered={question.stats.answered} live={slot !== null} />}
        <AdminPanel>
          {contests.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Aucune contestation ici.</p>
          ) : (
            <ul className="divide-y">
              {contests.items.map((contest) => {
                const person = people.get(contest.userId);
                return (
                  <li key={contest.id} className="flex flex-col gap-1.5 p-4">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      {person ? (
                        <Link href={person.profilePath} className="font-medium hover:underline">
                          {person.name}
                        </Link>
                      ) : (
                        <span className="font-medium">Joueur supprimé</span>
                      )}
                      {person && (
                        <Badge variant="secondary">
                          {RANK_LABELS_FR[person.rank]} · {person.reputation}
                        </Badge>
                      )}
                      <span className="text-xs text-muted-foreground">{DateTime.fromJSDate(contest.createdAt).setZone("Europe/Paris").setLocale("fr").toFormat("d LLL yyyy, HH'h'mm")}</span>
                      <Badge variant={contest.status === "open" ? "destructive" : "outline"}>
                        {contest.status === "open" ? "Ouverte" : contest.status === "upheld" ? "Retenue" : "Rejetée"}
                      </Badge>
                    </div>
                    <p className="text-sm whitespace-pre-line">{contest.reason}</p>
                    {contest.proposed && (
                      <p className="text-sm">
                        <span className="text-muted-foreground">Réponse proposée : </span>
                        {contest.proposed}
                      </p>
                    )}
                    {contest.note && <p className="text-xs text-muted-foreground">Note de l&apos;équipe : {contest.note}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t p-3">
            <CursorPager offset={offset} shown={contests.items.length} total={contests.total} next={contests.next} prev={contests.prev} href={(next) => href({ ...next, n: next.n ? String(next.n) : undefined })} pageSize={CONTEST_PAGE} />
          </div>
        </AdminPanel>
      </section>
    </AdminPage>
  );
}

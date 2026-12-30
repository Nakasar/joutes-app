import { DateTime } from "luxon";
import { Plus } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import { AdminPage, AdminPanel } from "../_components/AdminPage.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FilterChip } from "@/components/contributions/ProposalPager.tsx";
import CursorPager from "@/components/daily-quiz/CursorPager";
import { getAllGames } from "@/lib/db/games";
import { BANK_VIEWS, countBank, countReadyQueue, getDay, getQuestionsByIds, listBank, type BankView } from "@/lib/db/daily-quiz";
import { listRulingsToConvert } from "@/lib/db/daily-quiz-rulings";
import { countSubscribers } from "@/lib/db/content-subscriptions";
import { decodeCursor, readOffset } from "@/lib/daily-quiz/cursor";
import { dayOf } from "@/lib/daily-quiz/days";
import { successRate } from "@/lib/daily-quiz/view";
import type { DailyQuestion } from "@/lib/daily-quiz/types";
import ConvertRulingButton from "./ConvertRulingButton";
import RetireTodayButton from "./RetireTodayButton";

const PAGE_SIZE = 30;

type View = BankView | "rulings";

const VIEW_LABELS: Record<View, string> = {
  rulings: "Rulings à convertir",
  "a-relire": "À relire",
  brouillons: "Brouillons",
  pretes: "Prêtes",
  posees: "Déjà posées",
  traductions: "Traductions à relire",
  contestees: "Contestées",
  retirees: "Retirées",
};

const STATUS_LABELS: Record<DailyQuestion["status"], string> = {
  draft: "Brouillon",
  review: "À relire",
  ready: "Prête",
  retired: "Retirée",
};

const DIFFICULTY_LABELS = { 1: "Facile", 2: "Moyenne", 3: "Difficile" } as const;

type Params = { jeu?: string; vue?: string; q?: string; after?: string; before?: string; n?: string; toutes?: string };

function frenchDay(day: string) {
  return DateTime.fromISO(day).setLocale("fr").toFormat("ccc d LLL yyyy");
}

export default async function AdminDailyQuizPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const games = (await getAllGames()).filter((game) => game.features?.quizz);
  const game = games.find((entry) => entry.id === params.jeu || entry.slug === params.jeu) ?? games[0] ?? null;
  const view: View = params.vue === "rulings" || BANK_VIEWS.includes(params.vue as BankView) ? (params.vue as View) : "a-relire";
  const search = params.q?.trim() || undefined;
  const offset = readOffset(params.n);
  const page = { limit: PAGE_SIZE, after: decodeCursor(params.after), before: decodeCursor(params.before) };
  const openOnly = params.toutes !== "1";

  const href = (next: Partial<Params>) => {
    const merged: Params = { jeu: game?.slug ?? game?.id, vue: view, q: params.q, toutes: params.toutes, ...next };
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value);
    return `/admin/quiz-du-jour?${query.toString()}`;
  };

  if (!game) {
    return (
      <AdminPage title="Quiz du jour" description="Aucun jeu n'a la fonctionnalité Quizz activée.">
        <AdminPanel className="p-6 text-sm text-muted-foreground">Activez « Quizz » dans les fonctionnalités d&apos;un jeu.</AdminPanel>
      </AdminPage>
    );
  }

  const today = dayOf();
  const [counts, rulings, bank, readyFree, readyExpert, subscribers, posted] = await Promise.all([
    countBank(game.id),
    view === "rulings" ? listRulingsToConvert(game.id, { search }, page) : null,
    view !== "rulings" ? listBank({ view, gameId: game.id, search, openOnly }, page) : null,
    countReadyQueue(game.id, false),
    countReadyQueue(game.id, true),
    countSubscribers("daily-rules-quiz", game.id),
    // Lecture seule : ouvrir l'admin ne tire pas la question du jour.
    getDay(game.id, today, "").then((day) => getQuestionsByIds([day.questionId, day.expertQuestionId].filter((id): id is string => !!id))),
  ]);
  posted.sort((a, b) => Number(a.expertOnly) - Number(b.expertOnly));
  // Compter les rulings à convertir relit tous les rulings du site : seulement dans leur vue.
  const rulingTotal = view === "rulings" ? rulings!.total : null;

  return (
    <AdminPage
      title="Quiz du jour"
      description="La banque des questions de règles : rulings convertis par l'IA, questions écrites à la main, traductions à relire, et contestations des joueurs à trancher."
      width="wide"
      actions={
        <Button asChild>
          <Link href={`/admin/quiz-du-jour/nouvelle?jeu=${game.slug ?? game.id}`}>
            <Plus />
            Écrire une question
          </Link>
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        {games.map((entry) => (
          <FilterChip key={entry.id} href={`/admin/quiz-du-jour?jeu=${entry.slug ?? entry.id}&vue=${view}`} active={entry.id === game.id} label={entry.name} />
        ))}
      </div>

      {readyFree < 7 && (
        <div role="status" className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm">
          <p className="font-medium">
            {readyFree === 0
              ? `Plus aucune question prête pour ${game.name} : le quiz du jour sera vide dès demain.`
              : `Plus que ${readyFree} question${readyFree > 1 ? "s" : ""} prête${readyFree > 1 ? "s" : ""} pour ${game.name} : le quiz du jour sera vide dans ${readyFree} jour${readyFree > 1 ? "s" : ""}.`}
          </p>
          <p className="text-muted-foreground">
            Un jour sans question ne casse pas la série des joueurs, mais ils n&apos;ont rien à jouer. Convertissez des rulings ou écrivez des questions.
          </p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Questions prêtes" value={readyFree} hint={readyFree < 7 ? "Moins d'une semaine d'avance" : `${readyFree} jours d'avance`} warn={readyFree < 7} />
        <Stat label="Bonus Joutes Expert prêtes" value={readyExpert} warn={readyExpert < 7} />
        <Stat label="Abonnés" value={subscribers} />
        <Stat label="Contestations ouvertes" value={counts.contestsOpen} warn={counts.contestsOpen > 0} />
      </div>

      {posted.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="quiz-aujourdhui">
          <h2 id="quiz-aujourdhui" className="font-semibold">
            Posée{posted.length > 1 ? "s" : ""} aujourd&apos;hui
          </h2>
          <AdminPanel>
            <ul className="divide-y">
              {posted.map((question) => (
                <QuestionRow
                  key={question.id}
                  question={question}
                  today={today}
                  action={<RetireTodayButton questionId={question.id} answered={question.stats.answered} />}
                />
              ))}
            </ul>
          </AdminPanel>
        </section>
      )}

      <nav className="flex gap-1 overflow-x-auto border-b" aria-label="Vues de la banque">
        {(["rulings", ...BANK_VIEWS] as View[]).map((value) => {
          const count = value === "rulings" ? rulingTotal : counts[value];
          return (
            <Link
              key={value}
              href={`/admin/quiz-du-jour?jeu=${game.slug ?? game.id}&vue=${value}`}
              aria-current={value === view ? "page" : undefined}
              className={
                "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm whitespace-nowrap " +
                (value === view ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")
              }
            >
              {VIEW_LABELS[value]}
              {count !== null && <span className="font-mono text-[11px] text-muted-foreground">{count}</span>}
            </Link>
          );
        })}
      </nav>

      <form className="flex flex-wrap items-center gap-2" action="/admin/quiz-du-jour">
        <input type="hidden" name="jeu" value={game.slug ?? game.id} />
        <input type="hidden" name="vue" value={view} />
        <input aria-label={view === "rulings" ? "Chercher dans les rulings" : "Chercher un titre ou une situation"}
          name="q"
          defaultValue={params.q}
          placeholder={view === "rulings" ? "Chercher dans les rulings" : "Chercher un titre ou une situation"}
          className="h-9 w-72 max-w-full rounded-md border bg-background px-3 text-sm"
        />
        <Button type="submit" variant="outline" size="sm">
          Chercher
        </Button>
        {view === "contestees" && (
          <>
            <FilterChip href={href({ toutes: undefined, after: undefined, before: undefined, n: undefined })} active={openOnly} label="À trancher" count={counts.contestsOpen} />
            <FilterChip href={href({ toutes: "1", after: undefined, before: undefined, n: undefined })} active={!openOnly} label="Toutes, tranchées comprises" count={counts.contestees} />
          </>
        )}
      </form>

      {view === "rulings" && rulings && (
        <AdminPanel>
          {rulings.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Tous les rulings de ce jeu sont déjà convertis, ou il n&apos;y en a pas encore.</p>
          ) : (
            <ul className="divide-y">
              {rulings.items.map((ruling) => (
                <li key={ruling.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{DateTime.fromJSDate(ruling.errataDate).setLocale("fr").toFormat("d LLL yyyy")}</span>
                      <Badge variant="outline">{ruling.originalLang.toUpperCase()}</Badge>
                      {ruling.cardNames.map((name) => (
                        <Badge key={name} variant="secondary">
                          {name}
                        </Badge>
                      ))}
                    </div>
                    <p className="line-clamp-4 text-sm whitespace-pre-line">{ruling.details}</p>
                  </div>
                  <ConvertRulingButton gameId={game.id} errataId={ruling.id} />
                </li>
              ))}
            </ul>
          )}
          <div className="border-t p-3">
            <CursorPager offset={offset} shown={rulings.items.length} total={rulings.total} next={rulings.next} prev={rulings.prev} href={(next) => href({ ...next, n: next.n ? String(next.n) : undefined })} pageSize={PAGE_SIZE} />
          </div>
        </AdminPanel>
      )}

      {bank && (
        <AdminPanel>
          {bank.items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Aucune question ici.</p>
          ) : (
            <ul className="divide-y">
              {bank.items.map((question) => (
                <QuestionRow key={question.id} question={question} today={today} />
              ))}
            </ul>
          )}
          <div className="border-t p-3">
            <CursorPager offset={offset} shown={bank.items.length} total={bank.total} next={bank.next} prev={bank.prev} href={(next) => href({ ...next, n: next.n ? String(next.n) : undefined })} pageSize={PAGE_SIZE} />
          </div>
        </AdminPanel>
      )}
    </AdminPage>
  );
}

function Stat({ label, value, hint, warn }: { label: string; value: number; hint?: string; warn?: boolean }) {
  return (
    <AdminPanel className="p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={"text-2xl font-bold tabular-nums " + (warn ? "text-amber-600 dark:text-amber-400" : "")}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </AdminPanel>
  );
}

function QuestionRow({ question, today, action }: { question: DailyQuestion; today: string; action?: React.ReactNode }) {
  const rate = successRate(question.stats);
  const aiTranslations = question.translations.filter((translation) => translation.status === "ai").map((translation) => translation.lang);
  return (
    <li className={action ? "flex flex-col sm:flex-row sm:items-center" : undefined}>
      <Link href={`/admin/quiz-du-jour/${question.id}${question.contests.total ? "#contestations" : ""}`} className="flex min-w-0 flex-1 flex-col gap-1.5 p-4 hover:bg-accent/40">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{question.title}</span>
          <Badge variant="outline">{STATUS_LABELS[question.status]}</Badge>
          <Badge variant="secondary">{DIFFICULTY_LABELS[question.difficulty]}</Badge>
          {question.expertOnly && <Badge className="bg-violet-600 text-white">Joutes Expert</Badge>}
          {question.source.kind === "ruling" && <Badge variant="outline">Ruling</Badge>}
          {question.flagged && <Badge variant="destructive">Mise de côté</Badge>}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {question.usedOn ? (
            <span>
              Posée le {frenchDay(question.usedOn)}
              {question.usedOn === today ? " (aujourd'hui)" : ""}
            </span>
          ) : question.scheduledFor ? (
            <span>Prévue le {frenchDay(question.scheduledFor)}</span>
          ) : (
            <span>Sans date : prochain jour libre</span>
          )}
          <span>
            {question.parts.length} question{question.parts.length > 1 ? "s" : ""} · VO {question.originalLang.toUpperCase()}
            {question.translations.length ? ` · ${question.translations.map((translation) => translation.lang.toUpperCase()).join(", ")}` : ""}
          </span>
          {aiTranslations.length > 0 && <span className="text-amber-700 dark:text-amber-400">IA à relire : {aiTranslations.join(", ").toUpperCase()}</span>}
          {question.stats.answered > 0 && (
            <span>
              {question.stats.answered} réponse{question.stats.answered > 1 ? "s" : ""} · {rate} % trouvées
            </span>
          )}
          {question.confirmations > 0 && <span>{question.confirmations} confirmation{question.confirmations > 1 ? "s" : ""}</span>}
          {question.contests.total > 0 && (
            <span className={question.contests.open ? "font-medium text-destructive" : ""}>
              {question.contests.open} contestation{question.contests.open > 1 ? "s" : ""} ouverte{question.contests.open > 1 ? "s" : ""} sur {question.contests.total}
            </span>
          )}
        </div>
      </Link>
      {action && <div className="px-4 pb-4 sm:py-4">{action}</div>}
    </li>
  );
}

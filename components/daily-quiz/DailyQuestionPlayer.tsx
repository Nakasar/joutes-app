"use client";

import { useState } from "react";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2, Flag, Flame, Loader2, ScrollText, Sparkles, ThumbsUp, XCircle } from "lucide-react";
import { toast } from "sonner";
import AnnotatedMarkdown from "@/components/AnnotatedMarkdown";
import CardsPicker from "@/components/CardsPicker";
import CardImage from "@/components/cards/CardImage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import type { CardNameMatch } from "@/lib/db/cards";
import type { BoosterCard } from "@/lib/types/booster";
import type { DailyQuestionView, DailyPartView, DailyCorrection } from "@/lib/daily-quiz/view";
import type { DailyAnswerValue } from "@/lib/daily-quiz/types";
import { cn } from "@/lib/utils";

/**
 * Une question du jour, côté joueur : la situation, les sous-questions, puis
 * après réponse la correction, l'explication, la règle citée et la part de
 * réussite, avec « Je confirme ce ruling » et « Contester ».
 *
 * La correction se fait sur le serveur : le navigateur ne reçoit les bonnes
 * réponses qu'avec la sienne.
 */

export type DailyCardView = { id: string; name: string; image: string };

export type StreakView = { current: number; best: number; answered: number; found: number } | null;

const DIFFICULTY_STYLES: Record<number, string> = {
  1: "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  2: "border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-400",
  3: "border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-400",
};

export default function DailyQuestionPlayer({
  initial,
  cards: initialCards,
  cardIdByName,
  cardsById,
  gameSlug,
  signedIn,
  ruleLang,
  onStreak,
  bonus = false,
}: {
  initial: DailyQuestionView;
  cards: Record<string, DailyCardView>;
  cardIdByName: Record<string, string>;
  cardsById: Record<string, CardNameMatch>;
  gameSlug: string;
  signedIn: boolean;
  ruleLang: "en" | "fr";
  onStreak?: (streak: StreakView) => void;
  bonus?: boolean;
}) {
  const t = useTranslations("DailyQuiz.player");
  const locale = useLocale();
  const [view, setView] = useState(initial);
  const [cards, setCards] = useState(initialCards);
  const [answers, setAnswers] = useState<Record<string, DailyAnswerValue>>(initial.mine?.answers ?? {});
  const [sending, setSending] = useState(false);
  const [contestOpen, setContestOpen] = useState(false);

  const answered = !!view.mine;
  const complete = view.parts.every((part) => {
    const value = answers[part.id];
    if (part.type === "multiple") return Array.isArray(value) && value.length > 0;
    if (part.type === "number" || part.type === "text") return typeof value === "string" ? value.trim() !== "" : typeof value === "number";
    return value !== undefined && value !== "";
  });

  const markdown = (content: string) => (
    <AnnotatedMarkdown content={content} cardIdByName={cardIdByName} cardsById={cardsById} gameSlug={gameSlug} ruleLang={ruleLang} />
  );

  const submit = async () => {
    setSending(true);
    try {
      const response = await fetch(`/api/daily-quiz/questions/${view.id}/answer?lang=${view.lang}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? t("error"));
      setView(data.question);
      setAnswers(data.question.mine?.answers ?? answers);
      setCards((current) => ({ ...current, ...data.cards }));
      onStreak?.(data.streak);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("error"));
    } finally {
      setSending(false);
    }
  };

  const confirm = async () => {
    const response = await fetch(`/api/daily-quiz/questions/${view.id}/confirm`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast.error(data.error ?? t("error"));
      return;
    }
    setView((current) => ({
      ...current,
      mine: current.mine ? { ...current.mine, confirmed: true } : current.mine,
      reveal: current.reveal ? { ...current.reveal, confirmations: current.reveal.confirmations + (data.created ? 1 : 0) } : current.reveal,
    }));
    toast.success(t("confirmed"));
  };

  const rate = view.reveal && view.reveal.stats.answered > 0 ? Math.round((view.reveal.stats.found / view.reveal.stats.answered) * 100) : null;
  const formattedDate = view.usedOn
    ? DateTime.fromISO(view.usedOn).setLocale(locale).toLocaleString(DateTime.DATE_FULL)
    : null;

  return (
    <article
      className={cn(
        "flex flex-col gap-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-7",
        bonus ? "border-violet-500/45 bg-gradient-to-b from-violet-500/[0.06] via-card to-card" : "border-border/80",
      )}
    >
      <header className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {bonus && (
              <Badge className="gap-1 bg-violet-600 text-white">
                <Sparkles className="size-3" aria-hidden />
                {t("expertBonus")}
              </Badge>
            )}
            <Badge variant="outline" className={cn("font-semibold", DIFFICULTY_STYLES[view.difficulty])}>
              {t(`difficulty.${view.difficulty}`)}
            </Badge>
            {view.machineTranslated && (
              <Badge variant="outline" className="text-muted-foreground">
                {t("machineTranslated")}
              </Badge>
            )}
          </div>
          {formattedDate && (
            <time dateTime={view.usedOn ?? undefined} className="font-mono text-xs text-muted-foreground">
              {formattedDate}
            </time>
          )}
        </div>
        <h2 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">{view.title}</h2>
      </header>

      <div className="rounded-xl border border-border/60 bg-muted/35 px-4 py-3.5 text-[15px] leading-relaxed">
        {markdown(view.situation)}
      </div>

      <div className="flex flex-col gap-4">
        {view.parts.map((part, index) => (
          <PartPlayer
            key={part.id}
            part={part}
            number={view.parts.length > 1 ? index + 1 : null}
            value={answers[part.id]}
            onChange={(value) => setAnswers((current) => ({ ...current, [part.id]: value }))}
            locked={answered}
            result={view.mine?.results[part.id]}
            correction={view.reveal?.corrections[part.id]}
            cards={cards}
            onCards={(list) => setCards((current) => ({ ...current, ...Object.fromEntries(list.map((card) => [card.id, { id: card.id, name: card.name, image: card.image }])) }))}
            gameSlug={gameSlug}
            markdown={markdown}
          />
        ))}
      </div>

      {!answered &&
        (signedIn ? (
          <Button size="lg" className="w-fit" disabled={!complete || sending} onClick={submit}>
            {sending && <Loader2 className="animate-spin" />}
            {t("submit")}
          </Button>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/40 px-4 py-3 text-sm">
            <span className="text-muted-foreground">{t("signInToAnswer")}</span>
            <Button asChild size="sm">
              <Link href="/login">{t("signIn")}</Link>
            </Button>
          </div>
        ))}

      {answered && view.mine && view.reveal && (
        <section className="flex flex-col gap-5 border-t border-border/70 pt-5">
          {/* Verdict + taux de réussite */}
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3.5",
              view.mine.found
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "border-destructive/30 bg-destructive/10 text-destructive",
            )}
          >
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              {view.mine.found ? <CheckCircle2 className="size-5 shrink-0" aria-hidden /> : <XCircle className="size-5 shrink-0" aria-hidden />}
              <span>{view.mine.found ? t("found") : t("missed")}</span>
              {!view.mine.counted && <span className="text-xs font-normal text-muted-foreground">{t("notCounted")}</span>}
            </div>
            {rate !== null && (
              <span className="rounded-full bg-background/70 px-2.5 py-1 text-xs font-medium text-foreground">
                {t("successRate", { rate, count: view.reveal.stats.answered })}
              </span>
            )}
          </div>

          {/* Explication éditoriale + références de règles */}
          <div className="space-y-3 border-l-2 border-primary/50 pl-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("explanation")}
            </h3>
            <div className="text-[15px] leading-relaxed">{markdown(view.reveal.explanation)}</div>

            {view.reveal.ruleRefs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <ScrollText className="size-4 text-muted-foreground" aria-hidden />
                {view.reveal.ruleRefs.map((ref) => (
                  <Badge key={ref} variant="outline" className="font-mono text-xs">
                    {ref}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {/* Pied communautaire : provenance + actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {view.reveal.source.kind === "ruling" && <span>{t("fromRuling")}</span>}
              {view.reveal.confirmations > 0 && <span>{t("confirmations", { count: view.reveal.confirmations })}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={view.mine.confirmed || view.mine.contested} onClick={confirm}>
                <ThumbsUp className="mr-1.5 size-3.5" aria-hidden />
                {view.mine.confirmed ? t("confirmedButton") : t("confirm")}
              </Button>
              <Button variant="outline" size="sm" disabled={view.mine.contested || view.mine.confirmed} onClick={() => setContestOpen(true)}>
                <Flag className="mr-1.5 size-3.5" aria-hidden />
                {view.mine.contested ? t("contestedButton") : t("contest")}
              </Button>
            </div>
          </div>

          <ContestDialog
            open={contestOpen}
            onOpenChange={setContestOpen}
            questionId={view.id}
            onDone={() => setView((current) => ({ ...current, mine: current.mine ? { ...current.mine, contested: true } : current.mine }))}
          />
        </section>
      )}
    </article>
  );
}

function PartPlayer({
  part,
  number,
  value,
  onChange,
  locked,
  result,
  correction,
  cards,
  onCards,
  gameSlug,
  markdown,
}: {
  part: DailyPartView;
  number: number | null;
  value: DailyAnswerValue | undefined;
  onChange: (value: DailyAnswerValue) => void;
  locked: boolean;
  result?: boolean;
  correction?: DailyCorrection;
  cards: Record<string, DailyCardView>;
  onCards: (cards: BoosterCard[]) => void;
  gameSlug: string;
  markdown: (content: string) => React.ReactNode;
}) {
  const t = useTranslations("DailyQuiz.player");
  const correctOptions = new Set(correction?.correctOptionIds ?? []);
  const correctCards = new Set(correction?.correctCardIds ?? []);
  const optionState = (id: string, chosen: boolean) => {
    if (!correction) return chosen ? "border-primary bg-primary/10" : "hover:bg-accent/50";
    if (correctOptions.has(id)) return "border-emerald-500 bg-emerald-500/10";
    if (chosen) return "border-destructive bg-destructive/10";
    return "opacity-70";
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex items-start gap-2">
        {result !== undefined &&
          (result ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" />)}
        <div className="flex min-w-0 gap-1.5 font-medium">
          {number !== null && <span className="shrink-0 text-muted-foreground">{number}.</span>}
          <div className="min-w-0">{markdown(part.prompt)}</div>
        </div>
      </div>

      {(part.type === "single" || part.type === "multiple") && (
        <div className="grid gap-2.5">
          {part.type === "multiple" && !locked && <span className="text-xs text-muted-foreground">{t("severalAnswers")}</span>}
          {part.options?.map((option, optionIndex) => {
            const chosen = part.type === "single" ? value === option.id : Array.isArray(value) && value.includes(option.id);
            const isCorrect = !!correction && correctOptions.has(option.id);
            const isWrongChosen = !!correction && chosen && !isCorrect;
            const letter = String.fromCharCode(65 + (optionIndex % 26));
            return (
              <button
                key={option.id}
                type="button"
                disabled={locked}
                aria-pressed={chosen}
                onClick={() => {
                  if (part.type === "single") onChange(option.id);
                  else {
                    const list = Array.isArray(value) ? value : [];
                    onChange(chosen ? list.filter((id) => id !== option.id) : [...list, option.id]);
                  }
                }}
                className={cn(
                  "flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-[15px] transition-all",
                  optionState(option.id, chosen),
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold transition-colors",
                    isCorrect
                      ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                      : isWrongChosen
                        ? "border-destructive/50 bg-destructive/20 text-destructive"
                        : chosen
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/80 bg-muted/60 text-muted-foreground",
                  )}
                >
                  {letter}
                </span>
                <div className="min-w-0 flex-1">{markdown(option.text)}</div>
                {isCorrect && <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />}
                {isWrongChosen && <XCircle className="size-5 shrink-0 text-destructive" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}

      {part.type === "boolean" && (
        <div className="flex flex-wrap gap-2">
          {[true, false].map((choice) => {
            const chosen = value === choice;
            const state = !correction
              ? chosen
                ? "border-primary bg-primary/10"
                : "hover:bg-accent/50"
              : correction.correctBoolean === choice
                ? "border-emerald-500 bg-emerald-500/10"
                : chosen
                  ? "border-destructive bg-destructive/10"
                  : "opacity-70";
            return (
              <button
                key={String(choice)}
                type="button"
                disabled={locked}
                aria-pressed={chosen}
                onClick={() => onChange(choice)}
                className={cn("min-w-28 rounded-lg border px-5 py-3 font-semibold transition-colors", state)}
              >
                {choice ? t("yes") : t("no")}
              </button>
            );
          })}
        </div>
      )}

      {(part.type === "number" || part.type === "text") && (
        <div className="flex flex-wrap items-center gap-3">
          <Input aria-label={part.type === "number" ? t("numberPlaceholder") : t("textPlaceholder")}
            className="w-48"
            inputMode={part.type === "number" ? "decimal" : undefined}
            disabled={locked}
            value={value === undefined ? "" : String(value)}
            placeholder={part.type === "number" ? t("numberPlaceholder") : t("textPlaceholder")}
            onChange={(event) => onChange(event.target.value)}
          />
          {correction && result === false && (
            <span className="text-sm">
              {t("expected")} <strong>{part.type === "number" ? correction.correctNumber : correction.correctText}</strong>
            </span>
          )}
        </div>
      )}

      {part.type === "card" &&
        ((part.cardIds ?? []).length > 0 ? (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
            {(part.cardIds ?? []).map((id) => {
              const card = cards[id];
              const chosen = value === id;
              const state = !correction
                ? chosen
                  ? "ring-2 ring-primary"
                  : "hover:ring-2 hover:ring-primary/40"
                : correctCards.has(id)
                  ? "ring-2 ring-emerald-500"
                  : chosen
                    ? "ring-2 ring-destructive"
                    : "opacity-60";
              return (
                <button key={id} type="button" disabled={locked} aria-pressed={chosen} onClick={() => onChange(id)} className={cn("flex flex-col gap-1 rounded-lg p-1 text-left text-xs transition", state)}>
                  {card?.image ? <CardImage src={card.image} alt={card.name} className="w-full rounded-md" /> : <div className="aspect-[5/7] w-full rounded-md bg-muted" />}
                  <span className="line-clamp-1">{card?.name ?? id}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {!locked ? (
              <CardsPicker
                gameSlugOrId={gameSlug}
                selectedCards={typeof value === "string" && value ? [{ id: value, name: cards[value]?.name ?? value, image: cards[value]?.image ?? "", setCode: "", collectorNumber: "" } as BoosterCard] : []}
                onChange={(list) => {
                  onCards(list);
                  onChange(list[0]?.id ?? "");
                }}
                maxCards={1}
                searchPlaceholder={t("cardSearch")}
                emptyMessage={t("cardNone")}
                searchingLabel={t("cardSearching")}
                getRemoveLabel={(name) => t("cardRemove", { name })}
              />
            ) : (
              <div className="flex flex-wrap gap-4">
                {typeof value === "string" && value && <CardThumb card={cards[value]} id={value} tone={result ? "ok" : "ko"} label={t("yourCard")} />}
                {result === false && [...correctCards].slice(0, 1).map((id) => <CardThumb key={id} card={cards[id]} id={id} tone="ok" label={t("rightCard")} />)}
              </div>
            )}
          </div>
        ))}
    </div>
  );
}

function CardThumb({ card, id, tone, label }: { card?: DailyCardView; id: string; tone: "ok" | "ko"; label: string }) {
  return (
    <div className="flex w-32 flex-col gap-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {card?.image ? (
        <CardImage src={card.image} alt={card.name} className={cn("w-full rounded-md ring-2", tone === "ok" ? "ring-emerald-500" : "ring-destructive")} />
      ) : null}
      <span className="font-medium">{card?.name ?? id}</span>
    </div>
  );
}

function ContestDialog({
  open,
  onOpenChange,
  questionId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  questionId: string;
  onDone: () => void;
}) {
  const t = useTranslations("DailyQuiz.contest");
  const [reason, setReason] = useState("");
  const [proposed, setProposed] = useState("");
  const [sending, setSending] = useState(false);

  const send = async () => {
    setSending(true);
    try {
      const response = await fetch(`/api/daily-quiz/questions/${questionId}/contest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, proposed: proposed.trim() || undefined }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? t("error"));
      toast.success(t("sent"));
      onDone();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("error"));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Textarea aria-label={t("reasonPlaceholder")} rows={5} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t("reasonPlaceholder")} maxLength={2000} />
          <Input aria-label={t("proposedPlaceholder")} value={proposed} onChange={(event) => setProposed(event.target.value)} placeholder={t("proposedPlaceholder")} maxLength={500} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button disabled={reason.trim().length < 10 || sending} onClick={send}>
            {sending && <Loader2 className="animate-spin" />}
            {t("send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StreakBadge({ streak }: { streak: StreakView }) {
  const t = useTranslations("DailyQuiz");
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/25 bg-orange-500/12 px-3 py-1 text-sm font-semibold text-orange-700 dark:text-orange-400">
      <Flame className="size-4" aria-hidden />
      {t("streak", { count: streak?.current ?? 0 })}
    </span>
  );
}

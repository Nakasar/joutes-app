"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, History, Lock, Sparkles, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { CardNameMatch } from "@/lib/db/cards";
import type { DailyQuestionView } from "@/lib/daily-quiz/view";
import DailyQuestionPlayer, { StreakBadge, type DailyCardView, type StreakView } from "./DailyQuestionPlayer";
import SubscribeControl, { type SubscriptionValue } from "./SubscribeControl";

/** La page du jour : la série, l'abonnement, la question du jour et la question bonus Joutes Expert. */
export default function DailyQuizToday({
  gameId,
  gameSlug,
  question,
  expert,
  streak: initialStreak,
  subscription,
  cards,
  cardIdByName,
  cardsById,
  signedIn,
  ruleLang,
}: {
  gameId: string;
  gameSlug: string;
  question: DailyQuestionView | null;
  expert: { locked: true } | { locked: false; question: DailyQuestionView } | null;
  streak: StreakView;
  subscription: SubscriptionValue;
  cards: Record<string, DailyCardView>;
  cardIdByName: Record<string, string>;
  cardsById: Record<string, CardNameMatch>;
  signedIn: boolean;
  ruleLang: "en" | "fr";
}) {
  const t = useTranslations("DailyQuiz");
  const [streak, setStreak] = useState<StreakView>(initialStreak);

  return (
    <div className="flex flex-col gap-6">
      {/* Barre unifiée : série / record + préférences de rappel */}
      {signedIn ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card/80 p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <StreakBadge streak={streak} />
            {streak && streak.best > 0 && (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <Trophy className="size-4 text-amber-500" aria-hidden />
                <span>
                  {t("best", { count: streak.best })} · {t("foundTotal", { found: streak.found, answered: streak.answered })}
                </span>
              </span>
            )}
          </div>

          <div className="border-t border-border/60 pt-3 lg:border-t-0 lg:pt-0">
            <SubscribeControl gameId={gameId} initial={subscription} signedIn={signedIn} compact />
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <SubscribeControl gameId={gameId} initial={subscription} signedIn={signedIn} compact />
        </div>
      )}

      {question ? (
        <DailyQuestionPlayer
          initial={question}
          cards={cards}
          cardIdByName={cardIdByName}
          cardsById={cardsById}
          gameSlug={gameSlug}
          signedIn={signedIn}
          ruleLang={ruleLang}
          onStreak={(next) => next && setStreak(next)}
        />
      ) : (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center text-muted-foreground">
          {t("noQuestion")}
        </div>
      )}

      {expert && !expert.locked && (
        <DailyQuestionPlayer
          bonus
          initial={expert.question}
          cards={cards}
          cardIdByName={cardIdByName}
          cardsById={cardsById}
          gameSlug={gameSlug}
          signedIn={signedIn}
          ruleLang={ruleLang}
          onStreak={(next) => next && setStreak(next)}
        />
      )}

      {expert?.locked && (
        <div className="relative overflow-hidden rounded-2xl border border-violet-500/35 bg-gradient-to-br from-violet-500/10 via-card to-card p-5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/15 text-violet-600 dark:text-violet-400">
              <Lock className="size-5" aria-hidden />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-semibold text-foreground">{t("expertLockedTitle")}</div>
              <div className="text-sm text-muted-foreground">{t("expertLockedText")}</div>
            </div>
            <Button asChild variant="outline" size="sm" className="border-violet-500/35 hover:bg-violet-500/10">
              <Link href="/account?tab=subscription">
                <Sparkles className="mr-1.5 size-4 text-violet-500" aria-hidden />
                {t("expertLockedCta")}
              </Link>
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Button asChild variant="outline" className="group">
          <Link href={`/games/${gameSlug}/quizz/du-jour/archives`}>
            <History className="mr-2 size-4 text-muted-foreground" aria-hidden />
            {t("archives")}
            <ArrowRight className="ml-1.5 size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </Button>
      </div>
    </div>
  );
}

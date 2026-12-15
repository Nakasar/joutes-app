"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Lock, Sparkles, Trophy } from "lucide-react";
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
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        {signedIn && <StreakBadge streak={streak} />}
        {signedIn && streak && streak.best > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <Trophy className="size-4" />
            {t("best", { count: streak.best })} · {t("foundTotal", { found: streak.found, answered: streak.answered })}
          </span>
        )}
        <div className="ml-auto">
          <SubscribeControl gameId={gameId} initial={subscription} signedIn={signedIn} />
        </div>
      </div>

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
        <div className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">{t("noQuestion")}</div>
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
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-violet-400/50 bg-violet-500/5 p-5">
          <Lock className="size-5 text-violet-600" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{t("expertLockedTitle")}</div>
            <div className="text-sm text-muted-foreground">{t("expertLockedText")}</div>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/account?tab=subscription">
              <Sparkles />
              {t("expertLockedCta")}
            </Link>
          </Button>
        </div>
      )}

      <div>
        <Button asChild variant="outline">
          <Link href={`/games/${gameSlug}/quizz/du-jour/archives`}>{t("archives")}</Link>
        </Button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import type { UndoAsk, UndoEnd } from "@/components/play/useGameSocket";
import { cn } from "@/lib/utils";

/** Combien de temps reste affichée la fin d'une demande (coup annulé ou refusé). */
const END_SHOWN_MS = 6_000;

/**
 * En ligne : la demande d'annulation du dernier coup d'un joueur. Ceux dont la
 * réponse est attendue acceptent ou refusent ; les autres voient qui elle attend.
 */
export function UndoNotice({
  seat,
  ask,
  end,
  answer,
  names,
  className,
}: {
  seat: number | null;
  ask: UndoAsk | null | undefined;
  end: UndoEnd | null | undefined;
  answer: ((accept: boolean) => void) | undefined;
  names: string[];
  className?: string;
}) {
  const t = useTranslations("Games.Play.undo");
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!end) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'heure ne se lit pas pendant le rendu
    setNow(Date.now());
    const timer = window.setTimeout(() => setNow(Date.now()), END_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [end]);

  const name = (at: number) => names[at] ?? `#${at + 1}`;
  const box = cn(
    "rounded-lg border border-amber-400/60 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100",
    className,
  );

  if (ask) {
    const waiting = ask.waiting.map(name).join(", ");
    if (seat !== null && ask.waiting.includes(seat) && answer) {
      return (
        <div className={box} role="alert" data-play-undo-ask>
          <p>{t("asked", { name: name(ask.seat) })}</p>
          <div className="mt-2 flex flex-row flex-wrap gap-2">
            <Button size="sm" onClick={() => answer(true)}>
              {t("accept")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => answer(false)}>
              {t("refuse")}
            </Button>
          </div>
        </div>
      );
    }
    return (
      <p className={box} role="status" data-play-undo-ask>
        {seat === ask.seat ? t("sent", { names: waiting }) : t("pending", { name: name(ask.seat), names: waiting })}
      </p>
    );
  }
  if (end && now - end.at < END_SHOWN_MS) {
    return (
      <p className={box} role="status" data-play-undo-end>
        {end.accepted ? t("done", { name: name(end.seat) }) : t("refused", { name: name(end.seat) })}
      </p>
    );
  }
  return null;
}

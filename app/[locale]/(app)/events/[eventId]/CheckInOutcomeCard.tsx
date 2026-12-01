"use client";

import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Link } from "@/i18n/navigation.ts";
import { cn } from "@/lib/utils";
import type { CheckInOutcome } from "@/lib/events/tickets.ts";

export type CheckInResult = CheckInOutcome | { kind: "error"; message?: string };

const TONES = {
  ok: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  warn: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100",
  bad: "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100",
} as const;

/**
 * Ce que dit un scan ou un pointage à l'accueil : vert quand le joueur vient
 * d'être pointé, ambre quand il l'était déjà ou attend une validation, rouge
 * quand le billet ne vaut pas pour cet événement.
 */
export default function CheckInOutcomeCard({
  result,
  busy,
  onUndo,
  onApprove,
}: {
  result: CheckInResult;
  busy?: boolean;
  onUndo?: (participantId: string) => void;
  onApprove?: (participantId: string) => void;
}) {
  const t = useTranslations("EventDetail.checkIn.outcome");
  const locale = useLocale();
  const time = (iso?: string) => (iso ? DateTime.fromISO(iso, { zone: "Europe/Paris", locale }).toFormat("HH:mm") : "");

  let tone: keyof typeof TONES = "bad";
  let title = "";
  let detail: React.ReactNode = null;
  let action: React.ReactNode = null;

  switch (result.kind) {
    case "checked-in":
      tone = "ok";
      title = t("checkedIn", { name: result.participant.name });
      detail = t("checkedInDetail", { time: time(result.participant.checkedInAt) });
      if (onUndo) {
        action = (
          <Button type="button" size="sm" variant="outline" className="border-current/30 bg-transparent" disabled={busy} onClick={() => onUndo(result.participant.id)}>
            {t("undo")}
          </Button>
        );
      }
      break;
    case "already":
      tone = "warn";
      title = t("already", { name: result.participant.name });
      detail = t("alreadyDetail", { time: time(result.participant.checkedInAt) });
      break;
    case "pending":
      tone = "warn";
      title = t("pending", { name: result.participant.name });
      detail = t("pendingDetail");
      if (onApprove) {
        action = (
          <Button type="button" size="sm" disabled={busy} onClick={() => onApprove(result.participant.id)}>
            {t("approve")}
          </Button>
        );
      }
      break;
    case "other-event":
      title = t("otherEvent", { name: result.event.name });
      detail = (
        <>
          {DateTime.fromISO(result.event.startDateTime, { zone: "Europe/Paris", locale }).toLocaleString(DateTime.DATETIME_MED)} ·{" "}
          <Link href={`/events/${result.event.id}`} className="underline">{t("openEvent")}</Link>
        </>
      );
      break;
    case "invalid":
      title = t(result.reason === "excluded" ? "excluded" : "notRegistered", { name: result.participant.name });
      detail = t("invalidDetail");
      break;
    case "full":
      title = t("full");
      break;
    case "unknown":
      title = t("unknown");
      detail = t("unknownDetail");
      break;
    case "error":
      title = result.message || t("error");
      break;
  }

  const Icon = tone === "ok" ? Check : tone === "warn" ? AlertTriangle : X;

  return (
    <div role="status" aria-live="polite" className={cn("flex items-center gap-3 rounded-xl border p-3.5", TONES[tone])}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-current/10">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{title}</p>
        {detail && <p className="text-xs">{detail}</p>}
      </div>
      {action}
    </div>
  );
}

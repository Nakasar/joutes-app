"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button.tsx";
import CheckInOutcomeCard, { type CheckInResult } from "../../events/[eventId]/CheckInOutcomeCard.tsx";

/**
 * Le pointage depuis l'adresse du QR : la personne de l'organisation qui
 * l'ouvre pointe le joueur d'un coup, sans passer par l'onglet « Accueil ».
 * Recharger la page ne pointe pas deux fois (« déjà pointé »).
 */
export default function TicketCheckIn({ eventId, code }: { eventId: string; code: string }) {
  const t = useTranslations("EventDetail.ticketPage");
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [undone, setUndone] = useState(false);
  const sent = useRef(false);

  const post = useCallback(async (body: unknown, method = "POST", query = "") => {
    setBusy(true);
    try {
      const response = await fetch(`/api/events/${eventId}/check-in${query}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "DELETE" ? undefined : JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) setResult({ kind: "error", message: data.error });
      return response.ok ? data : null;
    } finally {
      setBusy(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void post({ code }).then((data) => data?.outcome && setResult(data.outcome));
  }, [code, post]);

  if (undone) {
    return (
      <div className="space-y-2 rounded-xl border p-3.5 text-sm">
        <p>{t("undone")}</p>
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={() => {
            setUndone(false);
            void post({ code }).then((data) => data?.outcome && setResult(data.outcome));
          }}
        >
          {t("checkInAgain")}
        </Button>
      </div>
    );
  }

  if (!result) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("checking")}
      </p>
    );
  }

  return (
    <CheckInOutcomeCard
      result={result}
      busy={busy}
      onUndo={(participantId) =>
        void post(null, "DELETE", `?participantId=${encodeURIComponent(participantId)}`).then((data) => {
          if (data) setUndone(true);
        })
      }
      onApprove={(participantId) =>
        void post({ participantId, approve: true }).then((data) => data?.outcome && setResult(data.outcome))
      }
    />
  );
}

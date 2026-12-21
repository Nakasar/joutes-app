"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHOSEN_REJECT_REASONS, REJECT_REASON_LABELS_FR, type RejectReason } from "@/lib/contributions/proposals";
import {
  adminAdjustContributor,
  adminRejectContributorOpen,
  adminSetContributorTrust,
  adminSuspendContributor,
} from "./actions";

type Panel = "suspend" | "adjust" | "reject" | null;

/**
 * Les gestes de l'admin sur un contributeur : suspendre ou lever la
 * suspension, ajuster la Réputation, retirer ou rendre la confiance, refuser
 * toutes ses propositions en attente. Chacun laisse une ligne au journal.
 */
export default function ContributorActions({
  userId,
  suspendedUntil,
  trustRevoked,
  openCount,
}: {
  userId: string;
  /** Date lisible de fin de suspension, si suspendu. */
  suspendedUntil?: string;
  trustRevoked: boolean;
  openCount: number;
}) {
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>(null);
  const [days, setDays] = useState("7");
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<RejectReason>("abuse");
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ success: true } | { success: false; error: string }>, done: string) =>
    startTransition(async () => {
      const result = await action();
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(done);
      setPanel(null);
      setNote("");
      setDelta("");
      router.refresh();
    });

  const open = (next: Panel) => setPanel((current) => (current === next ? null : next));

  return (
    <div className="flex flex-col gap-2">
      {suspendedUntil ? (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => run(() => adminSuspendContributor(userId, null), "Suspension levée")}
        >
          Lever la suspension (jusqu&apos;au {suspendedUntil})
        </Button>
      ) : (
        <Button variant="destructive" onClick={() => open("suspend")} disabled={pending}>
          Suspendre des contributions…
        </Button>
      )}
      {panel === "suspend" && (
        <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
          <label className="flex items-center gap-2">
            Pendant
            <Input type="number" min={1} max={365} value={days} onChange={(event) => setDays(event.target.value)} className="w-20" />
            jours
          </label>
          <Input aria-label="Motif (facultatif)" placeholder="Motif (facultatif)" value={note} onChange={(event) => setNote(event.target.value)} />
          <Button
            variant="destructive"
            size="sm"
            disabled={pending || !(Number(days) >= 1)}
            onClick={() => run(() => adminSuspendContributor(userId, Number(days), note), "Contributions suspendues")}
          >
            {pending && <Loader2 className="animate-spin" />}
            Suspendre
          </Button>
        </div>
      )}

      <Button variant="outline" onClick={() => open("adjust")} disabled={pending}>
        Ajuster la Réputation…
      </Button>
      {panel === "adjust" && (
        <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
          <Input
            type="number"
            placeholder="+10 ou −10"
            value={delta}
            onChange={(event) => setDelta(event.target.value)}
            aria-label="Points à ajouter ou retirer"
          />
          <Input placeholder="Motif" value={note} onChange={(event) => setNote(event.target.value)} aria-label="Motif" />
          <Button
            size="sm"
            disabled={pending || !Number(delta) || !note.trim()}
            onClick={() => run(() => adminAdjustContributor(userId, Number(delta), note), "Réputation ajustée")}
          >
            {pending && <Loader2 className="animate-spin" />}
            Appliquer
          </Button>
        </div>
      )}

      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          run(
            () => adminSetContributorTrust(userId, !trustRevoked),
            trustRevoked ? "Confiance rendue" : "Confiance retirée"
          )
        }
      >
        {trustRevoked ? "Rendre la confiance" : "Retirer la confiance"}
      </Button>

      {openCount > 0 && (
        <>
          <Button variant="ghost" onClick={() => open("reject")} disabled={pending}>
            Refuser ses {openCount} proposition{openCount > 1 ? "s" : ""} en attente…
          </Button>
          {panel === "reject" && (
            <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
              <select
                value={reason}
                onChange={(event) => setReason(event.target.value as RejectReason)}
                className="rounded-md border border-input bg-background px-2 py-1.5"
                aria-label="Motif"
              >
                {CHOSEN_REJECT_REASONS.map((value) => (
                  <option key={value} value={value}>
                    {REJECT_REASON_LABELS_FR[value]}
                  </option>
                ))}
              </select>
              <Button
                variant="destructive"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const result = await adminRejectContributorOpen(userId, reason);
                    return result.success ? { success: true as const } : result;
                  }, "Propositions refusées")
                }
              >
                {pending && <Loader2 className="animate-spin" />}
                Tout refuser
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

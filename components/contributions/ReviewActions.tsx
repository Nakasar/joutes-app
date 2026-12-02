"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Loader2, PencilLine, Undo2, X } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { CHOSEN_REJECT_REASONS, MESSAGE_MAX_LENGTH, type RejectReason, type ReviewVerdict } from "@/lib/contributions/proposals";
import { revertPublication, submitReview } from "@/app/[locale]/(app)/contributions/actions";

/** Les motifs, en puces : un clic choisit, un second retire. */
function ReasonPicker({ value, onChange }: { value: RejectReason | null; onChange: (reason: RejectReason | null) => void }) {
  const t = useTranslations("Contributions");
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("review.reason")}>
      {CHOSEN_REJECT_REASONS.map((reason) => (
        <button
          key={reason}
          type="button"
          role="radio"
          aria-checked={value === reason}
          onClick={() => onChange(value === reason ? null : reason)}
          className={cn(
            "rounded-full border px-3 py-1 text-[13px] transition-colors",
            value === reason ? "border-destructive bg-destructive text-white" : "bg-card hover:bg-accent/50"
          )}
        >
          {t(`reasons.${reason}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * Les boutons d'avis sous une proposition : approuver, demander des
 * modifications (Chevalier et plus), refuser avec un motif. Un admin publie
 * ou refuse d'un coup. Après l'avis, on passe à la proposition suivante.
 */
export default function ReviewActions({
  proposalId,
  canRequestChanges,
  admin,
  nextHref,
}: {
  proposalId: string;
  canRequestChanges: boolean;
  admin: boolean;
  /** La proposition suivante de la file, où aller une fois l'avis donné. */
  nextHref: string;
}) {
  const t = useTranslations("Contributions.review");
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<ReviewVerdict | null>(null);

  const send = (verdict: ReviewVerdict) => {
    if (verdict === "changes" && !message.trim()) {
      toast.error(t("changesNeedMessage"));
      return;
    }
    if (verdict === "reject" && !reason) {
      toast.error(t("rejectNeedsReason"));
      return;
    }
    setRunning(verdict);
    startTransition(async () => {
      const result = await submitReview(proposalId, {
        verdict,
        reason: verdict === "reject" ? (reason ?? undefined) : undefined,
        message: message.trim() || undefined,
      });
      setRunning(null);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      const status = result.value.status;
      toast.success(
        status === "published"
          ? t("done.published")
          : status === "rejected"
            ? t("done.rejected")
            : status === "changesRequested"
              ? t("done.changesRequested")
              : t("done.counted")
      );
      setMessage("");
      setReason(null);
      setRejecting(false);
      router.push(nextHref, { scroll: false });
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`review-message-${proposalId}`}>
          {t("message")} <span className="font-normal text-muted-foreground">· {t("messageHint")}</span>
        </Label>
        <Textarea
          id={`review-message-${proposalId}`}
          rows={2}
          maxLength={MESSAGE_MAX_LENGTH}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={t("messagePlaceholder")}
        />
      </div>

      {rejecting && (
        <div className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <span className="text-sm font-medium">{t("reason")}</span>
          <ReasonPicker value={reason} onChange={setReason} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        {rejecting ? (
          <>
            <Button variant="destructive" onClick={() => send("reject")} disabled={pending || !reason}>
              {running === "reject" ? <Loader2 className="animate-spin" /> : <X />}
              {admin ? t("rejectNowAdmin") : t("rejectConfirm")}
            </Button>
            <Button variant="ghost" onClick={() => setRejecting(false)} disabled={pending}>
              {t("cancel")}
            </Button>
          </>
        ) : (
          <>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-600/90" onClick={() => send("approve")} disabled={pending}>
              {running === "approve" ? <Loader2 className="animate-spin" /> : <Check />}
              {admin ? t("approveAdmin") : t("approve")}
            </Button>
            {canRequestChanges && (
              <Button variant="outline" onClick={() => send("changes")} disabled={pending}>
                {running === "changes" ? <Loader2 className="animate-spin" /> : <PencilLine />}
                {t("requestChanges")}
              </Button>
            )}
            <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setRejecting(true)} disabled={pending}>
              <X />
              {t("reject")}
            </Button>
          </>
        )}
        {!admin && <span className="ml-auto text-xs text-muted-foreground">{t("rewardHint")}</span>}
      </div>
    </div>
  );
}

/** Annuler une publication directe (Héraut et plus) : un motif, un message, et la fiche revient en arrière. */
export function RevertAction({ proposalId, nextHref }: { proposalId: string; nextHref: string }) {
  const t = useTranslations("Contributions.review");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const send = () => {
    if (!reason) return;
    startTransition(async () => {
      const result = await revertPublication(proposalId, { reason, message: message.trim() || undefined });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(result.value.skipped.length > 0 ? t("revertedPartly") : t("reverted"));
      router.push(nextHref, { scroll: false });
      router.refresh();
    });
  };

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setOpen(true)}>
          <Undo2 />
          {t("revert")}
        </Button>
        <span className="text-xs text-muted-foreground">{t("revertHint")}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <span className="text-sm font-medium">{t("reason")}</span>
      <ReasonPicker value={reason} onChange={setReason} />
      <Textarea
        rows={2}
        maxLength={MESSAGE_MAX_LENGTH}
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        placeholder={t("messagePlaceholder")}
        aria-label={t("message")}
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="destructive" onClick={send} disabled={pending || !reason}>
          {pending ? <Loader2 className="animate-spin" /> : <Undo2 />}
          {t("revertConfirm")}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
          {t("cancel")}
        </Button>
      </div>
    </div>
  );
}

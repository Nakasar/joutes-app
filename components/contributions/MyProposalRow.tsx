"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ProposalView } from "@/lib/contributions/view";
import { isCreationKind, isProductKind } from "@/lib/contributions/proposals";
import { withdrawMyProposal } from "@/app/[locale]/(app)/contributions/actions";
import { StatusPill } from "./ContributionBadges";
import FieldDiff, { useFieldLabel } from "./FieldDiff";
import ProposeProductDialog from "./ProposeProductDialog";
import ProposeCardDialog from "./ProposeCardDialog";

/**
 * Une ligne de « Mes contributions » : la fiche, le type et le jeu, le statut,
 * les points et la date ; dessous, ce qu'a dit le relecteur quand il renvoie ou
 * refuse. Une proposition renvoyée se corrige d'ici.
 */
export default function MyProposalRow({ proposal, when, dueAt }: { proposal: ProposalView; when: string; dueAt?: string }) {
  const t = useTranslations("Contributions");
  const label = useFieldLabel();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();

  const fields = Object.keys(proposal.changes);
  const detail =
    isCreationKind(proposal.kind)
      ? t(`proposalKinds.${proposal.kind}`)
      : `${t(`proposalKinds.${proposal.kind}`)} · ${fields.slice(0, 3).map(label).join(", ")}${fields.length > 3 ? "…" : ""}`;
  const openStatus = proposal.status === "pending" || proposal.status === "changesRequested";
  const decision = proposal.decision;

  const withdraw = () =>
    startTransition(async () => {
      const result = await withdrawMyProposal(proposal.id);
      if (!result.success) toast.error(result.error);
      else {
        toast.success(t("mine.withdrawn"));
        router.refresh();
      }
    });

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[1fr_120px_56px_110px]">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">
            {proposal.targetName}
            {proposal.lang && <span className="ml-1.5 font-mono text-[11px] text-muted-foreground uppercase">→ {proposal.lang}</span>}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {detail} · {proposal.game.name}
            {proposal.status === "pending" && proposal.score.for + proposal.score.against > 0
              ? ` · ${t("mine.score", { for: proposal.score.for })}`
              : ""}
          </p>
        </div>
        <span className="justify-self-end sm:justify-self-start">
          <StatusPill status={proposal.status} />
        </span>
        <span
          className={cn(
            "hidden text-right font-mono text-xs sm:block",
            proposal.status === "published" && proposal.points ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
          )}
        >
          {proposal.status === "published" ? `+${proposal.points ?? 0}` : "–"}
        </span>
        <span className="hidden text-right font-mono text-[11px] text-muted-foreground sm:block">{when}</span>
      </div>

      {proposal.status === "changesRequested" && decision?.message && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border-l-2 border-amber-500 bg-amber-500/10 px-3 py-2 text-[13px]">
          <span>
            <b className="font-medium">{t("mine.changesRequested")}</b> · « {decision.message} »
            {dueAt && <span className="text-muted-foreground"> · {t("mine.dueAt", { date: dueAt })}</span>}
          </span>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {t("mine.correct")}
          </Button>
        </div>
      )}
      {(proposal.status === "rejected" || proposal.status === "reverted") && decision?.reason && (
        <div className="rounded-md border-l-2 border-destructive bg-destructive/10 px-3 py-2 text-[13px]">
          <b className="font-medium">{t(`reasons.${decision.reason}`)}</b>
          {decision.message && <> · « {decision.message} »</>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setOpen((value) => !value)}>
          {open ? <ChevronUp /> : <ChevronDown />}
          {open ? t("mine.hideDetails") : t("mine.showDetails")}
        </Button>
        {proposal.status === "pending" && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setEditing(true)}>
            {t("mine.edit")}
          </Button>
        )}
        {openStatus && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={withdraw} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {t("mine.withdraw")}
          </Button>
        )}
      </div>
      {open && (
        <div className="flex flex-col gap-2">
          <FieldDiff changes={proposal.changes} create={isCreationKind(proposal.kind)} />
          <p className="text-xs text-muted-foreground">
            {t("mine.source")} « {proposal.source} »
          </p>
        </div>
      )}

      {isProductKind(proposal.kind) ? (
        <ProposeProductDialog open={editing} onOpenChange={setEditing} proposalId={proposal.id} onDone={() => router.refresh()} />
      ) : (
        <ProposeCardDialog open={editing} onOpenChange={setEditing} proposalId={proposal.id} onDone={() => router.refresh()} />
      )}
    </li>
  );
}

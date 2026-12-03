"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RankLabel, Votes } from "@/components/contributions/ContributionBadges";
import { CHOSEN_REJECT_REASONS, REJECT_REASON_LABELS_FR, type RejectReason } from "@/lib/contributions/proposals";
import type { ContributorRank } from "@/lib/contributions/reputation";
import { cn } from "@/lib/utils";
import { adminDecideProposals, type AdminProposalFilter } from "./actions";

export type AdminProposalRow = {
  id: string;
  title: string;
  kind: string;
  note?: string;
  /** La note signale une proposition à trancher. */
  urgent: boolean;
  game: string;
  author?: { name: string; rank: ContributorRank; href: string };
  score: { for: number; against: number };
  age: string;
  reviewHref: string;
};

/**
 * Le tableau des propositions de l'admin : cases à cocher, puis publier ou
 * refuser la sélection, ou tout le filtre d'un coup (500 au plus).
 */
export default function AdminProposalTable({
  rows,
  total,
  filter,
}: {
  rows: AdminProposalRow[];
  total: number;
  filter: AdminProposalFilter;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [wholeFilter, setWholeFilter] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectReason>("wrong");
  const [pending, startTransition] = useTransition();

  const allChecked = rows.length > 0 && rows.every((row) => selected.has(row.id));
  const count = wholeFilter ? Math.min(total, 500) : selected.size;

  const toggle = (id: string, checked: boolean) => {
    setWholeFilter(false);
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const decide = (verdict: "approve" | "reject") =>
    startTransition(async () => {
      const result = await adminDecideProposals({
        ids: wholeFilter ? undefined : [...selected],
        filter: wholeFilter ? filter : undefined,
        verdict,
        reason: verdict === "reject" ? reason : undefined,
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      const { done, failed } = result.value;
      const verb = verdict === "approve" ? "publiée" : "refusée";
      toast.success(`${done} ${verb}${done > 1 ? "s" : ""}${failed ? ` · ${failed} non traitée${failed > 1 ? "s" : ""}` : ""}`);
      setSelected(new Set());
      setWholeFilter(false);
      setRejecting(false);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="min-w-full divide-y divide-border text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className="w-10 py-3 pl-4">
                <Checkbox
                  checked={allChecked}
                  onCheckedChange={(checked) => {
                    setWholeFilter(false);
                    setSelected(checked ? new Set(rows.map((row) => row.id)) : new Set());
                  }}
                  aria-label="Tout sélectionner sur cette page"
                />
              </th>
              {["Proposition", "Auteur", "Avis", "Âge", ""].map((head, index) => (
                <th key={index} className="px-4 py-3 text-left text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => {
              const checked = wholeFilter || selected.has(row.id);
              return (
                <tr key={row.id} className={cn("align-middle", checked && "bg-primary/5")}>
                  <td className="py-3 pl-4">
                    <Checkbox checked={checked} onCheckedChange={(value) => toggle(row.id, value === true)} aria-label={`Sélectionner ${row.title}`} />
                  </td>
                  <td className="max-w-xs px-4 py-3">
                    <p className="truncate font-medium">{row.title}</p>
                    <p className="text-xs text-muted-foreground">
                      <Badge variant="secondary" className="mr-1.5">
                        {row.kind}
                      </Badge>
                      {row.game}
                      {row.note && (
                        <span className={cn(row.urgent && "text-amber-700 dark:text-amber-400")}> · {row.note}</span>
                      )}
                    </p>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {row.author ? (
                      <Link href={row.author.href} className="hover:underline">
                        {row.author.name} · <RankLabel rank={row.author.rank} className="font-normal" />
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Compte supprimé</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Votes score={row.score} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-muted-foreground">{row.age}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant={row.urgent ? "default" : "outline"} asChild>
                      <Link href={row.reviewHref}>{row.urgent ? "Trancher" : "Relire"}</Link>
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {count > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border bg-secondary/40 px-3 py-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {wholeFilter ? (
                <>
                  Les {count} propositions du filtre
                  {total > 500 && " (les 500 plus anciennes)"} ·{" "}
                  <button type="button" className="text-primary hover:underline" onClick={() => setWholeFilter(false)}>
                    Revenir à la sélection
                  </button>
                </>
              ) : (
                <>
                  {count} sélectionnée{count > 1 ? "s" : ""} sur cette page
                  {total > rows.length && allChecked && (
                    <>
                      {" "}
                      ·{" "}
                      <button type="button" className="text-primary hover:underline" onClick={() => setWholeFilter(true)}>
                        Étendre aux {total} du filtre
                      </button>
                    </>
                  )}
                </>
              )}
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => decide("approve")} disabled={pending}>
                {pending && !rejecting && <Loader2 className="animate-spin" />}
                Publier
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => setRejecting((value) => !value)}
                disabled={pending}
              >
                Refuser…
              </Button>
            </span>
          </div>
          {rejecting && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-2">
              <label htmlFor="admin-reject-reason" className="text-muted-foreground">
                Motif
              </label>
              <select
                id="admin-reject-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value as RejectReason)}
                className="rounded-md border border-input bg-background px-2 py-1"
              >
                {CHOSEN_REJECT_REASONS.map((value) => (
                  <option key={value} value={value}>
                    {REJECT_REASON_LABELS_FR[value]}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="destructive" onClick={() => decide("reject")} disabled={pending}>
                {pending && <Loader2 className="animate-spin" />}
                Refuser {count > 1 ? `les ${count}` : ""}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

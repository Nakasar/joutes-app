"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ContributorRank } from "@/lib/contributions/reputation";
import { RANK_STYLES } from "@/lib/contributions/rank-styles";
import { FramedAvatar } from "./FramedAvatar";
import type { ProposalStatus } from "@/lib/contributions/proposals";
import { DECISION_THRESHOLD } from "@/lib/contributions/reputation";

/**
 * Les petites pièces communes aux écrans de contribution : le nom d'un rang
 * dans sa couleur, la pastille de statut, la jauge des avis, l'avatar cerclé
 * de son palier. Les couleurs des rangs reprennent les métaux des succès
 * (bronze, argent, or) ; elles sont écrites en clair parce que le cadre est un SVG.
 */

export { RANK_STYLES };

export function RankLabel({ rank, className }: { rank: ContributorRank; className?: string }) {
  const t = useTranslations("Contributions.ranks");
  return <span className={cn("font-medium", RANK_STYLES[rank].text, className)}>{t(rank)}</span>;
}

export { FramedAvatar };

const STATUS_STYLES: Record<ProposalStatus, string> = {
  pending: "border-primary/30 bg-primary/10 text-primary",
  changesRequested: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  published: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  rejected: "border-destructive/30 bg-destructive/10 text-destructive",
  reverted: "bg-muted text-muted-foreground",
  withdrawn: "bg-muted text-muted-foreground",
};

export function StatusPill({ status }: { status: ProposalStatus }) {
  const t = useTranslations("Contributions.status");
  return (
    <Badge variant="outline" className={cn("gap-1.5 font-medium", STATUS_STYLES[status])}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {t(status)}
    </Badge>
  );
}

/** Trois cases : vertes depuis la gauche pour les avis favorables, rouges depuis la droite pour les contraires. */
export function Votes({ score, className }: { score: { for: number; against: number }; className?: string }) {
  const t = useTranslations("Contributions.review");
  const cells = Array.from({ length: DECISION_THRESHOLD }, (_, index) => index);
  return (
    <span
      className={cn("inline-flex gap-0.5", className)}
      role="img"
      aria-label={t("votesLabel", { for: score.for, against: score.against, threshold: DECISION_THRESHOLD })}
    >
      {cells.map((index) => (
        <span
          key={index}
          className={cn(
            "h-1.5 w-3.5 rounded-sm bg-muted",
            index < score.for && "bg-emerald-500",
            index >= DECISION_THRESHOLD - score.against && "bg-destructive"
          )}
        />
      ))}
    </span>
  );
}

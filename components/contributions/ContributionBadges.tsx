"use client";

import { useTranslations } from "next-intl";
import { ProfileAvatar } from "@/components/users/ProfileAvatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ContributorRank } from "@/lib/contributions/reputation";
import type { ProposalStatus } from "@/lib/contributions/proposals";
import { DECISION_THRESHOLD } from "@/lib/contributions/reputation";

/**
 * Les petites pièces communes aux écrans de contribution : le nom d'un rang
 * dans sa couleur, la pastille de statut, la jauge des avis, l'avatar cerclé
 * de son palier. Les couleurs des rangs reprennent les métaux des succès
 * (bronze, argent, or) ; elles sont écrites en clair parce que le cadre est un SVG.
 */

export const RANK_STYLES: Record<ContributorRank, { text: string; ring: string }> = {
  page: { text: "text-muted-foreground", ring: "#7b8590" },
  squire: { text: "text-[#b06d36] dark:text-[#d99a62]", ring: "#b06d36" },
  knight: { text: "text-[#6d7a88] dark:text-[#b9c3ce]", ring: "#b9c3ce" },
  banneret: { text: "text-[#a77a12] dark:text-[#e8c053]", ring: "#e3b23c" },
  herald: { text: "text-[#2a9cc8] dark:text-[#5fd6f5]", ring: "#3cc6ef" },
  constable: { text: "text-[#a77a12] dark:text-[#e8c053]", ring: "#e3b23c" },
};

export function RankLabel({ rank, className }: { rank: ContributorRank; className?: string }) {
  const t = useTranslations("Contributions.ranks");
  return <span className={cn("font-medium", RANK_STYLES[rank].text, className)}>{t(rank)}</span>;
}

/** L'avatar d'un contributeur dans le cadre de son palier. */
export function FramedAvatar({
  rank,
  name,
  src,
  size,
}: {
  rank: ContributorRank;
  name: string;
  src?: string;
  size: number;
}) {
  const ring = RANK_STYLES[rank].ring;
  const pad = Math.max(4, Math.round(size / 9));
  const crowned = rank === "knight" || rank === "banneret" || rank === "herald" || rank === "constable";
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size + pad * 2, height: size + pad * 2 }}>
      <span className="absolute" style={{ inset: pad }}>
        <ProfileAvatar src={src} name={name} plan={null} size={size} className="ring-0 ring-offset-0" />
      </span>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden>
        <circle cx="50" cy="50" r="45.5" fill="none" stroke={ring} strokeWidth="4" />
        <circle cx="50" cy="50" r="48.6" fill="none" stroke={ring} strokeOpacity=".45" strokeWidth="1" />
        {crowned ? (
          <>
            <path d="M50 0 56 8 50 12 44 8z" fill={ring} />
            <path d="M3 50l6-4v8zM97 50l-6-4v8z" fill={ring} />
          </>
        ) : (
          <path d="M50 1l4 7h-8z" fill={ring} />
        )}
      </svg>
    </span>
  );
}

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

import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { encodeProposalCursor, type ProposalCursor } from "@/lib/contributions/proposals";

/**
 * Le pied d'une liste de propositions : « 21 à 40 sur 148 » et les deux pages
 * voisines. Les pages vont par curseur ; le décalage affiché voyage dans
 * l'adresse à côté (`n`), il ne sert qu'à l'affichage.
 */
export default async function ProposalPager({
  offset,
  shown,
  total,
  next,
  prev,
  href,
  pageSize,
  compact = false,
}: {
  offset: number;
  shown: number;
  total: number;
  next: ProposalCursor | null;
  prev: ProposalCursor | null;
  /** L'adresse d'une page, à partir de ses paramètres de pagination. */
  href: (page: { after?: string; before?: string; n?: number }) => string;
  pageSize: number;
  compact?: boolean;
}) {
  const t = await getTranslations("Contributions.pager");
  if (total === 0) return null;
  const from = shown === 0 ? 0 : offset + 1;
  const to = offset + shown;
  const page = Math.floor(offset / pageSize) + 1;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const prevHref = prev ? href(offset - pageSize > 0 ? { before: encodeProposalCursor(prev), n: offset - pageSize } : {}) : null;
  const nextHref = next ? href({ after: encodeProposalCursor(next), n: offset + pageSize }) : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground tabular-nums">{t("range", { from, to, total })}</span>
      <div className="flex items-center gap-2">
        {prevHref ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={prevHref} scroll={false}>
              <ChevronLeft />
              {!compact && t("previous")}
              {compact && <span className="sr-only">{t("previous")}</span>}
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            <ChevronLeft />
            {!compact && t("previous")}
            {compact && <span className="sr-only">{t("previous")}</span>}
          </Button>
        )}
        {!compact && <span className="text-muted-foreground tabular-nums">{t("page", { page, pages })}</span>}
        {nextHref ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={nextHref} scroll={false}>
              {!compact && t("next")}
              {compact && <span className="sr-only">{t("next")}</span>}
              <ChevronRight />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            {!compact && t("next")}
            {compact && <span className="sr-only">{t("next")}</span>}
            <ChevronRight />
          </Button>
        )}
      </div>
    </div>
  );
}

/** Une puce de filtre, en lien : le filtre vit dans l'adresse. */
export function FilterChip({
  href,
  active,
  label,
  count,
}: {
  href: string;
  active: boolean;
  label: string;
  count?: number;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] transition-colors " +
        (active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent/50")
      }
    >
      {label}
      {count !== undefined && (
        <span className={"font-mono text-[11px] " + (active ? "opacity-80" : "text-muted-foreground")}>{count}</span>
      )}
    </Link>
  );
}

import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

/**
 * Le pied d'une liste du quiz du jour : « 21 à 40 sur 148 » et les deux pages
 * voisines, par curseur (comme les contributions). Le décalage affiché voyage
 * dans l'adresse (`n`) ; il ne sert qu'à l'affichage.
 */
export default async function CursorPager({
  offset,
  shown,
  total,
  next,
  prev,
  href,
  pageSize,
}: {
  offset: number;
  shown: number;
  total: number;
  next: string | null;
  prev: string | null;
  href: (page: { after?: string; before?: string; n?: number }) => string;
  pageSize: number;
}) {
  const t = await getTranslations("Contributions.pager");
  if (total === 0) return null;
  const from = shown === 0 ? 0 : offset + 1;
  const to = offset + shown;
  const page = Math.floor(offset / pageSize) + 1;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const prevHref = prev ? href(offset - pageSize > 0 ? { before: prev, n: offset - pageSize } : {}) : null;
  const nextHref = next ? href({ after: next, n: offset + pageSize }) : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground tabular-nums">{t("range", { from, to, total })}</span>
      <div className="flex flex-wrap items-center gap-2">
        {prevHref ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={prevHref} scroll={false}>
              <ChevronLeft />
              {t("previous")}
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            <ChevronLeft />
            {t("previous")}
          </Button>
        )}
        <span className="text-muted-foreground tabular-nums">{t("page", { page, pages })}</span>
        {nextHref ? (
          <Button variant="outline" size="sm" asChild>
            <Link href={nextHref} scroll={false}>
              {t("next")}
              <ChevronRight />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            {t("next")}
            <ChevronRight />
          </Button>
        )}
      </div>
    </div>
  );
}

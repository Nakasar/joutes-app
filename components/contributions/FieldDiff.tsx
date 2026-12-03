"use client";

import { useTranslations } from "next-intl";
import { attributeKeyOf, type FieldValue, type ProposalChanges } from "@/lib/contributions/proposals";
import { cn } from "@/lib/utils";
import { localeLabels, type Locale } from "@/i18n/config";

/** Le libellé d'un champ de fiche : traduit s'il est connu, sinon sa clé telle quelle. */
export function useFieldLabel() {
  const t = useTranslations("Contributions.fields");
  return (path: string) => {
    const key = attributeKeyOf(path) ?? path;
    return t.has(key) ? t(key) : key.charAt(0).toUpperCase() + key.slice(1);
  };
}

function FieldValueView({ path, value }: { path: string; value: FieldValue | null }) {
  const t = useTranslations("Contributions");
  if (value === null) return <i className="text-muted-foreground">{t("diff.empty")}</i>;
  if (path === "image" && typeof value === "string") {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- adresse proposée, hors des hôtes de next/image
      <img src={value} alt="" className="max-h-28 rounded border object-contain" />
    );
  }
  if (path === "kind" && typeof value === "string") {
    return <>{t.has(`kinds.${value}`) ? t(`kinds.${value}`) : value}</>;
  }
  if (path === "errataType" && typeof value === "string") {
    return <>{t.has(`errataTypes.${value}`) ? t(`errataTypes.${value}`) : value}</>;
  }
  if (path === "originalLang" && typeof value === "string") {
    return <>{localeLabels[value as Locale] ?? value}</>;
  }
  if ((path === "text" || path === "details") && typeof value === "string") {
    return <span className="whitespace-pre-wrap">{value}</span>;
  }
  if (Array.isArray(value)) return <>{value.join(", ")}</>;
  if (typeof value === "boolean") return <>{t("diff.yes")}</>;
  return <>{String(value)}</>;
}

/**
 * Les changements d'une proposition, champ par champ : la valeur actuelle de
 * la fiche (barrée) et la valeur proposée. `current` signale un conflit : la
 * fiche a changé depuis la proposition.
 */
export default function FieldDiff({
  changes,
  conflicts = [],
  create = false,
}: {
  changes: ProposalChanges;
  conflicts?: string[];
  /** Une création : pas de colonne « actuellement ». */
  create?: boolean;
}) {
  const t = useTranslations("Contributions.diff");
  const label = useFieldLabel();
  const grid = create ? "grid-cols-[88px_1fr] sm:grid-cols-[150px_1fr]" : "grid-cols-[88px_1fr_1fr] sm:grid-cols-[150px_1fr_1fr]";

  return (
    <div className="overflow-hidden rounded-lg border text-sm">
      <div className={cn("grid bg-muted/50 font-mono text-[11px] tracking-[0.06em] text-muted-foreground uppercase", grid)}>
        <span className="px-3 py-2">{t("field")}</span>
        {!create && <span className="px-3 py-2">{t("current")}</span>}
        <span className="px-3 py-2">{create ? t("value") : t("proposed")}</span>
      </div>
      {Object.entries(changes).map(([path, change]) => (
        <div key={path} className={cn("grid border-t", grid)}>
          <span className="bg-muted/30 px-3 py-2 break-words text-muted-foreground">{label(path)}</span>
          {!create && (
            <span className="min-w-0 bg-destructive/[0.07] px-3 py-2 break-words">
              {change.before === null ? (
                <FieldValueView path={path} value={null} />
              ) : (
                <s className="decoration-destructive/60">
                  <FieldValueView path={path} value={change.before} />
                </s>
              )}
              {conflicts.includes(path) && (
                <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">{t("conflict")}</span>
              )}
            </span>
          )}
          <span className={cn("min-w-0 bg-emerald-500/[0.08] px-3 py-2 break-words", path.endsWith("isbn") || path.endsWith("ean") ? "font-mono text-xs leading-5" : "")}>
            <FieldValueView path={path} value={change.after} />
          </span>
        </div>
      ))}
    </div>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { CharacterSummary } from "@/lib/types/Character";
import { Portrait } from "./CreateCharacterDialog";
import { colorClasses } from "./api";

/** Une fiche dans une liste : portrait, nom, sous-titre, jauge principale, rattachement. */
export function CharacterCard({ character, href }: { character: CharacterSummary; href: string }) {
  const t = useTranslations("Characters.list");
  const gauge = character.gauge;
  const colors = colorClasses(gauge?.color, gauge?.inverted ? "amber" : "green");
  return (
    <Link href={href} className="group flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 transition hover:border-primary/50">
      <div className="flex items-start gap-3">
        <Portrait src={character.portrait} name={character.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold group-hover:text-primary">{character.name || t("unnamed")}</p>
          {character.subtitle && <p className="truncate text-sm text-muted-foreground">{character.subtitle}</p>}
        </div>
      </div>
      {gauge && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted-foreground">
            <span>{gauge.label}</span>
            <span className="tabular-nums">
              {gauge.current}
              {gauge.max !== null && ` / ${gauge.max}`}
            </span>
          </div>
          {gauge.max ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", colors.bar)} style={{ width: `${Math.max(0, Math.min(100, (gauge.current / gauge.max) * 100))}%` }} />
            </div>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Badge variant="outline">{character.templateName}</Badge>
        {character.campaignName ? (
          <Badge variant="secondary">{character.campaignName}</Badge>
        ) : character.playGroupName ? (
          <Badge variant="secondary">{character.playGroupName}</Badge>
        ) : null}
        {character.pregen && <Badge variant="outline">{t("pregen")}</Badge>}
        {character.ownerName && <Badge variant="outline">{character.ownerName}</Badge>}
      </div>
    </Link>
  );
}


"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Eye, EyeOff, Lock, Star, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatRange, hasEditorInfo, type EditorInfo } from "@/lib/products/editor-info";
import type { CommunityStats } from "@/lib/products/tracking";
import { formatPlayDuration } from "@/lib/products/play-format";
import RichText from "@/components/rich-text/RichText";

/**
 * « À propos » d'un livre de jeu de rôle (issue #457) : ce que dit l'éditeur,
 * puis ce qu'en disent les joueurs de Joutes. Visible connecté ou non.
 *
 * Le résumé pour le MJ révèle l'intrigue : il reste plié derrière « Afficher ».
 */
export default function ProductAbout({
  info,
  community,
  adventure,
  showScenarios,
}: {
  info: EditorInfo;
  community: CommunityStats | null;
  adventure: boolean;
  /** Lister les scénarios d'un recueil ici : sans compte, le suivi ne les montre pas. */
  showScenarios: boolean;
}) {
  const t = useTranslations("Collection.products");
  const locale = useLocale();
  const [revealed, setRevealed] = useState(false);

  const durations = [
    info.sessions ? t("about.sessions", { range: formatRange(info.sessions, locale), max: info.sessions.max ?? info.sessions.min }) : null,
    info.hours ? t("about.hours", { range: formatRange(info.hours, locale) }) : null,
  ].filter(Boolean);

  const chips: [string, string][] = [
    ...(durations.length > 0 ? [[t("about.duration"), durations.join(" · ")] as [string, string]] : []),
    ...(info.players ? [[t("about.players"), formatRange(info.players, locale)] as [string, string]] : []),
    ...(info.level ? [[t("about.level"), info.level] as [string, string]] : []),
    ...(info.era ? [[t("about.era"), info.era] as [string, string]] : []),
    ...(info.themes.length > 0 ? [[t("about.themes"), info.themes.join(" · ")] as [string, string]] : []),
  ];

  const hasCommunity = community !== null && community.members > 0;
  if (!hasEditorInfo(info) && !hasCommunity && !(showScenarios && info.scenarios.length > 0)) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      {info.summary ? <RichText markdown={info.summary} inheritColor className="leading-relaxed" /> : null}

      {chips.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {chips.map(([label, value]) => (
            <span key={label} className="inline-flex items-center gap-1.5 rounded-md border bg-secondary/60 px-2 py-0.5 text-xs">
              <span className="text-muted-foreground">{label}</span>
              <span>{value}</span>
            </span>
          ))}
        </div>
      ) : null}

      {showScenarios && info.scenarios.length > 0 ? (
        <div className="text-sm">
          <span className="text-muted-foreground">{t("about.scenarios", { count: info.scenarios.length })}</span>{" "}
          {info.scenarios.join(" · ")}
        </div>
      ) : null}

      {info.gmSummary ? (
        <div className="rounded-lg border border-dashed p-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Lock className="size-3.5" />
              {t("about.gmSummary")}
            </span>
            <Button variant="outline" size="sm" onClick={() => setRevealed((open) => !open)} aria-expanded={revealed}>
              {revealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              {revealed ? t("about.hide") : t("about.reveal")}
            </Button>
          </div>
          {revealed ? <RichText markdown={info.gmSummary} inheritColor className="mt-2 leading-relaxed" /> : null}
        </div>
      ) : null}

      {hasCommunity && community ? <CommunityLine community={community} adventure={adventure} /> : null}
    </div>
  );
}

/**
 * « Sur Joutes » : combien de membres l'ont joué, la durée constatée, l'avis
 * moyen. Rien de personnel : ni noms, ni groupes.
 */
export function CommunityLine({ community, adventure }: { community: CommunityStats; adventure: boolean }) {
  const t = useTranslations("Collection.products");
  const locale = useLocale();
  const number = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);

  const duration = [
    community.sessions !== undefined ? t("community.sessions", { count: Math.round(community.sessions * 10) / 10, value: number(community.sessions) }) : null,
    community.minutes !== undefined ? formatPlayDuration(community.minutes, locale) : null,
  ].filter(Boolean);
  const perSession =
    community.sessions && community.minutes ? formatPlayDuration(community.minutes / community.sessions, locale) : null;

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-semibold text-primary">{t("community.title")}</span>
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5 text-muted-foreground" />
          {t(adventure ? "community.playedBy" : "community.readBy", { count: community.members })}
        </span>
        {community.gms > 0 ? (
          <span className="text-muted-foreground">{t("community.gms", { count: community.gms })}</span>
        ) : null}
      </div>
      {duration.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>{t("community.average", { duration: duration.join(" · ") })}</span>
          <span className="text-xs text-muted-foreground">
            {perSession ? `${t("community.perSession", { duration: perSession })} · ` : ""}
            {t("community.basedOn", { count: community.plays })}
          </span>
        </div>
      ) : null}
      {community.rating !== undefined ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Stars value={community.rating} />
          <span className="tabular-nums">{number(community.rating)}</span>
          <span className="text-xs text-muted-foreground">{t("community.reviews", { count: community.reviews })}</span>
          {community.tags.map(({ tag, count }) => (
            <span key={tag} className="rounded-full border px-2 text-xs">
              {t(`review.tags.${tag}`)} <span className="text-muted-foreground tabular-nums">({count})</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Cinq étoiles, pleines jusqu'à la note arrondie à l'étoile près. */
export function Stars({ value, className = "size-3.5" }: { value: number; className?: string }) {
  const rounded = Math.round(value);
  return (
    <span className="inline-flex items-center" aria-hidden>
      {[1, 2, 3, 4, 5].map((index) => (
        <Star
          key={index}
          className={`${className} ${index <= rounded ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"}`}
        />
      ))}
    </span>
  );
}

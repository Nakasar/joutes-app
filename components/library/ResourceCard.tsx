"use client";

import { useTranslations } from "next-intl";
import { Download, FileText, Heart, Lock, Star } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { averageRating, type LibraryResource } from "@/lib/library/model";
import { cn } from "@/lib/utils";
import { KIND_ICONS } from "./kind-icons";
import { playFacts } from "./play-facts";

/**
 * Une ressource dans une liste : de quoi trancher sans l'ouvrir. Le type et le
 * jeu en tête, le résumé, la table (joueurs, séances), puis ce qu'en pense la
 * communauté (note, favoris, téléchargements).
 */
export function ResourceCard({
  resource,
  compact = false,
  showVisibility = false,
}: {
  resource: LibraryResource;
  compact?: boolean;
  /** Dans « Mes ressources » : la visibilité et l'état de relecture comptent. */
  showVisibility?: boolean;
}) {
  const t = useTranslations("Library");
  const Icon = KIND_ICONS[resource.kind];
  const rating = averageRating(resource.stats);
  const facts = playFacts(resource.play, t);
  const table = [facts.players, facts.sessions ?? facts.hours].filter(Boolean);

  return (
    <Link
      href={`/library/${resource.id}`}
      className={cn(
        "group flex flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50",
        compact && "p-3"
      )}
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
          <Icon className="size-3.5" />
          {t(`kinds.${resource.kind}`)}
        </span>
        {resource.game ? <span className="truncate">{resource.game.name}</span> : null}
        <span className="ml-auto shrink-0 uppercase">{resource.language}</span>
      </div>

      <div className="flex gap-3">
        {resource.coverUrl && !compact ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={resource.coverUrl}
            alt=""
            className="size-16 shrink-0 rounded-md border object-cover"
            loading="lazy"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 font-semibold leading-snug group-hover:text-primary">{resource.title}</h3>
          {resource.author ? (
            <p className="truncate text-xs text-muted-foreground">{t("card.by", { name: resource.author.name })}</p>
          ) : null}
        </div>
      </div>

      {resource.summary && !compact ? (
        <p className="line-clamp-3 text-sm text-muted-foreground">{resource.summary}</p>
      ) : null}

      {table.length > 0 || resource.play?.themes?.length ? (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {table.map((fact) => (
            <span key={fact} className="rounded-full border px-2 py-0.5">
              {fact}
            </span>
          ))}
          {(resource.play?.themes ?? []).slice(0, compact ? 1 : 3).map((theme) => (
            <span key={theme} className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
              {theme}
            </span>
          ))}
        </div>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
        {rating !== undefined ? (
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Star className="size-3.5 fill-amber-400 text-amber-400" />
            {rating.toFixed(1)}
            <span className="font-normal text-muted-foreground">({resource.stats.reviewCount})</span>
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1">
          <Heart className="size-3.5" />
          {resource.stats.favorites}
        </span>
        {resource.files.length > 0 ? (
          <>
            <span className="inline-flex items-center gap-1">
              <FileText className="size-3.5" />
              {resource.files.length}
            </span>
            <span className="inline-flex items-center gap-1">
              <Download className="size-3.5" />
              {resource.stats.downloads}
            </span>
          </>
        ) : null}
        {showVisibility ? (
          <span className="ml-auto inline-flex items-center gap-1">
            {resource.visibility === "private" ? <Lock className="size-3" /> : null}
            {resource.status !== "published"
              ? t(`status.${resource.status}`)
              : t(`visibility.${resource.visibility}`)}
          </span>
        ) : null}
      </div>
    </Link>
  );
}

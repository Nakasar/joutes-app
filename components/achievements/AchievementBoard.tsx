"use client";

import { useMemo, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Crosshair, Lock, Shield } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Board, BoardEntry } from "@/lib/achievements/board";
import { ACHIEVEMENT_FAMILY_KEYS, ACHIEVEMENT_RANKS, type AchievementFamily } from "@/lib/achievements/model";
import { cn } from "@/lib/utils";
import { Medal, RANK_TEXT_CLASS } from "./Medal";

/**
 * Le tableau des succès : la Renommée, les médailles par rang, ce qui est à
 * portée de main, puis toutes les médailles par famille. La fiche d'un succès
 * s'ouvre au clic.
 *
 * Le même composant sert l'onglet du compte (`owner` : tout, secrets et
 * progression compris) et l'onglet d'un profil (`visitor` : ce qui est gagné).
 */

type Filter = "all" | "won" | "toWin";

export function useAchievementFormat() {
  const locale = useLocale();
  const t = useTranslations("Achievements");
  return useMemo(() => {
    const number = new Intl.NumberFormat(locale);
    const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
    const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" });
    return {
      number: (value: number) => number.format(value),
      date: (iso: string) => date.format(new Date(iso)),
      dayMonth: (month: number, day: number) => dayMonth.format(new Date(Date.UTC(2001, month - 1, day))),
      percent: (share: number) =>
        new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: share > 0 && share < 0.01 ? 1 : 0 }).format(share),
      // Pas d'unité devant un seuil de 1 : « 1 decks » ne s'écrit dans aucune langue.
      unit: (entry: BoardEntry, target?: number) => {
        if (target !== undefined && target <= 1) return "";
        const key = `units.${unitKey(entry)}`;
        return entry.metric && t.has(key) ? t(key) : entry.unit ?? "";
      },
    };
  }, [locale, t]);
}

/** La clé de traduction de l'unité : la mesure, points remplacés (next-intl lit les points comme des niveaux). */
function unitKey(entry: BoardEntry): string {
  return (entry.metric ?? "").replace(/\./g, "_");
}

export function AchievementBoard({
  board,
  viewer,
  showcase,
}: {
  board: Board;
  viewer: "owner" | "visitor";
  /** Le choix de la vitrine, pour le joueur lui-même. */
  showcase?: { chosen: string[]; save: (ids: string[]) => Promise<{ ok: boolean }> };
}) {
  const t = useTranslations("Achievements");
  const format = useAchievementFormat();
  const [filter, setFilter] = useState<Filter>("all");
  const [family, setFamily] = useState<AchievementFamily | "all">("all");
  const [open, setOpen] = useState<BoardEntry | null>(null);
  const [choosing, setChoosing] = useState(false);

  const families = ACHIEVEMENT_FAMILY_KEYS.filter((key) => board.entries.some((entry) => entry.family === key));
  const shown = board.entries.filter(
    (entry) =>
      (family === "all" || entry.family === family) &&
      (filter === "all" || (filter === "won" ? entry.topRank !== null : entry.topRank === null)),
  );
  const groups = families
    .map((key) => ({ key, entries: shown.filter((entry) => entry.family === key) }))
    .filter((group) => group.entries.length > 0);

  return (
    <div className="flex flex-col gap-8">
      <section className="grid gap-4 rounded-[10px] border bg-card p-5 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">{t("renown")}</span>
          <span className="text-3xl leading-none font-bold tabular-nums">{format.number(board.renown)}</span>
          <p className="max-w-prose text-[13px] text-muted-foreground">{t("renownHint")}</p>
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[...ACHIEVEMENT_RANKS].reverse().map((rank) => (
            <li key={rank} className="flex items-center gap-2">
              <Medal rank={rank} color="#3c4656" emblem="star" size={30} />
              <span className="flex flex-col leading-tight">
                <b className="tabular-nums">{format.number(board.rankCounts[rank])}</b>
                <small className="text-[11px] text-muted-foreground lowercase">{t(`ranks.${rank}`)}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {viewer === "owner" && board.nearby.length > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold">
            <Crosshair className="size-4" aria-hidden />
            {t("nearby")}
          </h3>
          <ul className="grid gap-3 md:grid-cols-3">
            {board.nearby.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => setOpen(entry)}
                  className="flex w-full items-center gap-3.5 rounded-[10px] border bg-card p-3.5 text-left transition-colors hover:bg-accent/40"
                >
                  <Medal rank={entry.progress!.rank} color={entry.color} emblem={entry.emblem} iconImage={entry.iconImage} icon={entry.icon} size={46} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="truncate text-[14px] font-medium">
                      {t("nextRank", {
                        name: entry.name,
                        rank: entry.progress!.scopeLabel ?? t(`ranks.${entry.progress!.rank}`).toLowerCase(),
                      })}
                    </span>
                    <ProgressBar value={entry.progress!.value ?? 0} target={entry.progress!.target} />
                    <span className="flex justify-between font-mono text-[11px] text-muted-foreground">
                      <span>
                        {t("progress", {
                          value: format.number(entry.progress!.value ?? 0),
                          target: format.number(entry.progress!.target),
                          unit: format.unit(entry, entry.progress!.target),
                        })}
                      </span>
                      <span className={RANK_TEXT_CLASS[entry.progress!.rank]}>{t("points", { points: entry.progress!.points })}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold">
            <Shield className="size-4" aria-hidden />
            {t("medals")}
            <span className="font-mono text-[12px] font-normal text-muted-foreground">
              {t("medalsCount", { unlocked: board.unlocked, total: board.total })}
            </span>
          </h3>
          {showcase && (
            <Button variant="outline" size="sm" onClick={() => setChoosing(true)}>
              {t("showcase.choose")}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {viewer === "owner" &&
            (["all", "won", "toWin"] as const).map((key) => (
              <Chip key={key} active={filter === key} onClick={() => setFilter(key)}>
                {t(key === "all" ? "filterAll" : key === "won" ? "filterWon" : "filterToWin")}
              </Chip>
            ))}
          {viewer === "owner" && <span className="mx-1 w-px self-stretch bg-border" aria-hidden />}
          <Chip active={family === "all"} onClick={() => setFamily("all")}>
            {t("allFamilies")}
          </Chip>
          {families.map((key) => (
            <Chip key={key} active={family === key} onClick={() => setFamily(key)}>
              {t(`families.${key}`)}
            </Chip>
          ))}
        </div>

        {board.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("emptyFilter")}</p>
        ) : (
          groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-2.5">
              <h4 className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">{t(`families.${group.key}`)}</h4>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {group.entries.map((entry) => (
                  <li key={entry.id}>
                    <MedalCard entry={entry} onOpen={() => setOpen(entry)} />
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      <AchievementSheet entry={open} onClose={() => setOpen(null)} />
      {showcase && (
        <ShowcaseChooser
          open={choosing}
          onClose={() => setChoosing(false)}
          entries={board.entries.filter((entry) => entry.topRank !== null && !entry.secret)}
          chosen={showcase.chosen}
          save={showcase.save}
        />
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3 py-1 text-[13px] transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent/50",
      )}
    >
      {children}
    </button>
  );
}

function ProgressBar({ value, target, className }: { value: number; target: number; className?: string }) {
  const percent = target > 0 ? Math.max(0, Math.min(100, Math.round((value / target) * 100))) : 0;
  return (
    <div
      className={cn("h-1 w-full overflow-hidden rounded-full bg-muted", className)}
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** La ligne sous le nom d'une médaille : rang et rareté, progression, ou saison. */
function useCaption(entry: BoardEntry): string {
  const t = useTranslations("Achievements");
  const format = useAchievementFormat();
  if (entry.secret) return t("secretHint");
  if (entry.topRank) {
    const rank = t(`ranks.${entry.topRank}`);
    if (entry.season && entry.scopes[0]) return `${t("seasonYear", { year: entry.scopes[0].label })}${entry.rarity !== null ? ` · ${format.percent(entry.rarity)}` : ""}`;
    return entry.rarity !== null ? `${rank} · ${format.percent(entry.rarity)}` : rank;
  }
  if (entry.retired) return t("retired");
  const progress = entry.progress;
  const parts: string[] = [];
  if (progress) {
    parts.push(
      progress.value !== undefined
        ? t("progress", { value: format.number(progress.value), target: format.number(progress.target), unit: format.unit(entry, progress.target) })
        : t("goal", { target: format.number(progress.target), unit: format.unit(entry, progress.target) }),
    );
  }
  if (entry.season?.endsAt) parts.push(t("until", { date: format.date(entry.season.endsAt) }));
  if (parts.length === 0) return t(`ranks.${entry.tiers[0]?.rank ?? "bronze"}`);
  return parts.join(" · ");
}

function MedalCard({ entry, onOpen }: { entry: BoardEntry; onOpen: () => void }) {
  const t = useTranslations("Achievements");
  const caption = useCaption(entry);
  const locked = entry.topRank === null;
  const showBar = entry.progress && entry.progress.value !== undefined;
  const repeat = entry.scopes.length;

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={entry.secret}
      className="relative flex h-full w-full flex-col items-center gap-1.5 rounded-[10px] border bg-card px-2.5 pt-3.5 pb-3 text-center transition-colors enabled:hover:bg-accent/40"
    >
      {repeat > 1 && (
        <span className="absolute top-2 right-2 rounded-full bg-secondary px-1.5 font-mono text-[10.5px]">
          {t("times", { count: repeat })}
        </span>
      )}
      <Medal
        rank={entry.topRank}
        color={entry.color}
        emblem={entry.emblem}
        iconImage={entry.iconImage}
        icon={entry.icon}
        secret={entry.secret}
        size={58}
      />
      <span className={cn("text-[13px] leading-tight font-semibold", locked && "text-muted-foreground")}>
        {entry.secret ? t("secret") : entry.name}
      </span>
      <span
        className={cn(
          "font-mono text-[10.5px] tracking-[0.02em] uppercase",
          entry.topRank ? RANK_TEXT_CLASS[entry.topRank] : "text-muted-foreground",
        )}
      >
        {caption}
      </span>
      {showBar && <ProgressBar value={entry.progress!.value!} target={entry.progress!.target} className="mt-0.5" />}
    </button>
  );
}

export function AchievementSheet({ entry, onClose }: { entry: BoardEntry | null; onClose: () => void }) {
  const t = useTranslations("Achievements");
  const format = useAchievementFormat();

  return (
    <Dialog open={entry !== null} onOpenChange={(value) => !value && onClose()}>
      {entry && (
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-4">
              <Medal
                rank={entry.topRank}
                color={entry.color}
                emblem={entry.emblem}
                iconImage={entry.iconImage}
                icon={entry.icon}
                size={72}
              />
              <div className="flex min-w-0 flex-col gap-1 text-left">
                <span className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
                  {t(`families.${entry.family}`)}
                  {entry.topRank && ` · ${t(`ranks.${entry.topRank}`)}`}
                </span>
                <DialogTitle className="text-xl">{entry.name}</DialogTitle>
                <DialogDescription className="text-pretty">{entry.description}</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {entry.season && (
            <p className="text-[13px] text-muted-foreground">
              {t("seasonEvery", {
                from: format.dayMonth(entry.season.month, entry.season.fromDay),
                to: format.dayMonth(entry.season.month, entry.season.toDay),
              })}
              {entry.season.endsAt && ` · ${t("until", { date: format.date(entry.season.endsAt) })}`}
            </p>
          )}
          {entry.retired && <p className="text-[13px] text-muted-foreground">{t("retired")}</p>}

          <div className="flex flex-col gap-2">
            <h4 className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">{t("tiers")}</h4>
            <ul className="flex flex-col gap-2">
              {entry.tiers.map((tier) => (
                <li key={tier.rank} className={cn("flex items-center gap-3 rounded-lg border p-2.5", !tier.won && "opacity-70")}>
                  <Medal rank={tier.won ? tier.rank : null} color={entry.color} emblem={entry.emblem} iconImage={entry.iconImage} icon={entry.icon} size={30} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[14px] font-medium">
                      {tier.threshold !== undefined && !entry.repeatable
                        ? t("tierLine", { rank: t(`ranks.${tier.rank}`), threshold: format.number(tier.threshold), unit: format.unit(entry, tier.threshold) })
                        : t(`ranks.${tier.rank}`)}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      {tier.won ? (tier.unlockedAt ? t("wonOn", { date: format.date(tier.unlockedAt) }) : t("filterWon")) : t("toWin")}
                      {tier.rarity !== null && ` · ${t("rarity", { percent: format.percent(tier.rarity) })}`}
                    </span>
                  </div>
                  <span className={cn("font-mono text-[13px]", RANK_TEXT_CLASS[tier.rank])}>{t("points", { points: tier.points })}</span>
                  {tier.won ? <Check className="size-4 text-primary" aria-hidden /> : <Lock className="size-4 text-muted-foreground" aria-hidden />}
                </li>
              ))}
            </ul>
            {entry.mode === "manual" && <p className="text-[12px] text-muted-foreground">{t("manual")}</p>}
          </div>

          {entry.progress && (
            <div className="flex flex-col gap-1.5">
              <ProgressBar value={entry.progress.value ?? 0} target={entry.progress.target} />
              <span className="font-mono text-[12px] text-muted-foreground">
                {entry.progress.scopeLabel && `${entry.progress.scopeLabel} · `}
                {entry.progress.value !== undefined
                  ? t("progress", { value: format.number(entry.progress.value), target: format.number(entry.progress.target), unit: format.unit(entry, entry.progress.target) })
                  : t("goal", { target: format.number(entry.progress.target), unit: format.unit(entry, entry.progress.target) })}
              </span>
            </div>
          )}

          {entry.scopes.length > 0 && (
            <div className="flex flex-col gap-2">
              <h4 className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">{t("scopes")}</h4>
              <ul className="flex flex-col divide-y rounded-lg border">
                {entry.scopes.map((scope) => (
                  <li key={scope.scope} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                    <span className="truncate">{scope.label}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {scope.unlockedAt ? format.date(scope.unlockedAt) : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function ShowcaseChooser({
  open,
  onClose,
  entries,
  chosen,
  save,
}: {
  open: boolean;
  onClose: () => void;
  entries: BoardEntry[];
  chosen: string[];
  save: (ids: string[]) => Promise<{ ok: boolean }>;
}) {
  const t = useTranslations("Achievements");
  const [picked, setPicked] = useState<string[]>(chosen);
  const [pending, startTransition] = useTransition();

  const toggle = (id: string) =>
    setPicked((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : current.length >= 3 ? current : [...current, id],
    );

  const submit = (ids: string[]) =>
    startTransition(async () => {
      const result = await save(ids).catch(() => ({ ok: false }));
      if (result.ok) {
        toast.success(t("showcase.saved"));
        onClose();
      } else {
        toast.error(t("showcase.failed"));
      }
    });

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("showcase.title")}</DialogTitle>
          <DialogDescription>{t("showcase.hint")}</DialogDescription>
        </DialogHeader>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {entries.map((entry) => {
              const selected = picked.includes(entry.id);
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggle(entry.id)}
                    className={cn(
                      "relative flex w-full flex-col items-center gap-1.5 rounded-[10px] border bg-card p-3 text-center",
                      selected && "border-primary ring-1 ring-primary ring-inset",
                    )}
                  >
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-primary font-mono text-[11px] text-primary-foreground">
                        {picked.indexOf(entry.id) + 1}
                      </span>
                    )}
                    <Medal rank={entry.topRank} color={entry.color} emblem={entry.emblem} iconImage={entry.iconImage} icon={entry.icon} size={48} />
                    <span className="text-[12px] leading-tight font-medium">{entry.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="font-mono text-[12px] text-muted-foreground">{t("showcase.count", { count: picked.length })}</span>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={pending} onClick={() => submit([])}>
              {t("showcase.rarest")}
            </Button>
            <Button disabled={pending} onClick={() => submit(picked)}>
              {t("showcase.save")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


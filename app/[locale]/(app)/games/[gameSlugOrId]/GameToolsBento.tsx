"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { TOOL_ICONS } from "@/components/games/tool-icons";
import type { GameToolKey } from "@/lib/games/nav-menu";
import { cn } from "@/lib/utils";

export type GameToolCategory = "play" | "build" | "compete" | "learn";

export type GameToolTone =
  | "accent"
  | "sky"
  | "indigo"
  | "blue"
  | "cyan"
  | "orange"
  | "teal"
  | "emerald"
  | "amber"
  | "purple"
  | "pink";

export type GameToolBentoItem = {
  key: GameToolKey;
  href: string;
  title: string;
  description: string;
  category: GameToolCategory;
  tone: GameToolTone;
  spotlight?: boolean;
  badge?: string;
};

type GameToolsBentoProps = {
  eyebrow: string;
  heading: string;
  items: GameToolBentoItem[];
  categoryLabels: Record<"all" | GameToolCategory, string>;
  developersLink?: {
    href: string;
    badge: string;
    title: string;
    description: string;
    cta: string;
  };
};

const TONE_ICON_STYLES: Record<GameToolTone, string> = {
  accent: "bg-[var(--game-accent-14)] border-[var(--game-accent-28)] text-[var(--game-accent-text)]",
  sky: "bg-sky-500/15 border-sky-400/30 text-sky-300",
  indigo: "bg-indigo-500/15 border-indigo-400/25 text-indigo-300",
  blue: "bg-blue-500/15 border-blue-400/25 text-blue-300",
  cyan: "bg-cyan-500/15 border-cyan-400/25 text-cyan-300",
  orange: "bg-orange-500/15 border-orange-400/25 text-orange-300",
  teal: "bg-teal-500/15 border-teal-400/25 text-teal-300",
  emerald: "bg-emerald-500/15 border-emerald-400/25 text-emerald-300",
  amber: "bg-amber-500/15 border-amber-400/25 text-amber-300",
  purple: "bg-purple-500/15 border-purple-400/25 text-purple-300",
  pink: "bg-pink-500/15 border-pink-400/25 text-pink-300",
};

const CATEGORY_ORDER: GameToolCategory[] = ["play", "build", "compete", "learn"];

export function GameToolsBento({
  eyebrow,
  heading,
  items,
  categoryLabels,
  developersLink,
}: GameToolsBentoProps) {
  const [activeCategory, setActiveCategory] = useState<"all" | GameToolCategory>("all");

  if (items.length === 0 && !developersLink) {
    return null;
  }

  const availableCategories = CATEGORY_ORDER.filter((cat) =>
    items.some((item) => item.category === cat),
  );
  const showFilters = items.length >= 5 && availableCategories.length >= 2;
  const filteredItems =
    activeCategory === "all" ? items : items.filter((item) => item.category === activeCategory);

  const useSpotlights = items.length >= 5;
  const spotlightItems = useSpotlights
    ? filteredItems.filter((item) => item.spotlight)
    : [];
  const regularItems = useSpotlights
    ? filteredItems.filter((item) => !item.spotlight)
    : filteredItems;

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-[var(--game-accent-text)]">
            {eyebrow}
          </p>
          <h2 id="outils" className="scroll-mt-24 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {heading}
          </h2>
        </div>

        {showFilters && (
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={heading}>
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === "all"}
              onClick={() => setActiveCategory("all")}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0",
                activeCategory === "all"
                  ? "bg-[var(--game-accent)] text-[var(--game-accent-foreground)]"
                  : "border border-white/10 bg-white/[0.06] text-white/75 hover:bg-white/[0.1] hover:text-white",
              )}
            >
              {categoryLabels.all} ({items.length})
            </button>
            {availableCategories.map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCategory(cat)}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0",
                    active
                      ? "bg-[var(--game-accent)] font-semibold text-[var(--game-accent-foreground)]"
                      : "border border-white/10 bg-white/[0.06] text-white/75 hover:bg-white/[0.1] hover:text-white",
                  )}
                >
                  {categoryLabels[cat]}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {spotlightItems.length > 0 && (
        <div
          className={cn(
            "grid gap-4",
            spotlightItems.length === 1 ? "md:grid-cols-1" : "md:grid-cols-2",
          )}
        >
          {spotlightItems.map((item) => {
            const Icon = TOOL_ICONS[item.key];
            return (
              <Link
                key={item.key}
                href={item.href}
                className="group relative flex min-h-[168px] flex-col justify-between overflow-hidden rounded-2xl game-bento-card p-6"
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute -right-10 -bottom-10 size-40 rounded-full bg-[var(--game-accent-14)] blur-2xl opacity-60 transition-opacity group-hover:opacity-100"
                />
                <div className="relative flex items-start justify-between gap-4">
                  <div
                    className={cn(
                      "flex size-11 shrink-0 items-center justify-center rounded-xl border",
                      TONE_ICON_STYLES[item.tone],
                    )}
                  >
                    <Icon className="size-5" aria-hidden />
                  </div>
                  {item.badge && (
                    <span className="rounded-full border border-white/10 bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-white/75">
                      {item.badge}
                    </span>
                  )}
                </div>

                <div className="relative mt-5 space-y-1.5">
                  <h3 className="flex items-center gap-2 text-lg font-bold text-white">
                    <span>{item.title}</span>
                    <ArrowRight
                      className="size-4 -translate-x-1 text-[var(--game-accent-text)] opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100"
                      aria-hidden
                    />
                  </h3>
                  <p className="text-sm leading-relaxed text-white/65">{item.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {regularItems.length > 0 && (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {regularItems.map((item) => {
            const Icon = TOOL_ICONS[item.key];
            return (
              <Link
                key={item.key}
                href={item.href}
                className="group flex items-start gap-3.5 rounded-xl game-bento-card p-4"
              >
                <div
                  className={cn(
                    "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg border",
                    TONE_ICON_STYLES[item.tone],
                  )}
                >
                  <Icon className="size-5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-white transition-colors group-hover:text-[var(--game-accent-text)]">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-white/60">{item.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {developersLink && activeCategory === "all" && (
        <Link
          href={developersLink.href}
          className="group flex flex-wrap items-center justify-between gap-4 rounded-xl border border-violet-500/25 bg-violet-950/20 px-5 py-3.5 transition-all hover:border-violet-400/45 hover:bg-violet-950/35"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="shrink-0 rounded-md border border-violet-400/30 bg-violet-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-300">
              {developersLink.badge}
            </span>
            <p className="text-sm text-white/85">
              <span className="font-semibold text-white">{developersLink.title}</span>
              <span className="hidden text-white/60 sm:inline"> — {developersLink.description}</span>
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-violet-300 transition-transform group-hover:translate-x-0.5">
            {developersLink.cta}
            <ArrowRight className="size-3.5" aria-hidden />
          </span>
        </Link>
      )}
    </section>
  );
}

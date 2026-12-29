"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { LucideIcon } from "lucide-react";

import { QuietLink } from "@/components/navigation/QuietLink";
import type { NavGame } from "@/lib/games/nav-menu";
import { readGameAccent } from "@/lib/games/theme";
import { cn } from "@/lib/utils";
import type { BarColumn } from "./entries";

/** Une ligne de panneau : 44 px de haut, pour le doigt comme pour la souris. */
export const panelRowStyle =
  "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[15px] outline-none transition-colors hover:bg-primary/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:px-2 max-md:text-sm [&_svg]:shrink-0";

/** La même ligne dans un menu (Créer, compte) : le survol du reste de la barre, pas celui des menus du site. */
export const menuRowStyle =
  "min-h-10 cursor-pointer gap-2.5 focus:bg-primary/10 focus:text-foreground data-[state=open]:bg-primary/10 data-[state=open]:text-foreground";

/** L'écart sous un bouton de 44 px pour que son panneau s'ouvre 12 px sous la barre de 64, fanion compris. */
export const PANEL_OFFSET = 22;

/**
 * Le fanion qui marque la rubrique courante, pendu sous la barre. Sa couleur
 * est celle du texte de l'élément : `text-primary`, ou l'accent du jeu.
 */
export function Pennant({ color, className }: { color?: string; className?: string }) {
  return (
    <svg
      aria-hidden
      data-nav-pennant
      viewBox="0 0 16 13"
      className={cn("pointer-events-none absolute left-1/2 h-[13px] w-4 -translate-x-1/2 text-primary", className)}
      style={color ? { color } : undefined}
    >
      <path d="M0 0h16v13l-8-5-8 5z" fill="currentColor" />
    </svg>
  );
}

export function PanelLink({
  href,
  icon: Icon,
  children,
  onNavigate,
}: {
  href: string;
  icon: LucideIcon;
  children: ReactNode;
  onNavigate: () => void;
}) {
  return (
    <QuietLink href={href} onClick={onNavigate} className={panelRowStyle}>
      <Icon className="size-[18px] text-muted-foreground" aria-hidden />
      <span className="min-w-0">{children}</span>
    </QuietLink>
  );
}

export function PanelTitle({ children }: { children: ReactNode }) {
  return (
    <p className="px-3 pt-2 pb-1.5 font-mono text-[11px] font-medium tracking-widest text-muted-foreground uppercase max-md:px-2">
      {children}
    </p>
  );
}

/** Une colonne titrée de liens, telle que la table `entries.ts` la décrit. */
export function PanelColumn({
  column,
  sheet = false,
  onNavigate,
}: {
  column: BarColumn;
  sheet?: boolean;
  onNavigate: () => void;
}) {
  const t = useTranslations("Header");
  return (
    <div className="min-w-0">
      <PanelTitle>{t(column.title)}</PanelTitle>
      <ul>
        {column.links
          .filter((link) => sheet || !link.sheetOnly)
          .map((link) => (
            <li key={link.href}>
              <PanelLink href={link.href} icon={link.icon} onNavigate={onNavigate}>
                {t(link.label)}
              </PanelLink>
            </li>
          ))}
      </ul>
    </div>
  );
}

const initialsOf = (name: string) =>
  name
    .split(/[\s:]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

/** L'icône d'un jeu, ou ses initiales sur son accent. */
export function GameTile({ game, className }: { game: NavGame; className?: string }) {
  if (game.icon) {
    // eslint-disable-next-line @next/next/no-img-element -- icône de jeu, servie telle quelle
    return <img src={game.icon} alt="" className={cn("size-7 shrink-0 rounded-lg object-cover", className)} />;
  }
  const accent = readGameAccent({ accentColor: game.accentColor ?? undefined });
  return (
    <span
      aria-hidden
      style={accent.style}
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-lg text-xs font-extrabold",
        accent.color ? "bg-(--game-accent) text-(--game-accent-foreground)" : "bg-muted text-foreground",
        className,
      )}
    >
      {initialsOf(game.name)}
    </span>
  );
}

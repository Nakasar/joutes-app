"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";

import { usePathname } from "@/i18n/navigation";
import { QuietLink } from "@/components/navigation/QuietLink";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { NavSection } from "@/lib/navigation/sections";
import { cn } from "@/lib/utils";
import { PANEL_OFFSET, Pennant } from "./pieces";

export type BarEntry = {
  section: NavSection;
  label: string;
} & ({ href: string } | { panelClassName: string; panel: (close: () => void) => ReactNode });

const entryStyle =
  "flex h-11 items-center gap-1 rounded-lg px-2.5 text-[15px] font-medium whitespace-nowrap outline-none transition-colors hover:bg-primary/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 xl:px-3";

/**
 * Les rubriques de la barre, à partir de la tablette. Une seule rangée pour
 * toutes les largeurs : les libellés restent, ce sont le logo, la recherche et
 * « Créer » qui se resserrent.
 *
 * Les panneaux sont des listes de liens (`Popover`), pas des menus : on les
 * parcourt à la tabulation, et Échap rend la main au bouton.
 */
export function DesktopNav({
  entries,
  section,
  accent,
}: {
  entries: BarEntry[];
  section: NavSection | null;
  accent?: string;
}) {
  const t = useTranslations("Header");
  const pathname = usePathname();
  const [open, setOpen] = useState<NavSection | null>(null);
  const close = () => setOpen(null);

  useEffect(() => setOpen(null), [pathname]);

  return (
    <nav aria-label={t("nav.main")} className="hidden md:block">
      <ul className="flex">
        {entries.map((entry) => {
          const isCurrent = entry.section === section;
          const label = t(entry.label);
          return (
            <li key={entry.section} className="relative flex h-16 items-center">
              {"href" in entry ? (
                <QuietLink
                  href={entry.href}
                  aria-current={isCurrent ? "page" : undefined}
                  className={cn(entryStyle, isCurrent && "bg-primary/10")}
                >
                  {label}
                </QuietLink>
              ) : (
                <Popover
                  open={open === entry.section}
                  onOpenChange={(next) =>
                    setOpen((current) => (next ? entry.section : current === entry.section ? null : current))
                  }
                >
                  <PopoverTrigger
                    aria-current={isCurrent ? "true" : undefined}
                    className={cn(
                      entryStyle,
                      "cursor-pointer data-[state=open]:bg-primary/15",
                      isCurrent && "bg-primary/10",
                    )}
                  >
                    {label}
                    <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    sideOffset={PANEL_OFFSET}
                    collisionPadding={16}
                    aria-label={label}
                    className={cn("max-w-[calc(100vw-2rem)] rounded-xl p-2.5 shadow-xl", entry.panelClassName)}
                  >
                    {entry.panel(close)}
                  </PopoverContent>
                </Popover>
              )}
              {isCurrent && <Pennant color={accent} className="top-full" />}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

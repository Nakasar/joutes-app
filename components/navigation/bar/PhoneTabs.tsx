"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useTranslations } from "next-intl";
import { Calendar, Dices, House, Library, MapPin, Sparkles, Users, type LucideIcon } from "lucide-react";

import { usePathname } from "@/i18n/navigation";
import { QuietLink } from "@/components/navigation/QuietLink";
import type { NavSection } from "@/lib/navigation/sections";
import { cn } from "@/lib/utils";
import { Pennant } from "./pieces";

export type SheetKey = "games" | "events" | "space" | "social";

type Tab = {
  section: NavSection;
  label: string;
  icon: LucideIcon;
  /** Un onglet mène à une page, ou ouvre son volet. */
  href?: string;
};

const HOME: Tab = { section: "home", label: "nav.home", icon: House, href: "/" };
const GAMES: Tab = { section: "games", label: "menu.Jeux", icon: Dices };
const EVENTS: Tab = { section: "events", label: "menu.Événements", icon: Calendar };

const MEMBER_TABS: Tab[] = [
  HOME,
  GAMES,
  EVENTS,
  { section: "space", label: "nav.space", icon: Library },
  { section: "social", label: "menu.Social", icon: Users },
];

const VISITOR_TABS: Tab[] = [
  HOME,
  GAMES,
  EVENTS,
  { section: "lairs", label: "menu.Lieux", icon: MapPin, href: "/lairs" },
  { section: "discover", label: "nav.discoverShort", icon: Sparkles, href: "/features" },
];

/**
 * La navigation du téléphone : cinq onglets au pouce, et un volet au-dessus
 * d'eux pour ceux qui ouvrent un choix.
 *
 * Rendue **à côté** de l'en-tête, jamais dedans : son flou d'arrière-plan ferait
 * de lui le repère des éléments `fixed`, et la barre se collerait sous lui.
 *
 * Le volet n'est pas modal : les onglets et l'en-tête restent utilisables, on
 * passe d'une rubrique à l'autre sans le refermer. Sa place et celle des barres
 * d'action des pages se calculent depuis `--nav-bottom` (`app/globals.css`).
 */
export function PhoneTabs({
  signedIn,
  pending,
  section,
  accent,
  renderSheet,
}: {
  signedIn: boolean;
  /** La session n'est pas encore lue : les deux derniers onglets en dépendent. */
  pending: boolean;
  section: NavSection | null;
  accent?: string;
  renderSheet: (key: SheetKey, close: () => void) => ReactNode;
}) {
  const t = useTranslations("Header");
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<SheetKey | null>(null);
  const close = () => setOpen(null);

  useEffect(() => setOpen(null), [pathname]);

  // La page derrière le volet ne défile pas ; passé en largeur de tablette, les
  // onglets n'existent plus et le volet se referme avec eux.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const wide = window.matchMedia("(min-width: 48rem)");
    const onChange = () => setOpen(null);
    root.style.overflow = "hidden";
    wide.addEventListener("change", onChange);
    return () => {
      root.style.overflow = "";
      wide.removeEventListener("change", onChange);
    };
  }, [open]);

  const tabs = pending ? MEMBER_TABS.slice(0, 3) : signedIn ? MEMBER_TABS : VISITOR_TABS;
  const openTab = tabs.find((tab) => tab.section === open);
  // Ouvert, le volet porte le fanion : c'est la rubrique que l'on regarde.
  const marked = open ?? section;

  return (
    <>
      <DialogPrimitive.Root modal={false} open={open !== null} onOpenChange={(next) => !next && close()}>
        <DialogPrimitive.Portal>
          <div
            aria-hidden
            onClick={close}
            className="fixed inset-0 z-[44] bg-black/60 animate-in fade-in-0 md:hidden"
          />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onInteractOutside={(event) => {
              // L'onglet touché décide lui-même : fermer ici le rouvrirait aussitôt.
              if (navRef.current?.contains(event.target as Node)) event.preventDefault();
            }}
            className="fixed inset-x-0 bottom-(--nav-bottom) z-[44] max-h-[calc(100dvh-var(--nav-top)-var(--nav-bottom)-1rem)] overflow-y-auto overscroll-contain rounded-t-[20px] border-t bg-popover px-3 pt-3.5 pb-3 text-popover-foreground shadow-[0_-10px_30px_rgba(0,0,0,.35)] outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-8 md:hidden"
          >
            <DialogPrimitive.Title className="sr-only">{openTab ? t(openTab.label) : ""}</DialogPrimitive.Title>
            {open && renderSheet(open, close)}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <nav
        ref={navRef}
        data-site-tabs
        data-print-hidden
        aria-label={t("nav.main")}
        className="fixed inset-x-0 bottom-0 z-[45] h-(--nav-bottom) border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <ul className="flex h-full">
          {tabs.map((tab) => {
            const isMarked = marked === tab.section;
            const style = cn(
              "relative flex h-full w-full flex-col items-center justify-center gap-1 pt-1.5 text-[11px] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
              isMarked ? "text-foreground" : "text-muted-foreground",
            );
            const content = (
              <>
                {isMarked && <Pennant color={open ? undefined : accent} className="-top-px" />}
                <tab.icon className="size-[21px]" aria-hidden />
                <span className="max-w-full truncate px-0.5">{t(tab.label)}</span>
              </>
            );
            return (
              <li key={tab.section} className="min-w-0 flex-1">
                {tab.href ? (
                  <QuietLink
                    href={tab.href}
                    onClick={close}
                    aria-current={section === tab.section ? "page" : undefined}
                    className={style}
                  >
                    {content}
                  </QuietLink>
                ) : (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={open === tab.section}
                    aria-current={section === tab.section ? "true" : undefined}
                    onClick={() => setOpen((current) => (current === tab.section ? null : (tab.section as SheetKey)))}
                    className={style}
                  >
                    {content}
                  </button>
                )}
              </li>
            );
          })}
          {pending && [0, 1].map((key) => <li key={key} aria-hidden className="min-w-0 flex-1" />)}
        </ul>
      </nav>
    </>
  );
}

"use client";

import { useTranslations } from "next-intl";

import { usePathname } from "@/i18n/navigation";
import { QuietLink } from "@/components/navigation/QuietLink";
import { useSession } from "@/lib/auth-client";
import { type NavGame, selectMenuGames } from "@/lib/games/nav-menu";
import { gameOfPath, sectionOfPath } from "@/lib/navigation/sections";
import { Button } from "@/components/ui/button";
import { CommandBox } from "@/components/CommandBox";
import { NotificationDropdown } from "@/components/NotificationDropdown";
import { AccountMenu } from "@/components/navigation/bar/AccountMenu";
import { BarLogo } from "@/components/navigation/bar/BarLogo";
import { CreateMenu } from "@/components/navigation/bar/CreateMenu";
import { type BarEntry, DesktopNav } from "@/components/navigation/bar/DesktopNav";
import { type BarColumn, EVENTS_COLUMNS, SPACE_COLUMNS } from "@/components/navigation/bar/entries";
import { GamesPanel } from "@/components/navigation/bar/GamesPanel";
import { LanguageMenu } from "@/components/navigation/bar/LanguageMenu";
import { PhoneTabs, type SheetKey } from "@/components/navigation/bar/PhoneTabs";
import { PanelColumn } from "@/components/navigation/bar/pieces";
import { SocialPanel } from "@/components/navigation/bar/SocialPanel";
import { useBarData } from "@/components/navigation/bar/use-bar-data";
import { cn } from "@/lib/utils";

/**
 * Raccourcis affichés dans le panneau « Jeux » tant qu'on ne sait rien des goûts
 * du visiteur, quand le catalogue n'a pas répondu (`HeaderWithGames`).
 */
const DEFAULT_GAMES: NavGame[] = [
  { id: "riftbound", name: "Riftbound", slug: "riftbound" },
  { id: "mtg", name: "Magic: The Gathering", slug: "mtg" },
  { id: "swu", name: "Star Wars Unlimited", slug: "swu" },
];

type Props = {
  defaultGames?: NavGame[];
  /** L'accent de chaque jeu, par slug ou identifiant : la couleur du fanion sur ses pages. */
  gameAccents?: Record<string, string>;
};

/**
 * La barre du site.
 *
 * Cinq rubriques — Jeux, Évènements, Lieux, Mon espace, Social —, chacune avec
 * un panneau en colonnes, et à droite ce qui sert partout : chercher, créer,
 * les notifications, son compte. Sur téléphone, les rubriques descendent dans
 * une barre d'onglets et leurs panneaux deviennent des volets.
 *
 * Les liens sont écrits une fois, dans `components/navigation/bar/entries.ts` ;
 * `docs/NAVIGATION_GAMES_MENU.md` raconte le tout.
 */
export default function Header({ defaultGames = DEFAULT_GAMES, gameAccents = {} }: Props = {}) {
  const t = useTranslations("Header");
  const pathname = usePathname();
  const { data: session, isPending } = useSession();
  const { playGroups, followedGames, favoriteGameIds } = useBarData(session?.user?.id);

  const signedIn = Boolean(session);
  const section = sectionOfPath(pathname);
  const currentGame = gameOfPath(pathname);
  const accent = currentGame ? gameAccents[currentGame] : undefined;

  // Favoris, sinon jeux suivis, sinon raccourcis de la plateforme — la règle
  // vit dans `lib/games/nav-menu.ts`. Le temps du chargement, les raccourcis
  // tiennent la place plutôt que de laisser le menu se vider puis se remplir.
  const selection = selectMenuGames({
    followed: followedGames,
    favoriteIds: favoriteGameIds,
    defaults: defaultGames,
  });

  const columns = (list: BarColumn[], sheet: boolean, close: () => void) => (
    <div className={cn("grid gap-1.5", sheet || list.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
      {list.map((column) => (
        <PanelColumn key={column.title} column={column} sheet={sheet} onNavigate={close} />
      ))}
    </div>
  );

  const renderPanel = (key: SheetKey, sheet: boolean, close: () => void) => {
    switch (key) {
      case "games":
        return (
          <GamesPanel
            selection={selection}
            currentGame={currentGame}
            signedIn={signedIn}
            sheet={sheet}
            onNavigate={close}
          />
        );
      case "events":
        return columns(EVENTS_COLUMNS, sheet, close);
      case "space":
        return columns(SPACE_COLUMNS, sheet, close);
      case "social":
        return <SocialPanel groups={playGroups} sheet={sheet} onNavigate={close} />;
    }
  };
  const panel = (key: SheetKey, panelClassName: string) => ({
    section: key,
    panelClassName,
    panel: (close: () => void) => renderPanel(key, false, close),
  });

  const entries: BarEntry[] = [
    { ...panel("games", "w-[43.75rem]"), label: "menu.Jeux" },
    { ...panel("events", "w-[32rem]"), label: "menu.Événements" },
    { section: "lairs", label: "menu.Lieux", href: "/lairs" },
  ];
  if (signedIn) {
    entries.push(
      { ...panel("space", "w-[41.25rem]"), label: "nav.space" },
      { ...panel("social", "w-[31rem]"), label: "menu.Social" },
    );
  } else if (!isPending) {
    entries.push({ section: "discover", label: "nav.discover", href: "/features" });
  }

  return (
    <>
      <header
        data-site-header
        data-print-hidden
        className="sticky top-0 z-[45] w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
      >
        <div className="container mx-auto flex h-16 items-center gap-1 px-4 sm:px-6 lg:gap-3 lg:px-8">
          <QuietLink
            href="/"
            aria-label={t("nav.homeLink")}
            className="flex h-11 shrink-0 items-center rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <BarLogo />
          </QuietLink>

          <DesktopNav entries={entries} section={section} accent={accent} />

          <div className="ml-auto flex shrink-0 items-center md:gap-1 xl:gap-2">
            <CommandBox />
            {isPending ? (
              <div aria-hidden className="mx-1.5 size-8 animate-pulse rounded-full bg-muted" />
            ) : session ? (
              <>
                <CreateMenu />
                <NotificationDropdown userId={session.user.id} />
                <AccountMenu user={session.user} />
              </>
            ) : (
              <>
                <LanguageMenu />
                <Button asChild className="h-11 px-4">
                  <QuietLink href="/login">{t("menu.Se connecter")}</QuietLink>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      <PhoneTabs
        signedIn={signedIn}
        pending={isPending}
        section={section}
        accent={accent}
        renderSheet={(key, close) => renderPanel(key, true, close)}
      />
    </>
  );
}

"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronRight, Dices, LayoutGrid, LibraryBig, Settings2 } from "lucide-react";

import { useRouter } from "@/i18n/navigation";
import { QuietLink } from "@/components/navigation/QuietLink";
import { TOOL_ICONS } from "@/components/games/tool-icons";
import { type GamesMenuSelection, type NavGame, gameToolLinks, menuToolLinks } from "@/lib/games/nav-menu";
import { cn } from "@/lib/utils";
import { GameTile, PanelLink, PanelTitle, panelRowStyle } from "./pieces";

/**
 * Le menu reste un raccourci, pas un catalogue : au-delà de quelques entrées il
 * devient plus long à parcourir que la page « Tous les jeux », qui le suit d'un
 * clic.
 *
 * Le plafond s'applique **après** le choix de la source, jamais aux jeux suivis
 * à la lecture : un favori posé sur le huitième jeu suivi disparaîtrait sans
 * cela du menu qu'il est censé commander.
 */
const MAX_GAMES_IN_MENU = 5;

type Props = {
  selection: GamesMenuSelection;
  /** Le jeu des pages que l'on parcourt : le panneau s'ouvre dessus. */
  currentGame: string | null;
  signedIn: boolean;
  /** Volet du téléphone : les jeux en rangée de tuiles, les outils en dessous. */
  sheet?: boolean;
  onNavigate: () => void;
};

/**
 * Le panneau « Jeux » : mes jeux d'un côté, les outils du jeu désigné de
 * l'autre. Rien n'est en cascade, un outil est toujours à deux gestes.
 *
 * La souris désigne un jeu en passant dessus, et cliquer mène alors à sa fiche ;
 * au clavier et au doigt, le premier geste ne fait que le désigner.
 */
export function GamesPanel({ selection, currentGame, signedIn, sheet = false, onNavigate }: Props) {
  const t = useTranslations("Header");
  const router = useRouter();
  const games = selection.games.slice(0, MAX_GAMES_IN_MENU);
  const isCurrent = (game: NavGame) => currentGame !== null && (game.slug === currentGame || game.id === currentGame);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = games.find((game) => game.id === pickedId) ?? games.find(isCurrent) ?? games[0];

  const title = selection.source === "defaults" ? t("nav.popularGames") : t("nav.myGames");
  const customize = signedIn ? (
    <QuietLink
      href="/account?tab=games"
      onClick={onNavigate}
      aria-label={t("nav.chooseGames")}
      title={t("nav.chooseGames")}
      className="grid size-9 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-primary/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Settings2 className="size-4" aria-hidden />
    </QuietLink>
  ) : null;

  const catalog = (
    <>
      <PanelLink href="/games" icon={Dices} onNavigate={onNavigate}>
        {t("menu.AllGames")}
      </PanelLink>
      <PanelLink href="/library" icon={LibraryBig} onNavigate={onNavigate}>
        {t("menu.Library")}
      </PanelLink>
    </>
  );

  if (sheet) {
    return (
      <div>
        <div className="flex items-center justify-between">
          <PanelTitle>{title}</PanelTitle>
          {customize}
        </div>
        <ul className="flex gap-1 pt-1 pb-3">
          {games.map((game) => (
            <li key={game.id} className="min-w-0 flex-1">
              <button
                type="button"
                aria-pressed={game.id === picked?.id}
                onClick={() => setPickedId(game.id)}
                className={cn(
                  "flex w-full flex-col items-center gap-1.5 rounded-xl px-0.5 py-2.5 text-[11px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  game.id === picked?.id && "bg-primary/15",
                )}
              >
                <GameTile game={game} className="size-10" />
                <span className="line-clamp-2 w-full text-center leading-tight">{game.name}</span>
              </button>
            </li>
          ))}
        </ul>
        {picked && <GameTools game={picked} signedIn={signedIn} onNavigate={onNavigate} />}
        <div className="mt-2 grid grid-cols-2 border-t pt-2">{catalog}</div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[16rem_minmax(0,1fr)]">
      <div className="border-r pr-2.5">
        <div className="flex items-center justify-between">
          <PanelTitle>{title}</PanelTitle>
          {customize}
        </div>
        <ul>
          {games.map((game) => (
            <li key={game.id}>
              <button
                type="button"
                aria-pressed={game.id === picked?.id}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setPickedId(game.id);
                }}
                onClick={(event) => {
                  const mouse = (event.nativeEvent as PointerEvent).pointerType === "mouse";
                  if (!mouse || game.id !== picked?.id) {
                    setPickedId(game.id);
                    return;
                  }
                  onNavigate();
                  router.push(gameToolLinks(game)[0].href);
                }}
                className={cn(panelRowStyle, "cursor-pointer", game.id === picked?.id && "bg-primary/15")}
              >
                <GameTile game={game} />
                <span className="min-w-0 flex-1 truncate">{game.name}</span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-2 border-t pt-2">{catalog}</div>
      </div>
      <div className="min-w-0 pl-2.5">
        {picked && <GameTools game={picked} signedIn={signedIn} onNavigate={onNavigate} />}
      </div>
    </div>
  );
}

/** Le jeu désigné : sa fiche, puis ses outils les plus utilisés en deux colonnes. */
function GameTools({ game, signedIn, onNavigate }: { game: NavGame; signedIn: boolean; onNavigate: () => void }) {
  const t = useTranslations("Header");
  const tTools = useTranslations("Navigation.gameTools");
  const hub = gameToolLinks(game)[0];
  // Un visiteur n'a pas de collection : l'entrée le renverrait à la connexion.
  const tools = menuToolLinks(game).filter((tool) => signedIn || tool.key !== "collection");

  return (
    <section aria-label={game.name}>
      <QuietLink href={hub.href} onClick={onNavigate} className={cn(panelRowStyle, "min-h-[52px] font-bold")}>
        <GameTile game={game} className="size-8" />
        <span className="min-w-0 flex-1 truncate">{game.name}</span>
        <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-medium text-muted-foreground">
          {t("nav.gameHome")}
          <ChevronRight className="size-3.5" aria-hidden />
        </span>
      </QuietLink>
      <ul className="grid grid-cols-2">
        {tools.map((tool) => (
          <li key={tool.key}>
            <PanelLink href={tool.href} icon={TOOL_ICONS[tool.key]} onNavigate={onNavigate}>
              {tTools(tool.key)}
            </PanelLink>
          </li>
        ))}
        <li>
          <PanelLink href={`${hub.href}#outils`} icon={LayoutGrid} onNavigate={onNavigate}>
            {tTools("allTools")}
          </PanelLink>
        </li>
      </ul>
    </section>
  );
}

"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { QuietLink } from "@/components/navigation/QuietLink";
import { ChevronDown, Dices, Search } from "lucide-react";
import { TOOL_ICONS } from "@/components/games/tool-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  GAME_TOOL_GROUPS,
  type GameToolKey,
  type GameToolLink,
  type NavGame,
  gameToolLinks,
  shortcutToolLinks,
} from "@/lib/games/nav-menu";


export type BreadcrumbGame = NavGame & { icon?: string | null };

type Props = {
  game: BreadcrumbGame;
  /** Tous les jeux, pour le sélecteur de jeu. */
  games: BreadcrumbGame[];
  /** L'outil de la page ; absent sur la fiche du jeu. */
  current?: GameToolKey;
  /** Le raccourci « Configurer le jeu », rendu par le serveur pour les seuls admins. */
  admin?: ReactNode;
};

function GameIcon({ game, className }: { game: BreadcrumbGame; className?: string }) {
  if (game.icon) {
    // eslint-disable-next-line @next/next/no-img-element -- icône de jeu, servie telle quelle
    return <img src={game.icon} alt="" className={cn("size-5 rounded object-cover", className)} />;
  }
  return <Dices className={cn("size-5 text-muted-foreground", className)} aria-hidden />;
}

/**
 * Le fil d'Ariane des pages d'un jeu : « Jeux / <jeu ▾> / <outil ▾> », et trois
 * raccourcis à droite.
 *
 * Il remplace la rangée de boutons qui retirait l'outil courant au lieu de le
 * marquer, et les boutons « retour au jeu » de chaque page : on voit toujours
 * où l'on est, on change de jeu sans quitter l'outil, et on change d'outil
 * sans repasser par la fiche. Tous les outils viennent de `gameToolLinks`, la
 * même liste que la fiche du jeu et le menu de la barre.
 */
export function GameBreadcrumb({ game, games, current, admin }: Props) {
  const t = useTranslations("Navigation.gameTools");
  const router = useRouter();
  const tools = gameToolLinks(game);
  const currentTool = tools.find((tool) => tool.key === (current ?? "hub"));
  const shortcuts = shortcutToolLinks(game, current);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  const [toolQuery, setToolQuery] = useState("");
  const [gameQuery, setGameQuery] = useState("");
  const [mine, setMine] = useState<string[]>([]);

  // Les jeux suivis passent en tête du sélecteur. Un visiteur reçoit une 401 :
  // la liste reste alors dans l'ordre alphabétique.
  useEffect(() => {
    if (!gamesOpen || mine.length > 0) return;
    const controller = new AbortController();
    fetch("/api/users/me/games", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.gameIds)) setMine(data.gameIds);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [gamesOpen, mine.length]);

  const label = (key: GameToolKey) => t(key);

  const matching = (tool: GameToolLink) => {
    const q = toolQuery.trim().toLowerCase();
    return !q || label(tool.key).toLowerCase().includes(q);
  };

  const sortedGames = useMemo(() => {
    const q = gameQuery.trim().toLowerCase();
    return games
      .filter((g) => !q || g.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const am = mine.includes(a.id) ? 0 : 1;
        const bm = mine.includes(b.id) ? 0 : 1;
        return am - bm || a.name.localeCompare(b.name);
      });
  }, [games, gameQuery, mine]);

  /** Changer de jeu garde l'outil quand l'autre jeu l'a, sinon ouvre sa fiche. */
  const hrefFor = (other: BreadcrumbGame) => {
    const same = gameToolLinks(other).find((tool) => tool.key === (current ?? "hub"));
    return same?.href ?? `/games/${other.slug ?? other.id}`;
  };

  const go = (href: string) => {
    setToolsOpen(false);
    setGamesOpen(false);
    router.push(href);
  };

  const hub = tools[0];
  const collection = tools.find((tool) => tool.key === "collection");
  const CurrentIcon = TOOL_ICONS[currentTool?.key ?? "hub"];

  return (
    <nav
      aria-label={t("breadcrumb")}
      data-print-hidden
      className="mb-4 flex flex-wrap items-center gap-x-1.5 gap-y-2 border-b pb-3 text-sm"
    >
      <QuietLink href="/games" className="rounded-md px-1.5 py-2 text-muted-foreground hover:text-foreground">
        {t("games")}
      </QuietLink>
      <span className="text-muted-foreground/60" aria-hidden>/</span>

      <Popover open={gamesOpen} onOpenChange={setGamesOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-2 rounded-md border bg-card px-2.5 font-medium hover:bg-muted"
          >
            <GameIcon game={game} />
            <span className="max-w-[12rem] truncate">{game.name}</span>
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-2">
          <label className="flex h-9 items-center gap-2 rounded-md border px-2.5 text-sm">
            <Search className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">{t("findGame")}</span>
            <input
              autoFocus
              value={gameQuery}
              onChange={(e) => setGameQuery(e.target.value)}
              placeholder={t("findGame")}
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
          </label>
          <ul className="mt-2 max-h-80 overflow-y-auto">
            {sortedGames.map((other) => (
              <li key={other.id}>
                <QuietLink
                  href={hrefFor(other)}
                  onClick={() => setGamesOpen(false)}
                  aria-current={other.id === game.id ? "true" : undefined}
                  className={cn(
                    "flex h-10 items-center gap-2.5 rounded-md px-2.5 hover:bg-muted",
                    other.id === game.id && "bg-secondary font-medium",
                  )}
                >
                  <GameIcon game={other} />
                  <span className="truncate">{other.name}</span>
                </QuietLink>
              </li>
            ))}
          </ul>
          <QuietLink
            href="/games"
            onClick={() => setGamesOpen(false)}
            className="mt-1 flex h-9 items-center border-t px-2.5 pt-1 text-muted-foreground hover:text-foreground"
          >
            {t("allGames")}
          </QuietLink>
        </PopoverContent>
      </Popover>

      <span className="text-muted-foreground/60" aria-hidden>/</span>

      <Popover
        open={toolsOpen}
        onOpenChange={(open) => {
          setToolsOpen(open);
          if (!open) setToolQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-primary/60 bg-secondary px-2.5 font-semibold hover:bg-secondary/80"
          >
            <CurrentIcon className="size-4" aria-hidden />
            {label(currentTool?.key ?? "hub")}
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(46rem,calc(100vw-2rem))] p-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const first = tools.find(matching);
              if (first) go(first.href);
            }}
          >
            <label className="flex h-10 items-center gap-2 rounded-md border px-3 text-sm">
              <Search className="size-4 text-muted-foreground" aria-hidden />
              <span className="sr-only">{t("findTool", { game: game.name })}</span>
              <input
                autoFocus
                value={toolQuery}
                onChange={(e) => setToolQuery(e.target.value)}
                placeholder={t("findTool", { game: game.name })}
                className="min-w-0 flex-1 bg-transparent outline-none"
              />
            </label>
          </form>

          <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 md:grid-cols-5">
            {GAME_TOOL_GROUPS.map((group) => {
              const inGroup = tools.filter((tool) => tool.group === group && matching(tool));
              if (inGroup.length === 0) return null;
              return (
                <div key={group} className="flex flex-col gap-0.5">
                  <p className="px-2 pb-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    {t(`groups.${group}`)}
                  </p>
                  {inGroup.map((tool) => (
                    <ToolItem key={tool.key} tool={tool} label={label(tool.key)} active={tool.key === current} onPick={() => setToolsOpen(false)} />
                  ))}
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            {hub && matching(hub) ? (
              <ToolItem tool={hub} label={t("hub")} active={!current} onPick={() => setToolsOpen(false)} />
            ) : <span />}
            {collection && matching(collection) && (
              <ToolItem tool={collection} label={label("collection")} active={current === "collection"} onPick={() => setToolsOpen(false)} />
            )}
          </div>
        </PopoverContent>
      </Popover>

      {admin}

      {shortcuts.length > 0 && (
        <ul className="ml-auto hidden items-center gap-1.5 md:flex" aria-label={t("shortcuts")}>
          {shortcuts.map((tool) => {
            const Icon = TOOL_ICONS[tool.key];
            return (
              <li key={tool.key}>
                <QuietLink
                  href={tool.href}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Icon className="size-3.5" aria-hidden />
                  {label(tool.key)}
                </QuietLink>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

function ToolItem({
  tool,
  label,
  active,
  onPick,
}: {
  tool: GameToolLink;
  label: string;
  active: boolean;
  onPick: () => void;
}) {
  const Icon = TOOL_ICONS[tool.key];
  return (
    <QuietLink
      href={tool.href}
      onClick={onPick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-10 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted",
        active && "bg-secondary font-semibold ring-1 ring-primary/60",
      )}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      {label}
    </QuietLink>
  );
}

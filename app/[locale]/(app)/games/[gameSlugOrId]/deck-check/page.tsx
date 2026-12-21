import { Suspense } from "react";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { canAnalyzeDeckListImages } from "@/lib/games/deck-image-access";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { isDeckCheckGame } from "@/lib/deck-check/games";
import { getPlayerById, getTournamentById } from "@/lib/db/tournaments";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar";
import { GameToolHeaderSkeleton } from "@/components/games/GameToolSkeletons";
import DeckCheckClient, { type DeckCheckContext } from "./DeckCheckClient";

type GameParams = Promise<{ gameSlugOrId: string }>;
type SearchParams = Promise<{ tournament?: string; player?: string }>;

export async function generateMetadata({ params }: { params: GameParams }): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("Games.DeckCheck");
  return {
    title: game ? t("metadata.title", { gameName: game.name }) : t("title"),
    robots: { index: false, follow: false },
  };
}

/**
 * Le deck check par photo : la liste déclarée d'un côté, les cartes étalées de
 * l'autre. Réservé aux administrateurs, comme la lecture d'une liste par photo.
 * Ouvert depuis la fiche d'un joueur de tournoi, il reprend sa liste et
 * enregistre le contrôle sur sa fiche.
 */
export default function GameDeckCheckPage({ params, searchParams }: { params: GameParams; searchParams: SearchParams }) {
  return (
    <div className="container mx-auto p-6">
      <Suspense fallback={<GameToolHeaderSkeleton />}>
        <DeckCheckHeader params={params} />
      </Suspense>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl border bg-card" aria-hidden />}>
        <DeckCheckBody params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function DeckCheckHeader({ params }: { params: GameParams }) {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("Games.DeckCheck");

  return (
    <>
      <GameToolsNavBar gameSlug={game?.slug ?? gameSlugOrId} />
      <h1 className="mb-1 text-3xl font-bold">{t("title")}</h1>
      <p className="mb-6 text-muted-foreground">{t("description")}</p>
    </>
  );
}

async function loadContext(gameId: string, tournamentId?: string, playerId?: string): Promise<DeckCheckContext | null> {
  if (!tournamentId || !playerId) return null;
  const tournament = await getTournamentById(tournamentId).catch(() => null);
  if (!tournament || (tournament.gameId && tournament.gameId !== gameId)) return null;
  const player = await getPlayerById(tournament.id, playerId).catch(() => null);
  if (!player) return null;
  return {
    tournamentId: tournament.id,
    tournamentName: tournament.name,
    playerId: player.id,
    playerName: player.displayName,
    decklist: player.decklist?.content ?? "",
    decklistChecked: player.decklist?.checked ?? false,
  };
}

async function DeckCheckBody({ params, searchParams }: { params: GameParams; searchParams: SearchParams }) {
  const [{ gameSlugOrId }, query] = await Promise.all([params, searchParams]);
  const [game, t, session] = await Promise.all([
    readGameBySlugOrId(gameSlugOrId),
    getTranslations("Games.DeckCheck"),
    auth.api.getSession({ headers: await headers() }),
  ]);

  if (!game || !isDeckCheckGame(game.slug)) {
    return <p className="text-muted-foreground">{t("unsupported")}</p>;
  }
  if (!canAnalyzeDeckListImages(session?.user.email)) {
    return <p className="text-muted-foreground">{t("adminOnly")}</p>;
  }

  const context = await loadContext(game.id, query.tournament, query.player);

  return <DeckCheckClient gameSlug={game.slug} gameName={game.name} context={context} />;
}

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  getPlayerById,
  getStandings,
  listFeatAwards,
  listMatchesByTournament,
  listNotes,
  listPenalties,
} from "@/lib/db/tournaments.ts";
import { getTournamentLeagueContext } from "@/lib/leagues/tournament-results.ts";
import { headers } from "next/headers";
import { auth } from "@/lib/auth.ts";
import { canAnalyzeDeckListImages } from "@/lib/games/deck-image-access.ts";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { isDeckCheckGame } from "@/lib/deck-check/games.ts";
import { listDeckChecks } from "@/lib/db/deck-checks.ts";
import { loadOrganizerContext } from "../../organizerContext.ts";
import {
  PlayerSheet,
  type SheetHistoryEntry,
  type SheetStanding,
} from "./PlayerSheet.tsx";

import { CardSectionSkeleton } from "../../OrganizerSkeletons.tsx";

type Params = Promise<{ tournamentId: string; playerId: string }>;

export default function OrganizerPlayerSheetPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<div className="p-6"><CardSectionSkeleton cards={3} /></div>}>
      <OrganizerPlayerSheetPageSection params={params} />
    </Suspense>
  );
}

async function OrganizerPlayerSheetPageSection({ params }: { params: Params }) {
  const { tournamentId, playerId } = await params;
  const { tournament, players, rounds } = await loadOrganizerContext(tournamentId);

  const player = await getPlayerById(tournamentId, playerId);
  if (!player) notFound();

  const [penalties, notes, matches, standings, featAwards, league, t, deckCheck] = await Promise.all([
    listPenalties(tournamentId, playerId),
    listNotes(tournamentId, playerId),
    listMatchesByTournament(tournamentId),
    getStandings(tournamentId),
    listFeatAwards(tournamentId, { playerId }),
    getTournamentLeagueContext(tournament),
    getTranslations("Tournaments"),
    loadDeckCheck(tournament.gameId, tournamentId, playerId),
  ]);

  const nameOf = (id: string) =>
    players.find((p) => p.id === id)?.displayName ?? t("roundClient.unknownPlayer");
  const roundsById = new Map(rounds.map((r) => [r.id, r]));

  // Ordre chronologique du tournoi : les numéros de ronde repartent à 1 à
  // chaque phase, seul `createdAt` ordonne l'historique d'un bout à l'autre.
  const playerMatches = matches
    .filter((m) => m.players.some((p) => p.playerId === playerId))
    .sort(
      (a, b) =>
        (roundsById.get(a.roundId)?.createdAt.getTime() ?? 0) -
        (roundsById.get(b.roundId)?.createdAt.getTime() ?? 0)
    );

  const history: SheetHistoryEntry[] = playerMatches.map((match) => {
    const round = roundsById.get(match.roundId);
    const opponents = match.players.filter((p) => p.playerId !== playerId);
    const done = match.status === "completed";
    const won = match.winnerIds.includes(playerId);
    const lost = done && match.winnerIds.length > 0 && !won;
    return {
      roundId: match.id,
      roundNumber: round?.number ?? 0,
      opponentName:
        opponents.length === 0
          ? t("common.bye")
          : opponents.map((p) => nameOf(p.playerId)).join(", "),
      tableNumber: match.tableNumber,
      outcome: !done ? "pending" : won ? "win" : lost ? "loss" : "draw",
      score: done ? match.players.map((p) => p.score).join("–") : "",
    };
  });

  // Match en cours : celui de la dernière ronde non terminée où le joueur est
  // apparié. Sert de raccourci vers sa table depuis la fiche.
  const liveMatch = playerMatches
    .filter((m) => roundsById.get(m.roundId)?.status === "in-progress")
    .pop();
  const liveOpponents = liveMatch?.players.filter((p) => p.playerId !== playerId) ?? [];

  const standingIndex = standings.findIndex((s) => s.playerId === playerId);
  const row = standingIndex >= 0 ? standings[standingIndex] : null;
  const standing: SheetStanding = row
    ? {
        rank: standingIndex + 1,
        matchPoints: row.matchPoints,
        record: `${row.wins}-${row.losses}-${row.draws}`,
      }
    : null;

  return (
    <PlayerSheet
      tournamentId={tournamentId}
      player={{
        id: player.id,
        displayName: player.displayName,
        discriminator: player.discriminator,
        status: player.status,
        checkedInAt: player.checkedInAt?.toISOString(),
        fixedTableNumber: player.fixedTableNumber,
        decklist: player.decklist,
      }}
      hasForm={(tournament.registrationForm?.fields.length ?? 0) > 0}
      standing={standing}
      history={history}
      currentMatch={
        liveMatch
          ? {
              roundId: liveMatch.roundId,
              tableNumber: liveMatch.tableNumber,
              opponentName:
                liveOpponents.length === 0
                  ? t("common.bye")
                  : liveOpponents.map((p) => nameOf(p.playerId)).join(", "),
              status: liveMatch.status,
            }
          : null
      }
      initialPenalties={penalties}
      initialNotes={notes.map((n) => ({
        id: n.id,
        content: n.content,
        roundNumber: n.roundNumber,
        createdAt: n.createdAt.toISOString(),
      }))}
      feats={league?.feats ?? []}
      initialFeatAwards={featAwards.map((a) => ({
        id: a.id,
        featId: a.featId,
        matchId: a.matchId,
        roundNumber: a.roundNumber,
        createdAt: a.createdAt.toISOString(),
      }))}
      deckCheckHref={deckCheck.href}
      deckChecks={deckCheck.checks}
    />
  );
}

/**
 * Le deck check par photo, réservé aux administrateurs : son entrée et les
 * contrôles déjà enregistrés. Rien n'est lu pour les autres.
 */
async function loadDeckCheck(gameId: string | undefined, tournamentId: string, playerId: string) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!gameId || !canAnalyzeDeckListImages(session?.user.email)) return { href: null, checks: [] };
  const game = await readGameBySlugOrId(gameId);
  if (!game || !isDeckCheckGame(game.slug)) return { href: null, checks: [] };
  const checks = await listDeckChecks(tournamentId, playerId);
  return {
    href: `/games/${game.slug}/deck-check?tournament=${tournamentId}&player=${playerId}`,
    checks: checks.map((check) => ({
      id: check.id,
      createdAt: check.createdAt.toISOString(),
      conform: check.conform,
      missing: check.missing,
      extra: check.extra,
      doubts: check.doubts,
      photoCount: check.photoCount,
      corrections: check.corrections,
      discrepancies: check.discrepancies,
    })),
  };
}

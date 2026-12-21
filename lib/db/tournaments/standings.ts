import 'server-only';

// Classements et historique des rondes.

import db from "@/lib/mongodb";
import {
  TournamentMatch,
  TournamentMatchDb,
  TournamentPhase,
  TournamentPlayer,
  TournamentRound,
  TournamentRoundDb,
  TournamentRoundStanding,
} from "@/lib/types/Tournament";
import { PlayerStanding } from "@/lib/utils/pairing";
import {
  type GameTournamentPreset,
  getPreset,
  resolveTiebreakers,
  type TiebreakerKey,
} from "@/lib/tournaments/game-presets";
import {
  calculateMultiplayerStandings,
  DEFAULT_MATCH_SCORING,
  scoringForPhase,
} from "@/lib/tournaments/standings";
import { getPhaseById, listPhases } from "@/lib/db/tournaments/phases";
import { listPlayers } from "@/lib/db/tournaments/players";
import { listPuzzleResults } from "@/lib/db/tournaments/puzzles";
import { getRoundById, listRounds } from "@/lib/db/tournaments/rounds";
import {
  MATCHES,
  parseObjectId,
  ROUNDS,
  toMatch,
  toRound,
  TournamentError,
} from "@/lib/db/tournaments/shared";

// =====================
// STANDINGS
// =====================

export type TournamentStanding = PlayerStanding & {
  displayName: string;
  discriminator?: string;
  userId?: string;
  playerStatus: TournamentPlayer["status"];
};

/**
 * Règles qui gouvernent les colonnes et les départages d'un classement : le
 * preset de statistiques et la chaîne de départage qui l'accompagne. Pour une
 * phase donnée, ce sont les siennes. Pour le classement cumulé du tournoi, ce
 * sont celles de la dernière phase qui déclare un preset : les statistiques se
 * cumulent d'une phase à l'autre, et un tournoi mélangeant des phases avec et
 * sans preset garde ainsi des colonnes lisibles jusqu'au bout. Sans aucun
 * preset, la dernière phase donne quand même ses départages — ils ne portent
 * alors que sur des critères indépendants du jeu.
 */
function resolveStandingsRules(
  phases: TournamentPhase[],
  phaseId?: string
): { preset?: GameTournamentPreset; tiebreakers: TiebreakerKey[] } {
  const rulesOf = (phase?: TournamentPhase) => {
    const preset = getPreset(phase?.statsPresetKey);
    return { preset, tiebreakers: resolveTiebreakers(phase?.tiebreakers, preset) };
  };

  if (phaseId) {
    return rulesOf(phases.find((phase) => phase.id === phaseId));
  }
  const ordered = [...phases].sort((a, b) => a.order - b.order);
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (getPreset(ordered[i].statsPresetKey)) return rulesOf(ordered[i]);
  }
  return rulesOf(ordered[ordered.length - 1]);
}

/**
 * Classement d'une phase (ou du tournoi entier si phaseId est omis), calculé
 * sur les matchs terminés uniquement. Les temps de puzzle relevés sur le
 * périmètre demandé sont cumulés et servent de dernier départage — ce qui, dans
 * une phase puzzle (sans match, donc sans point), revient à classer au temps.
 */
export async function getStandings(tournamentId: string, phaseId?: string): Promise<TournamentStanding[]> {
  const tId = parseObjectId(tournamentId, "Tournoi");

  const filter: Record<string, unknown> = { tournamentId: tId };
  if (phaseId) {
    filter.phaseId = parseObjectId(phaseId, "Phase");
  }

  const [players, matchDocs, phases, puzzleResults] = await Promise.all([
    listPlayers(tournamentId),
    db.collection<TournamentMatchDb>(MATCHES).find(filter).toArray(),
    listPhases(tournamentId),
    listPuzzleResults(tournamentId, phaseId),
  ]);

  // Cumul des temps : sur le classement d'ensemble d'un tournoi enchaînant
  // plusieurs puzzles, c'est le temps total qui départage.
  const puzzleTimes: Record<string, number> = {};
  for (const result of puzzleResults) {
    puzzleTimes[result.playerId] = (puzzleTimes[result.playerId] ?? 0) + result.durationSeconds;
  }

  // Chaque match est scoré selon la méthode de sa propre phase (le scoring
  // peut différer d'une phase à l'autre du tournoi).
  const scoringByPhaseId = new Map(phases.map((p) => [p.id, scoringForPhase(p)]));
  const { preset, tiebreakers } = resolveStandingsRules(phases, phaseId);
  const standings = calculateMultiplayerStandings(
    players.map((p) => p.id),
    matchDocs.map(toMatch),
    (match) => scoringByPhaseId.get(match.phaseId) ?? DEFAULT_MATCH_SCORING,
    preset,
    tiebreakers,
    puzzleTimes
  );

  const playersById = new Map(players.map((p) => [p.id, p]));
  return standings.map((standing) => {
    const player = playersById.get(standing.playerId);
    return {
      ...standing,
      displayName: player?.displayName ?? "Inconnu",
      discriminator: player?.discriminator,
      userId: player?.userId,
      playerStatus: player?.status ?? "registered",
    };
  });
}

// Récapitulatif d'une ronde : ses matchs (parties comprises). Le classement
// figé à l'issue de la ronde est porté par `round.standings`.
export type RoundHistoryEntry = {
  round: TournamentRound;
  matches: TournamentMatch[];
};

// Historique d'une phase : ses rondes ordonnées, chacune avec son récapitulatif.
export type PhaseHistory = {
  phase: TournamentPhase;
  rounds: RoundHistoryEntry[];
};

/**
 * Historique complet du tournoi pour le portail organisateur : les phases
 * ordonnées, et pour chacune ses rondes ordonnées avec le récapitulatif des
 * matchs/parties. Le classement à l'issue de chaque ronde n'est pas recalculé
 * ici : il est lu depuis `round.standings`, figé lors de la validation de la
 * ronde par l'organisateur (voir validateRoundStandings).
 */
export async function getTournamentRoundHistory(
  tournamentId: string
): Promise<{ phases: PhaseHistory[]; players: TournamentPlayer[] }> {
  const tId = parseObjectId(tournamentId, "Tournoi");

  const [players, phases, roundDocs, matchDocs] = await Promise.all([
    listPlayers(tournamentId),
    listPhases(tournamentId),
    db.collection<TournamentRoundDb>(ROUNDS).find({ tournamentId: tId }).sort({ number: 1 }).toArray(),
    db.collection<TournamentMatchDb>(MATCHES).find({ tournamentId: tId }).sort({ createdAt: 1 }).toArray(),
  ]);

  const rounds = roundDocs.map(toRound);
  const matches = matchDocs.map(toMatch);

  // Pré-groupe les matchs par ronde.
  const matchesByRound = new Map<string, TournamentMatch[]>();
  for (const match of matches) {
    const list = matchesByRound.get(match.roundId);
    if (list) list.push(match);
    else matchesByRound.set(match.roundId, [match]);
  }

  // Les phases sont déjà triées par ordre (order, createdAt) par listPhases.
  const phaseHistories: PhaseHistory[] = phases.map((phase) => {
    const phaseRounds = rounds
      .filter((r) => r.phaseId === phase.id)
      .sort((a, b) => a.number - b.number);
    const roundEntries: RoundHistoryEntry[] = phaseRounds.map((round) => ({
      round,
      matches: matchesByRound.get(round.id) ?? [],
    }));
    return { phase, rounds: roundEntries };
  });

  return { phases: phaseHistories, players };
}

/**
 * Calcule et fige en base le classement de la phase à l'issue d'une ronde.
 *
 * Le classement est cumulé sur les matchs terminés de la phase jusqu'à cette
 * ronde incluse (chaque phase reste autonome, ce qui respecte les top cut et
 * les méthodes de scoring propres à chaque phase). Idempotent : rappeler la
 * fonction recalcule et remplace le snapshot (bouton « recalculer »).
 *
 * La ronde doit être terminée : on ne fige pas un classement partiel.
 */
export async function validateRoundStandings(
  tournamentId: string,
  roundId: string
): Promise<TournamentRound> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const rId = parseObjectId(roundId, "Ronde");

  const round = await getRoundById(tournamentId, roundId);
  if (!round) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  if (round.status !== "completed") {
    throw new TournamentError(
      "conflict",
      "La ronde doit être terminée avant de valider son classement"
    );
  }

  const phase = await getPhaseById(tournamentId, round.phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }

  const [players, allPhases, phaseRounds, allMatchDocs, allPuzzleResults] = await Promise.all([
    listPlayers(tournamentId),
    listPhases(tournamentId),
    listRounds(tournamentId, round.phaseId),
    db.collection<TournamentMatchDb>(MATCHES).find({ tournamentId: tId }).toArray(),
    listPuzzleResults(tournamentId),
  ]);
  const playersById = new Map(players.map((p) => [p.id, p]));
  const scoringByPhaseId = new Map(allPhases.map((p) => [p.id, scoringForPhase(p)]));
  const phaseIndexById = new Map(allPhases.map((p, index) => [p.id, index]));

  // Classement cumulé : matchs de toutes les phases précédentes + les rondes de
  // la phase courante jusqu'à la ronde validée. Chaque match est scoré selon sa
  // propre phase — les points des phases précédentes sont conservés.
  const currentPhaseIndex = phaseIndexById.get(round.phaseId);
  if (currentPhaseIndex === undefined) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }
  const roundIdsUpTo = new Set(
    phaseRounds.filter((r) => r.number <= round.number).map((r) => r.id)
  );
  const allMatches = allMatchDocs.map(toMatch);
  const cumulativeMatches = allMatches.filter((m) => {
    if (m.phaseId === round.phaseId) return roundIdsUpTo.has(m.roundId);
    const index = phaseIndexById.get(m.phaseId);
    return index !== undefined && index < currentPhaseIndex;
  });
  // Temps de puzzle cumulés jusqu'à cette phase incluse : même périmètre que
  // les matchs retenus ci-dessus, pour que le classement figé se lise comme le
  // classement en direct au même instant.
  const cumulativePuzzleTimes: Record<string, number> = {};
  for (const result of allPuzzleResults) {
    const index = phaseIndexById.get(result.phaseId);
    if (index === undefined || index > currentPhaseIndex) continue;
    cumulativePuzzleTimes[result.playerId] =
      (cumulativePuzzleTimes[result.playerId] ?? 0) + result.durationSeconds;
  }

  // Ne figer que les joueurs présents dans la phase courante (jusqu'à cette
  // ronde) ; ils portent toutefois leurs points cumulés des phases précédentes.
  // Une phase puzzle n'a pas de match : ses participants sont les inscrits, et
  // ceux qui ont déjà rendu un temps même s'ils se sont retirés depuis.
  const participantIds =
    phase.type === "time-race"
      ? [
          ...new Set([
            ...players.filter((p) => p.status === "registered").map((p) => p.id),
            ...allPuzzleResults.filter((r) => r.phaseId === round.phaseId).map((r) => r.playerId),
          ]),
        ]
      : [
          ...new Set(
            cumulativeMatches
              .filter((m) => m.phaseId === round.phaseId)
              .flatMap((m) => m.players.map((p) => p.playerId))
          ),
        ];

  const roundRules = resolveStandingsRules(allPhases, round.phaseId);
  const standings: TournamentRoundStanding[] = calculateMultiplayerStandings(
    participantIds,
    cumulativeMatches,
    (m) => scoringByPhaseId.get(m.phaseId) ?? scoringForPhase(phase),
    roundRules.preset,
    roundRules.tiebreakers,
    cumulativePuzzleTimes
  ).map((standing) => {
    const player = playersById.get(standing.playerId);
    return {
      ...standing,
      displayName: player?.displayName ?? "Inconnu",
      discriminator: player?.discriminator,
      userId: player?.userId,
      playerStatus: player?.status ?? "registered",
    };
  });

  const result = await db.collection<TournamentRoundDb>(ROUNDS).findOneAndUpdate(
    { _id: rId, tournamentId: tId },
    { $set: { standings, standingsValidatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  return toRound(result);
}

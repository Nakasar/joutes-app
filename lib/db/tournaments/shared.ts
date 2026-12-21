import 'server-only';

// Ce que partagent les modules des tournois : noms de collections, erreurs du
// domaine, passage des documents aux types publics, calculs de score. Ce fichier
// ne dépend d'aucun de ses voisins, et ne s'importe que depuis ce dossier.

import { customAlphabet } from "nanoid";
import { ObjectId, WithId } from "mongodb";
import {
  DEFAULT_FIXED_SCORING,
  DEFAULT_INTERVAL_HOURS,
  DEFAULT_RANK_OFFSETS,
  Tournament,
  TournamentDb,
  TournamentGameResult,
  TournamentMatch,
  TournamentMatchDb,
  TournamentPhase,
  TournamentPhaseDb,
  TournamentPlayer,
  TournamentPlayerDb,
  TournamentResultMode,
  TournamentRound,
  TournamentRoundDb,
} from "@/lib/types/Tournament";
import { PairingMatch } from "@/lib/utils/pairing";

// Validation d'email volontairement simple : le but est de distinguer un
// email d'un nom d'utilisateur, pas de valider strictement l'adresse.
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const TOURNAMENTS = "tournaments";
export const PLAYERS = "tournament-players";
export const PHASES = "tournament-phases";
export const ROUNDS = "tournament-rounds";
export const MATCHES = "tournament-matches";
export const ANNOUNCEMENTS = "tournament-announcements";
export const PENALTIES = "tournament-penalties";
export const NOTES = "tournament-notes";
// Hauts faits attribués pendant un tournoi rattaché à une ligue. Vit ici plutôt
// que dans la ligue tant que le tournoi n'est pas clos : jusqu'à la clôture,
// l'organisateur peut encore se raviser sans toucher au classement de la ligue.
export const FEAT_AWARDS = "tournament-feat-awards";
export const ACTIVITY = "tournament-activity";
// Temps relevés sur les phases chronométrées (type `time-race`). Le type de
// phase porte un nom générique — d'autres épreuves au chrono pourront s'y
// ranger — mais le seul format proposé aujourd'hui est le puzzle, d'où le nom
// de la collection et du vocabulaire alentour.
export const PUZZLE_RESULTS = "tournament-puzzle-results";
// Tables attribuées aux joueurs pendant une phase puzzle. Un puzzle n'a pas de
// match, et donc rien qui porte un numéro de table : le siège est attaché au
// joueur lui-même, un par (phase, joueur).
export const PUZZLE_SEATS = "tournament-puzzle-seats";

// Nombre d'événements conservés dans le journal d'activité d'un tournoi. Les
// plus anciens sont purgés à l'écriture : le journal est un fil de suivi en
// direct, pas un historique exhaustif.
export const ACTIVITY_KEEP = 200;

// Code de participation : 9 caractères alphanumériques majuscules (nanoid).
const joinCodeAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const generateJoinCodeValue = customAlphabet(joinCodeAlphabet, 9);

// Code de l'écran de salle : 6 caractères, sur le même alphabet. La longueur
// diffère volontairement de celle du code de participation — les deux se
// résolvent depuis /t/:code, et deux longueurs disjointes garantissent qu'un
// code ne peut jamais désigner les deux à la fois, sans arbitrage à écrire.
// Plus court aussi parce qu'il se tape sur la machine du vidéoprojecteur.
export const generateLiveCodeValue = customAlphabet(joinCodeAlphabet, 6);

// Les unicités dont dépend ce module (numéro de ronde, sièges et temps de
// puzzle, codes de participation et d'écran) sont des index déclarés dans
// `lib/db/indexes/guarantees.ts` : une écriture concurrente échoue en E11000.
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  );
}

// Domain errors carry a stable code so API routes can map them to HTTP statuses
// without string-matching French messages.
export class TournamentError extends Error {
  constructor(
    public code: "not-found" | "forbidden" | "conflict" | "invalid",
    message: string
  ) {
    super(message);
    this.name = "TournamentError";
  }
}

export function toTournament(doc: WithId<TournamentDb>): Tournament {
  return {
    id: doc._id.toString(),
    name: doc.name,
    eventId: doc.eventId,
    leagueId: doc.leagueId,
    gameId: doc.gameId,
    // Jeu hors catalogue. Sans cette ligne le nom est écrit puis perdu à la
    // relecture : le tournoi s'affiche sans jeu alors qu'un nom a été saisi.
    customGameName: doc.customGameName,
    status: doc.status,
    currentPhaseId: doc.currentPhaseId,
    joinCode: doc.joinCode,
    liveCode: doc.liveCode,
    timer: doc.timer,
    stopwatch: doc.stopwatch,
    liveDisplay: doc.liveDisplay,
    location: doc.location,
    startsAt: doc.startsAt,
    capacity: doc.capacity,
    settings: {
      allowSelfReporting: doc.settings.allowSelfReporting,
      requireConfirmation: doc.settings.requireConfirmation,
      // Défaut pour les tournois créés avant l'ajout du mode pré-inscription.
      preRegistration: doc.settings.preRegistration ?? false,
      firstTableNumber: doc.settings.firstTableNumber,
    },
    createdBy: doc.createdBy,
    organizerIds: doc.organizerIds,
    // Défaut pour les tournois créés avant l'introduction des arbitres.
    judgeIds: doc.judgeIds ?? [],
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    // Défauts pour les formulaires enregistrés avant l'ajout d'un réglage :
    // le document en base peut être plus ancien que le type.
    registrationForm: doc.registrationForm && {
      ...doc.registrationForm,
      playerEditable: doc.registrationForm.playerEditable ?? true,
      lateSubmissions: doc.registrationForm.lateSubmissions ?? false,
    },
  };
}

export function toPlayer(doc: WithId<TournamentPlayerDb>): TournamentPlayer {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    userId: doc.userId,
    displayName: doc.displayName,
    discriminator: doc.discriminator,
    seed: doc.seed,
    fixedTableNumber: doc.fixedTableNumber,
    // Statuts connus conservés ; l'ancienne valeur "active" (avant renommage)
    // et toute valeur inattendue sont normalisées en "registered".
    status:
      doc.status === "dropped" || doc.status === "pre-registered" ? doc.status : "registered",
    checkedInAt: doc.checkedInAt,
    decklist: doc.decklist,
    formAnswers: doc.formAnswers,
    syncKey: doc.syncKey,
    addedBy: doc.addedBy,
    createdAt: doc.createdAt,
  };
}

// Retire d'un joueur ce qui ne doit pas sortir vers un non-organisateur : le
// secret de synchronisation, et les réponses au formulaire d'inscription
// (privées — un joueur ne voit que les siennes, servies par la route dédiée).
export function sanitizePlayer(
  player: TournamentPlayer
): Omit<TournamentPlayer, "syncKey" | "formAnswers"> {
  const { syncKey: _syncKey, formAnswers: _formAnswers, ...rest } = player;
  return rest;
}

// Convertit l'ancien champ matchFormat (BO1..BO5) en best-of-n pour les phases
// créées avant l'introduction de bestOf.
function legacyMatchFormatToBestOf(matchFormat: unknown): number | undefined {
  if (typeof matchFormat !== "string") return undefined;
  const map: Record<string, number> = { BO1: 1, BO2: 2, BO3: 3, BO5: 5 };
  return map[matchFormat];
}

export function toPhase(doc: WithId<TournamentPhaseDb> & { matchFormat?: string }): TournamentPhase {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    name: doc.name,
    type: doc.type,
    // Défauts pour les phases créées avant l'ajout de ces champs.
    bestOf: doc.bestOf ?? legacyMatchFormatToBestOf(doc.matchFormat) ?? 1,
    resultMode: doc.resultMode ?? "selection",
    scoringMethod: doc.scoringMethod ?? "fixed",
    fixedScoring: doc.fixedScoring ?? DEFAULT_FIXED_SCORING,
    rankOffsets: doc.rankOffsets ?? DEFAULT_RANK_OFFSETS,
    eliminationSeeding: doc.eliminationSeeding ?? "standings",
    bracketSeeding: doc.bracketSeeding ?? "opposite",
    swissPairing: doc.swissPairing ?? "ranked",
    pacing: doc.pacing ?? "live",
    intervalHours: doc.intervalHours ?? DEFAULT_INTERVAL_HOURS,
    deadlineResolution: doc.deadlineResolution ?? "double-loss",
    statsPresetKey: doc.statsPresetKey,
    tiebreakers: doc.tiebreakers,
    requireMatchStats: doc.requireMatchStats ?? false,
    scenarios: doc.scenarios,
    plannedRounds: doc.plannedRounds,
    topCut: doc.topCut,
    minPlayersPerMatch: doc.minPlayersPerMatch ?? 2,
    maxPlayersPerMatch: doc.maxPlayersPerMatch ?? 2,
    order: doc.order,
    status: doc.status,
    entryDroppedPlayerIds: doc.entryDroppedPlayerIds,
    createdAt: doc.createdAt,
  };
}

export function toRound(doc: WithId<TournamentRoundDb>): TournamentRound {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    phaseId: doc.phaseId.toString(),
    number: doc.number,
    status: doc.status,
    standings: doc.standings,
    standingsValidatedAt: doc.standingsValidatedAt,
    opensAt: doc.opensAt,
    deadlineAt: doc.deadlineAt,
    remindersSentAt: doc.remindersSentAt,
    roundCompleteNotifiedAt: doc.roundCompleteNotifiedAt,
    scenario: doc.scenario,
    createdAt: doc.createdAt,
    completedAt: doc.completedAt,
  };
}

export function toMatch(doc: WithId<TournamentMatchDb>): TournamentMatch {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    phaseId: doc.phaseId.toString(),
    roundId: doc.roundId.toString(),
    players: doc.players,
    games: doc.games ?? [],
    winnerIds: doc.winnerIds ?? [],
    resolution: doc.resolution ?? "played",
    bracketPosition: doc.bracketPosition,
    tableNumber: doc.tableNumber,
    extensionSeconds: doc.extensionSeconds,
    status: doc.status,
    reportedBy: doc.reportedBy,
    confirmedBy: doc.confirmedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

// Vue 2-joueurs d'un match, pour la génération de pairings (les phases
// swiss/bracket ne produisent que des matchs à 1 ou 2 joueurs — un seul
// joueur étant un BYE). Refuse les matchs multijoueurs plutôt que de les
// tronquer silencieusement, ce qui fausserait pairings et classements.
export function toPairingMatch(match: TournamentMatch): PairingMatch {
  if (match.players.length > 2) {
    throw new TournamentError(
      "conflict",
      "Cette phase contient des matchs multijoueurs, incompatibles avec la génération de pairings 2 joueurs"
    );
  }
  if (match.players.length === 0) {
    // Un match sans joueur est un document corrompu : mieux vaut échouer
    // explicitement que de fausser silencieusement pairings et classements.
    throw new TournamentError("conflict", `Le match ${match.id} ne contient aucun joueur`);
  }
  const [p1, p2] = match.players;
  return {
    matchId: match.id,
    player1Id: p1?.playerId ?? "",
    player2Id: p2?.playerId ?? null,
    player1Score: p1?.score ?? 0,
    player2Score: p2?.score ?? 0,
    winnerId: match.winnerIds[0] ?? null,
    status: match.status,
    bracketPosition: match.bracketPosition,
  };
}

export function parseObjectId(id: string, resource: string): ObjectId {
  if (!ObjectId.isValid(id)) {
    throw new TournamentError("not-found", `${resource} non trouvé`);
  }
  return new ObjectId(id);
}

// Nombre de parties à gagner pour remporter un best-of-n.
function winsNeeded(bestOf: number): number {
  return Math.floor(bestOf / 2) + 1;
}

// Parties créditées au joueur unique d'un BYE (victoire nette du best-of).
export function byeWinScore(bestOf: number): number {
  return winsNeeded(bestOf);
}

// Déduit, d'une liste de parties, le vainqueur de chaque partie (mode points :
// score le plus élevé, égalité = nulle) et le nombre de parties gagnées par
// chaque joueur du match.
export function tallyGames(
  games: TournamentGameResult[],
  matchPlayerIds: string[],
  resultMode: TournamentResultMode,
  statKeys: string[] = []
): { normalizedGames: TournamentGameResult[]; gamesWonByPlayer: Map<string, number> } {
  const gamesWonByPlayer = new Map<string, number>(matchPlayerIds.map((id) => [id, 0]));

  // Statistiques secondaires d'une partie, réduites aux joueurs du match et aux
  // clés du preset. Absentes = la phase n'en relève pas, ou rien n'a été saisi.
  const normalizeStats = (
    stats: Record<string, Record<string, number>> | undefined
  ): Record<string, Record<string, number>> | undefined => {
    if (statKeys.length === 0 || !stats) return undefined;
    const normalized: Record<string, Record<string, number>> = {};
    for (const playerId of matchPlayerIds) {
      const playerStats = stats[playerId];
      if (!playerStats) continue;
      normalized[playerId] = Object.fromEntries(
        statKeys.map((key) => [key, playerStats[key] ?? 0])
      );
    }
    return Object.keys(normalized).length > 0 ? normalized : undefined;
  };

  const normalizedGames: TournamentGameResult[] = games.map((game) => {
    let winnerId: string | null | undefined = game.winnerId ?? null;
    const stats = normalizeStats(game.stats);

    if (resultMode === "points") {
      const points = game.points ?? {};
      let best = -Infinity;
      let leaders: string[] = [];
      for (const playerId of matchPlayerIds) {
        const value = points[playerId] ?? 0;
        if (value > best) {
          best = value;
          leaders = [playerId];
        } else if (value === best) {
          leaders.push(playerId);
        }
      }
      // Un seul leader = vainqueur ; égalité en tête = partie nulle.
      winnerId = leaders.length === 1 ? leaders[0] : null;
      const normalizedPoints: Record<string, number> = {};
      for (const playerId of matchPlayerIds) normalizedPoints[playerId] = points[playerId] ?? 0;
      const won = winnerId;
      if (won) gamesWonByPlayer.set(won, (gamesWonByPlayer.get(won) ?? 0) + 1);
      return { winnerId, points: normalizedPoints, ...(stats ? { stats } : {}) };
    }

    if (winnerId) {
      gamesWonByPlayer.set(winnerId, (gamesWonByPlayer.get(winnerId) ?? 0) + 1);
    }
    return { winnerId: winnerId ?? null, ...(stats ? { stats } : {}) };
  });

  return { normalizedGames, gamesWonByPlayer };
}

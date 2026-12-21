import 'server-only';

// Phases d'un tournoi.

import db from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import {
  DEFAULT_FIXED_SCORING,
  DEFAULT_INTERVAL_HOURS,
  DEFAULT_RANK_OFFSETS,
  TournamentBracketSeeding,
  TournamentDb,
  TournamentDeadlineResolution,
  TournamentEliminationSeeding,
  TournamentFixedScoring,
  TournamentPhase,
  TournamentPhaseDb,
  TournamentPhasePacing,
  TournamentResultMode,
  TournamentScenario,
  TournamentScoringMethod,
  TournamentSwissPairing,
} from "@/lib/types/Tournament";
import { type TiebreakerKey } from "@/lib/tournaments/game-presets";
import {
  MATCHES,
  parseObjectId,
  PHASES,
  PUZZLE_RESULTS,
  PUZZLE_SEATS,
  ROUNDS,
  toPhase,
  TournamentError,
  TOURNAMENTS,
} from "@/lib/db/tournaments/shared";

// =====================
// PHASES
// =====================

export async function listPhases(tournamentId: string): Promise<TournamentPhase[]> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const docs = await db
    .collection<TournamentPhaseDb>(PHASES)
    .find({ tournamentId: _id })
    .sort({ order: 1, createdAt: 1 })
    .toArray();
  return docs.map(toPhase);
}

export async function getPhaseById(tournamentId: string, phaseId: string): Promise<TournamentPhase | null> {
  if (!ObjectId.isValid(tournamentId) || !ObjectId.isValid(phaseId)) return null;
  const doc = await db.collection<TournamentPhaseDb>(PHASES).findOne({
    _id: new ObjectId(phaseId),
    tournamentId: new ObjectId(tournamentId),
  });
  return doc ? toPhase(doc) : null;
}

// L'élimination directe est intrinsèquement 2 joueurs : on refuse tout autre
// intervalle sur une phase bracket.
function assertPlayerBoundsForType(
  type: TournamentPhase["type"],
  min: number,
  max: number
): void {
  if (min < 2 || max < min) {
    throw new TournamentError("invalid", "Bornes de joueurs par match invalides");
  }
  if (type === "bracket" && (min !== 2 || max !== 2)) {
    throw new TournamentError("invalid", "Une phase à élimination directe n'accepte que des matchs à 2 joueurs");
  }
}

// Une phase chronométrée n'apparie personne : elle n'a ni match ni table, et
// son unique ronde n'existe que pour donner un contenant aux temps relevés.
export function phaseGeneratesMatches(type: TournamentPhase["type"]): boolean {
  return type !== "freeform" && type !== "time-race";
}

export async function addPhase(
  tournamentId: string,
  data: {
    name: string;
    type: TournamentPhase["type"];
    bestOf?: number;
    resultMode?: TournamentResultMode;
    scoringMethod?: TournamentScoringMethod;
    fixedScoring?: TournamentFixedScoring;
    rankOffsets?: number[];
    eliminationSeeding?: TournamentEliminationSeeding;
    bracketSeeding?: TournamentBracketSeeding;
    swissPairing?: TournamentSwissPairing;
    pacing?: TournamentPhasePacing;
    intervalHours?: number;
    deadlineResolution?: TournamentDeadlineResolution;
    statsPresetKey?: string;
    tiebreakers?: TiebreakerKey[];
    requireMatchStats?: boolean;
    scenarios?: TournamentScenario[];
    plannedRounds?: number;
    topCut?: number;
    minPlayersPerMatch?: number;
    maxPlayersPerMatch?: number;
    order?: number;
  }
): Promise<TournamentPhase> {
  const _id = parseObjectId(tournamentId, "Tournoi");

  const minPlayersPerMatch = data.minPlayersPerMatch ?? 2;
  const maxPlayersPerMatch = data.maxPlayersPerMatch ?? 2;
  assertPlayerBoundsForType(data.type, minPlayersPerMatch, maxPlayersPerMatch);

  let order = data.order;
  if (order === undefined) {
    const last = await db
      .collection<TournamentPhaseDb>(PHASES)
      .find({ tournamentId: _id })
      .sort({ order: -1 })
      .limit(1)
      .toArray();
    order = last.length > 0 ? last[0].order + 1 : 0;
  }

  const doc: TournamentPhaseDb = {
    tournamentId: _id,
    name: data.name,
    type: data.type,
    bestOf: data.bestOf ?? 1,
    resultMode: data.resultMode ?? "selection",
    scoringMethod: data.scoringMethod ?? "fixed",
    fixedScoring: data.fixedScoring ?? DEFAULT_FIXED_SCORING,
    rankOffsets: data.rankOffsets ?? DEFAULT_RANK_OFFSETS,
    eliminationSeeding: data.eliminationSeeding ?? "standings",
    bracketSeeding: data.bracketSeeding ?? "opposite",
    swissPairing: data.swissPairing ?? "ranked",
    pacing: data.pacing ?? "live",
    intervalHours: data.intervalHours ?? DEFAULT_INTERVAL_HOURS,
    deadlineResolution: data.deadlineResolution ?? "double-loss",
    statsPresetKey: data.statsPresetKey,
    tiebreakers: data.tiebreakers,
    requireMatchStats: data.requireMatchStats ?? false,
    scenarios: data.scenarios,
    plannedRounds: data.plannedRounds,
    topCut: data.topCut,
    minPlayersPerMatch,
    maxPlayersPerMatch,
    order,
    status: "not-started",
    createdAt: new Date(),
  };

  const result = await db.collection<TournamentPhaseDb>(PHASES).insertOne(doc);
  return toPhase({ ...doc, _id: result.insertedId });
}

export async function updatePhase(
  tournamentId: string,
  phaseId: string,
  updates: {
    name?: string;
    type?: TournamentPhase["type"];
    bestOf?: number;
    resultMode?: TournamentResultMode;
    scoringMethod?: TournamentScoringMethod;
    fixedScoring?: TournamentFixedScoring;
    rankOffsets?: number[];
    eliminationSeeding?: TournamentEliminationSeeding;
    bracketSeeding?: TournamentBracketSeeding;
    swissPairing?: TournamentSwissPairing;
    pacing?: TournamentPhasePacing;
    intervalHours?: number;
    deadlineResolution?: TournamentDeadlineResolution;
    statsPresetKey?: string | null;
    tiebreakers?: TiebreakerKey[] | null;
    requireMatchStats?: boolean;
    scenarios?: TournamentScenario[] | null;
    plannedRounds?: number | null;
    topCut?: number | null;
    minPlayersPerMatch?: number;
    maxPlayersPerMatch?: number;
    order?: number;
    status?: TournamentPhase["status"];
  }
): Promise<TournamentPhase> {
  const phase = await getPhaseById(tournamentId, phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }

  if (updates.type !== undefined && updates.type !== phase.type && phase.status !== "not-started") {
    throw new TournamentError("conflict", "Le type de phase ne peut pas être modifié une fois la phase démarrée");
  }

  // Valide les bornes de joueurs résultantes contre le type résultant.
  const nextType = updates.type ?? phase.type;
  const nextMin = updates.minPlayersPerMatch ?? phase.minPlayersPerMatch;
  const nextMax = updates.maxPlayersPerMatch ?? phase.maxPlayersPerMatch;
  if (
    updates.type !== undefined ||
    updates.minPlayersPerMatch !== undefined ||
    updates.maxPlayersPerMatch !== undefined
  ) {
    assertPlayerBoundsForType(nextType, nextMin, nextMax);
  }

  const set: Record<string, unknown> = {};
  const unset: Record<string, ""> = {};
  if (updates.name !== undefined) set.name = updates.name;
  if (updates.type !== undefined) set.type = updates.type;
  if (updates.bestOf !== undefined) set.bestOf = updates.bestOf;
  if (updates.resultMode !== undefined) set.resultMode = updates.resultMode;
  if (updates.scoringMethod !== undefined) set.scoringMethod = updates.scoringMethod;
  if (updates.fixedScoring !== undefined) set.fixedScoring = updates.fixedScoring;
  if (updates.rankOffsets !== undefined) set.rankOffsets = updates.rankOffsets;
  if (updates.eliminationSeeding !== undefined) set.eliminationSeeding = updates.eliminationSeeding;
  if (updates.bracketSeeding !== undefined) set.bracketSeeding = updates.bracketSeeding;
  if (updates.swissPairing !== undefined) set.swissPairing = updates.swissPairing;
  if (updates.pacing !== undefined) set.pacing = updates.pacing;
  if (updates.intervalHours !== undefined) set.intervalHours = updates.intervalHours;
  if (updates.deadlineResolution !== undefined) set.deadlineResolution = updates.deadlineResolution;
  if (updates.statsPresetKey === null) {
    unset.statsPresetKey = "";
  } else if (updates.statsPresetKey !== undefined) {
    set.statsPresetKey = updates.statsPresetKey;
  }
  // null retire la chaîne choisie : la phase repart sur les départages de son
  // preset. Un tableau vide, lui, est un choix — aucun départage du tout.
  if (updates.tiebreakers === null) {
    unset.tiebreakers = "";
  } else if (updates.tiebreakers !== undefined) {
    set.tiebreakers = updates.tiebreakers;
  }
  if (updates.requireMatchStats !== undefined) set.requireMatchStats = updates.requireMatchStats;
  if (updates.scenarios === null) {
    unset.scenarios = "";
  } else if (updates.scenarios !== undefined) {
    set.scenarios = updates.scenarios;
  }
  if (updates.plannedRounds === null) {
    unset.plannedRounds = "";
  } else if (updates.plannedRounds !== undefined) {
    set.plannedRounds = updates.plannedRounds;
  }
  if (updates.topCut === null) {
    unset.topCut = "";
  } else if (updates.topCut !== undefined) {
    set.topCut = updates.topCut;
  }
  if (updates.minPlayersPerMatch !== undefined) set.minPlayersPerMatch = updates.minPlayersPerMatch;
  if (updates.maxPlayersPerMatch !== undefined) set.maxPlayersPerMatch = updates.maxPlayersPerMatch;
  if (updates.order !== undefined) set.order = updates.order;
  if (updates.status !== undefined) set.status = updates.status;

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;
  if (Object.keys(update).length === 0) return phase;

  const result = await db.collection<TournamentPhaseDb>(PHASES).findOneAndUpdate(
    { _id: new ObjectId(phaseId), tournamentId: new ObjectId(tournamentId) },
    update,
    { returnDocument: "after" }
  );

  if (!result) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }
  return toPhase(result);
}

export async function deletePhase(tournamentId: string, phaseId: string): Promise<void> {
  const phase = await getPhaseById(tournamentId, phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }
  if (phase.status !== "not-started") {
    throw new TournamentError("conflict", "Impossible de supprimer une phase déjà démarrée ou terminée");
  }

  const tId = new ObjectId(tournamentId);
  const pId = new ObjectId(phaseId);
  await db.collection<TournamentPhaseDb>(PHASES).deleteOne({ _id: pId, tournamentId: tId });
  await db.collection(ROUNDS).deleteMany({ tournamentId: tId, phaseId: pId });
  await db.collection(MATCHES).deleteMany({ tournamentId: tId, phaseId: pId });
  await db.collection(PUZZLE_RESULTS).deleteMany({ tournamentId: tId, phaseId: pId });
  await db.collection(PUZZLE_SEATS).deleteMany({ tournamentId: tId, phaseId: pId });
  await db
    .collection<TournamentDb>(TOURNAMENTS)
    .updateOne({ _id: tId, currentPhaseId: phaseId }, { $unset: { currentPhaseId: "" } });
}

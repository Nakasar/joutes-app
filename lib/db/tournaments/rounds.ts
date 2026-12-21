import 'server-only';

// Rondes : appariements, tables, échéances, réouverture.

import { DateTime } from "luxon";
import db from "@/lib/mongodb";
import { ObjectId, WithId } from "mongodb";
import {
  TournamentDb,
  TournamentEliminationSeeding,
  TournamentMatch,
  TournamentMatchDb,
  TournamentMatchPlayer,
  TournamentPhase,
  TournamentPhaseDb,
  TournamentPlayer,
  TournamentPlayerDb,
  TournamentRound,
  TournamentRoundDb,
  TournamentScenario,
} from "@/lib/types/Tournament";
import {
  chunkIntoPods,
  generateBracketPosition,
  generateEliminationBracket,
  generateNextBracketRound,
  generateSwissPairings,
  PairingResult,
  PlayerStanding,
  shuffleArray,
} from "@/lib/utils/pairing";
import { getPreset, resolveTiebreakers } from "@/lib/tournaments/game-presets";
import { calculateMultiplayerStandings, scoringForPhase } from "@/lib/tournaments/standings";
import { requireTournament } from "@/lib/db/tournaments/core";
import { deleteFeatAwardsOfMatches } from "@/lib/db/tournaments/follow-up";
import { getPhaseById, listPhases, updatePhase } from "@/lib/db/tournaments/phases";
import { listPlayers } from "@/lib/db/tournaments/players";
import { listPuzzleResults } from "@/lib/db/tournaments/puzzles";
import {
  byeWinScore,
  isDuplicateKeyError,
  MATCHES,
  parseObjectId,
  PHASES,
  PLAYERS,
  ROUNDS,
  toMatch,
  toPairingMatch,
  toRound,
  TournamentError,
  TOURNAMENTS,
} from "@/lib/db/tournaments/shared";

// =====================
// ROUNDS
// =====================

export async function listRounds(tournamentId: string, phaseId?: string): Promise<TournamentRound[]> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const filter: Record<string, unknown> = { tournamentId: _id };
  if (phaseId) {
    filter.phaseId = parseObjectId(phaseId, "Phase");
  }
  const docs = await db
    .collection<TournamentRoundDb>(ROUNDS)
    .find(filter)
    .sort({ number: 1 })
    .toArray();
  return docs.map(toRound);
}

export async function getRoundById(tournamentId: string, roundId: string): Promise<TournamentRound | null> {
  if (!ObjectId.isValid(tournamentId) || !ObjectId.isValid(roundId)) return null;
  const doc = await db.collection<TournamentRoundDb>(ROUNDS).findOne({
    _id: new ObjectId(roundId),
    tournamentId: new ObjectId(tournamentId),
  });
  return doc ? toRound(doc) : null;
}

async function listPhaseMatches(tournamentId: ObjectId, phaseId: ObjectId): Promise<TournamentMatch[]> {
  // Tiebreak sur _id : les matchs d'une même ronde partagent le même createdAt
  // (insertMany), l'_id garantit l'ordre d'insertion (ordre du bracket).
  const docs = await db
    .collection<TournamentMatchDb>(MATCHES)
    .find({ tournamentId, phaseId })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  return docs.map(toMatch);
}

export async function listMatchesByPhase(
  tournamentId: string,
  phaseId: string
): Promise<TournamentMatch[]> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(phaseId, "Phase");
  return listPhaseMatches(tId, pId);
}

/** Tous les matchs du tournoi, toutes phases et rondes confondues (export, impression). */
export async function listMatchesByTournament(tournamentId: string): Promise<TournamentMatch[]> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const docs = await db
    .collection<TournamentMatchDb>(MATCHES)
    .find({ tournamentId: tId })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  return docs.map(toMatch);
}

// Borne supérieure des numéros de table, alignée sur les validations (schéma
// Zod et inputs UI) : au-delà, un match reste simplement sans table.
const MAX_TABLE_NUMBER = 9999;

/**
 * Attribue les numéros de table d'une série de matchs (groupes de joueurs) :
 * les tables fixes des joueurs priment (choix aléatoire si plusieurs joueurs à
 * table fixe se rencontrent), les autres matchs prennent les numéros
 * séquentiels à partir de `firstTable` en sautant les numéros déjà pris.
 * Les BYE (1 joueur) n'ont pas de table.
 */
export function assignTableNumbers(
  groups: string[][],
  playersById: Map<string, TournamentPlayer>,
  firstTable: number,
  alreadyUsed: Iterable<number> = []
): (number | undefined)[] {
  const used = new Set<number>(alreadyUsed);
  const tables: (number | undefined)[] = new Array(groups.length).fill(undefined);

  // 1er passage : tables fixes des joueurs. Une table fixe déjà attribuée à un
  // autre match de la ronde n'est pas réutilisée (pas de doublon) : le match
  // retombe alors sur la numérotation séquentielle.
  groups.forEach((group, i) => {
    if (group.length === 1) return;
    const fixed = group
      .map((playerId) => playersById.get(playerId)?.fixedTableNumber)
      .filter((n): n is number => typeof n === "number" && !used.has(n));
    if (fixed.length > 0) {
      const table = fixed[Math.floor(Math.random() * fixed.length)];
      tables[i] = table;
      used.add(table);
    }
  });

  // 2e passage : numérotation séquentielle en sautant les tables prises,
  // bornée à MAX_TABLE_NUMBER (au-delà, pas de table).
  let next = firstTable;
  groups.forEach((group, i) => {
    if (group.length === 1 || tables[i] !== undefined) return;
    while (used.has(next)) next++;
    if (next > MAX_TABLE_NUMBER) return;
    tables[i] = next;
    used.add(next);
  });

  return tables;
}

/**
 * Scénario attribué à une ronde : le pool de la phase est parcouru dans l'ordre
 * et recommence au début s'il y a plus de rondes que de scénarios (une ligue
 * peut tourner sur trois missions pendant six intervalles).
 */
function scenarioForRound(phase: TournamentPhase, roundNumber: number): TournamentScenario | undefined {
  const scenarios = phase.scenarios;
  if (!scenarios || scenarios.length === 0) return undefined;
  return scenarios[(roundNumber - 1) % scenarios.length];
}

/**
 * Crée la ronde suivante d'une phase, avec génération automatique des matchs
 * (pairings suisses ou bracket). Pour une phase freeform, crée une ronde vide
 * dans laquelle l'organisateur ajoute ses matchs manuellement ; pour une phase
 * puzzle, une ronde vide unique, qui n'ancre que le chronomètre et les temps.
 */
export async function createNextRound(
  tournamentId: string,
  phaseId: string,
  createdBy: string
): Promise<{ round: TournamentRound; matches: TournamentMatch[] }> {
  const tId = parseObjectId(tournamentId, "Tournoi");

  const phase = await getPhaseById(tournamentId, phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }
  if (phase.status === "completed") {
    throw new TournamentError("conflict", "Cette phase est terminée");
  }
  const pId = new ObjectId(phaseId);

  const existingRounds = await listRounds(tournamentId, phaseId);
  const lastRound = existingRounds[existingRounds.length - 1];
  const roundNumber = (lastRound?.number ?? 0) + 1;

  const phaseMatches = await listPhaseMatches(tId, pId);

  // La ronde précédente doit être terminée (tous ses matchs "completed").
  if (lastRound) {
    const lastRoundMatches = phaseMatches.filter((m) => m.roundId === lastRound.id);
    const allCompleted = lastRoundMatches.every((m) => m.status === "completed");
    if (!allCompleted) {
      throw new TournamentError(
        "conflict",
        `Tous les matchs de la ronde ${lastRound.number} doivent être terminés avant de créer la ronde suivante`
      );
    }
  }

  if (phase.plannedRounds && roundNumber > phase.plannedRounds) {
    throw new TournamentError("conflict", `Toutes les rondes (${phase.plannedRounds}) ont déjà été créées`);
  }

  // Une phase puzzle porte un puzzle, chronométré depuis son démarrage : sa
  // ronde unique n'est là que pour ancrer la phase dans le déroulé du tournoi.
  // Plusieurs puzzles = plusieurs phases, chacune avec son chronomètre.
  if (phase.type === "time-race" && lastRound) {
    throw new TournamentError("conflict", "Une phase de puzzle ne comporte qu'une seule ronde");
  }

  const players = await listPlayers(tournamentId);
  const activePlayerIds = players.filter((p) => p.status === "registered").map((p) => p.id);
  const activeSet = new Set(activePlayerIds);

  const minPlayers = phase.minPlayersPerMatch;
  const maxPlayers = phase.maxPlayersPerMatch;

  // Classement cumulé sur tout le tournoi (toutes phases), chaque match scoré
  // selon sa propre phase : les points des phases précédentes sont conservés et
  // pris en compte pour l'appariement, le seeding et la qualification top cut.
  const allPhases = await listPhases(tournamentId);
  const scoringByPhaseId = new Map(allPhases.map((p) => [p.id, scoringForPhase(p)]));
  const allMatches = (
    await db.collection<TournamentMatchDb>(MATCHES).find({ tournamentId: tId }).toArray()
  ).map(toMatch);
  const phasePreset = getPreset(phase.statsPresetKey);
  const phaseTiebreakers = resolveTiebreakers(phase.tiebreakers, phasePreset);
  // Temps de puzzle de tout le tournoi : après une phase puzzle, c'est le seul
  // critère qui distingue les joueurs (aucun match, donc aucun point), et il
  // doit donc porter le seeding d'entrée de la phase suivante.
  const puzzleTimes: Record<string, number> = {};
  for (const result of await listPuzzleResults(tournamentId)) {
    puzzleTimes[result.playerId] = (puzzleTimes[result.playerId] ?? 0) + result.durationSeconds;
  }
  const cumulativeStandings = (ids: string[]): PlayerStanding[] =>
    calculateMultiplayerStandings(
      ids,
      allMatches,
      (match) => scoringByPhaseId.get(match.phaseId) ?? scoringForPhase(phase),
      phasePreset,
      phaseTiebreakers,
      puzzleTimes
    );
  const cumulativeRank = (ids: string[]): string[] =>
    cumulativeStandings(ids).map((s) => s.playerId);

  // Joueurs déjà exemptés au moins une fois : le BYE va en priorité à ceux qui
  // n'en ont pas encore eu. Les BYE de toutes les phases comptent — un joueur
  // exempté en phase suisse ne doit pas l'être à nouveau juste après.
  const playersWithBye = new Set(
    allMatches.filter((m) => m.players.length === 1).map((m) => m.players[0].playerId)
  );

  // Chaque groupe = les joueurs d'un match à créer ; un groupe de taille 1
  // est un BYE. Uniformise pairings 2-joueurs (bracket, suisse en duel) et
  // pods multijoueurs (suisse/élimination).
  const pairingsToGroups = (pairings: PairingResult[]): string[][] =>
    pairings.map((p) => (p.player2Id === null ? [p.player1Id] : [p.player1Id, p.player2Id]));

  // Ordonne un ensemble de joueurs pour l'appariement : soit aléatoirement,
  // soit selon le classement cumulé multi-phases.
  const orderPlayers = (ids: string[], seeding: TournamentEliminationSeeding): string[] =>
    seeding === "random" ? shuffleArray([...ids]) : cumulativeRank(ids);

  // Ensemble qualifié à l'entrée de la phase : classé par le classement cumulé
  // (points de toutes les phases précédentes), puis limité au top cut éventuel.
  const qualifiedEntryPlayers = (): string[] => {
    const ranked = cumulativeRank(activePlayerIds);
    return phase.topCut && phase.topCut < ranked.length ? ranked.slice(0, phase.topCut) : ranked;
  };

  let groups: string[][] = [];

  if (phase.type === "swiss") {
    // Champ de la phase : ensemble qualifié en ronde 1, puis les participants
    // encore actifs pour les rondes suivantes.
    const field = lastRound
      ? [...new Set(phaseMatches.flatMap((m) => m.players.map((p) => p.playerId)))].filter((id) =>
          activeSet.has(id)
        )
      : qualifiedEntryPlayers();
    if (field.length < minPlayers) {
      throw new TournamentError("invalid", `Au moins ${minPlayers} joueurs actifs sont requis`);
    }
    if (minPlayers === 2 && maxPlayers === 2) {
      // Duel : appariement suisse classique (évitement des re-matchs sur la
      // phase, ordre de classement cumulé multi-phases). En mode
      // « random-in-bracket », les points cumulés servent à constituer les
      // groupes dans lesquels l'appariement est tiré au sort.
      const standings = cumulativeStandings(field);
      const matchPointsById = new Map(standings.map((s) => [s.playerId, s.matchPoints]));
      groups = pairingsToGroups(
        generateSwissPairings(field, phaseMatches.map(toPairingMatch), roundNumber, {
          rankedOrder: standings.map((s) => s.playerId),
          mode: phase.swissPairing,
          matchPointsOf: (playerId) => matchPointsById.get(playerId) ?? 0,
          playersWithBye,
        })
      );
    } else {
      // Pods multijoueurs : ordre aléatoire en ronde 1, sinon par classement.
      const ordered = roundNumber === 1 ? shuffleArray([...field]) : orderPlayers(field, "standings");
      groups = chunkIntoPods(ordered, minPlayers, maxPlayers);
    }
  } else if (phase.type === "elimination") {
    // Seuls les vainqueurs de la ronde précédente avancent ; ré-appariement
    // selon le classement ou aléatoire (eliminationSeeding).
    let field: string[];
    if (lastRound) {
      const lastRoundMatches = phaseMatches.filter((m) => m.roundId === lastRound.id);
      field = [...new Set(lastRoundMatches.flatMap((m) => m.winnerIds))].filter((id) => activeSet.has(id));
      if (field.length <= 1) {
        throw new TournamentError("conflict", "Un seul joueur reste en lice : la phase est terminée");
      }
    } else {
      field = qualifiedEntryPlayers();
      if (field.length < 2) {
        throw new TournamentError("invalid", "Au moins 2 joueurs actifs sont requis");
      }
    }
    groups = chunkIntoPods(orderPlayers(field, phase.eliminationSeeding), minPlayers, maxPlayers);
  } else if (phase.type === "bracket") {
    // Bracket : arbre figé, strictement 2 joueurs (assertPlayerBoundsForType).
    if (lastRound) {
      const lastRoundMatches = phaseMatches.filter((m) => m.roundId === lastRound.id);
      if (lastRoundMatches.length === 1) {
        throw new TournamentError("conflict", "La finale a déjà été jouée, le bracket est complet");
      }
      groups = pairingsToGroups(generateNextBracketRound(lastRoundMatches.map(toPairingMatch)));
    } else {
      // Première ronde : seedée sur l'ordre qualifié d'entrée (top cut inclus),
      // appariée selon la règle configurée sur la phase (bracketSeeding) :
      // classement opposé (1er vs dernier), rapproché (1er vs 2e) ou aléatoire
      // (ordre mélangé puis appariement deux à deux).
      const seededField = qualifiedEntryPlayers();
      if (seededField.length < 2) {
        throw new TournamentError("invalid", "Au moins 2 joueurs actifs sont requis");
      }
      // En aléatoire, tout est tiré au sort : l'ordre d'entrée est entièrement
      // mélangé, y compris l'attribution des BYE d'un bracket incomplet.
      const entryOrder =
        phase.bracketSeeding === "random" ? shuffleArray([...seededField]) : seededField;
      groups = pairingsToGroups(
        generateEliminationBracket(
          entryOrder,
          [],
          undefined,
          phase.bracketSeeding === "opposite" ? "opposite" : "adjacent"
        )
      );
    }
  }
  // freeform et puzzle : pas de génération, la ronde est créée vide.

  const now = new Date();
  const isAsync = phase.pacing === "asynchronous";
  const scenario = scenarioForRound(phase, roundNumber);
  const roundDoc: TournamentRoundDb = {
    tournamentId: tId,
    phaseId: pId,
    number: roundNumber,
    status: "in-progress",
    // Intervalle de jeu : la ronde s'ouvre à sa création et court jusqu'à
    // l'échéance. En direct, c'est le minuteur du tournoi qui rythme la ronde.
    ...(isAsync
      ? {
          opensAt: now,
          deadlineAt: DateTime.fromJSDate(now).plus({ hours: phase.intervalHours }).toJSDate(),
        }
      : {}),
    ...(scenario ? { scenario } : {}),
    createdAt: now,
  };
  let roundResult;
  try {
    roundResult = await db.collection<TournamentRoundDb>(ROUNDS).insertOne(roundDoc);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new TournamentError(
        "conflict",
        `La ronde ${roundNumber} existe déjà pour cette phase (création concurrente)`
      );
    }
    throw error;
  }
  const round = toRound({ ...roundDoc, _id: roundResult.insertedId });

  // Numéros de table : tables fixes des joueurs, puis séquence à partir du
  // numéro de première table configuré sur le tournoi. Une ronde asynchrone
  // n'en a pas : les joueurs se retrouvent où ils veulent, quand ils veulent.
  const tournamentForTables = await requireTournament(tournamentId);
  const playersById = new Map(players.map((p) => [p.id, p]));
  const tableNumbers = isAsync
    ? groups.map(() => undefined)
    : assignTableNumbers(
        groups,
        playersById,
        tournamentForTables.settings.firstTableNumber ?? 1
      );

  const matchDocs: TournamentMatchDb[] = groups.map((group, i) => {
    const isBye = group.length === 1;
    const matchPlayers: TournamentMatchPlayer[] = group.map((playerId) => ({
      playerId,
      score: isBye ? byeWinScore(phase.bestOf) : 0,
    }));
    return {
      tournamentId: tId,
      phaseId: pId,
      roundId: roundResult.insertedId,
      players: matchPlayers,
      games: [],
      winnerIds: isBye ? [group[0]] : [],
      bracketPosition: phase.type === "bracket" ? generateBracketPosition(i, groups.length) : undefined,
      tableNumber: tableNumbers[i],
      status: isBye ? "completed" : "pending",
      reportedBy: isBye ? createdBy : undefined,
      confirmedBy: isBye ? createdBy : undefined,
      createdAt: now,
    };
  });

  let matches: TournamentMatch[] = [];
  if (matchDocs.length > 0) {
    const inserted = await db.collection<TournamentMatchDb>(MATCHES).insertMany(matchDocs);
    matches = matchDocs.map((doc, i) => toMatch({ ...doc, _id: inserted.insertedIds[i] }));
  }

  // Démarrer la phase automatiquement à la première ronde.
  if (phase.status === "not-started") {
    await updatePhase(tournamentId, phaseId, { status: "in-progress" });
  }

  return { round, matches };
}

export async function deleteRound(tournamentId: string, roundId: string): Promise<void> {
  const round = await getRoundById(tournamentId, roundId);
  if (!round) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }

  // Seule la dernière ronde d'une phase peut être supprimée, sinon les
  // pairings des rondes suivantes deviendraient incohérents.
  const rounds = await listRounds(tournamentId, round.phaseId);
  const lastRound = rounds[rounds.length - 1];
  if (lastRound.id !== round.id) {
    throw new TournamentError("conflict", "Seule la dernière ronde d'une phase peut être supprimée");
  }

  const tId = new ObjectId(tournamentId);
  const rId = new ObjectId(roundId);
  await deleteFeatAwardsOfMatches(tId, { tournamentId: tId, roundId: rId });
  await db.collection(MATCHES).deleteMany({ tournamentId: tId, roundId: rId });
  await db.collection(ROUNDS).deleteOne({ _id: rId, tournamentId: tId });
}

/**
 * Rouvre une ronde terminée (organisateur) : la repasse « en cours » pour en
 * redevenir la ronde courante et permettre la correction des résultats. Le
 * classement figé éventuel est conservé (l'organisateur peut le recalculer
 * après avoir re-clôturé la ronde).
 */
export async function reopenRound(tournamentId: string, roundId: string): Promise<TournamentRound> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const rId = parseObjectId(roundId, "Ronde");

  const round = await getRoundById(tournamentId, roundId);
  if (!round) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  if (round.status !== "completed") {
    throw new TournamentError("conflict", "Cette ronde est déjà en cours");
  }

  const phases = await listPhases(tournamentId);
  const phaseIndex = phases.findIndex((p) => p.id === round.phaseId);
  if (phaseIndex === -1) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }
  const phase = phases[phaseIndex];

  // Seule la dernière ronde d'une phase peut être rouverte : rouvrir une ronde
  // antérieure rendrait « la ronde courante » ambiguë et incohérents les
  // pairings/classements des rondes suivantes.
  const phaseRounds = await listRounds(tournamentId, round.phaseId);
  const lastRound = phaseRounds[phaseRounds.length - 1];
  if (!lastRound || lastRound.id !== round.id) {
    throw new TournamentError(
      "conflict",
      "Seule la dernière ronde d'une phase peut être rouverte"
    );
  }

  // Annulation complète des phases démarrées après celle-ci : on repasse la
  // phase rouverte « ouverte » (ronde courante), et chaque phase quittée
  // redevient « à venir » — ses rondes/matchs sont supprimés et les joueurs
  // qu'elle avait éliminés par top cut sont restaurés en « registered ». Toutes
  // ces écritures (multi-collections) sont regroupées dans une transaction pour
  // éviter un état partiellement annulé en cas d'échec intermédiaire.
  const subsequentStarted = phases.filter((p, i) => i > phaseIndex && p.status !== "not-started");

  const session = db.client.startSession();
  let reopened: WithId<TournamentRoundDb> | null = null;
  try {
    await session.withTransaction(async () => {
      for (const later of subsequentStarted) {
        const laterId = new ObjectId(later.id);
        if (later.entryDroppedPlayerIds && later.entryDroppedPlayerIds.length > 0) {
          await db.collection<TournamentPlayerDb>(PLAYERS).updateMany(
            {
              _id: { $in: later.entryDroppedPlayerIds.map((id) => new ObjectId(id)) },
              tournamentId: tId,
              status: "dropped",
            },
            { $set: { status: "registered" } },
            { session }
          );
        }
        await deleteFeatAwardsOfMatches(tId, { tournamentId: tId, phaseId: laterId }, session);
        await db.collection(MATCHES).deleteMany({ tournamentId: tId, phaseId: laterId }, { session });
        await db.collection(ROUNDS).deleteMany({ tournamentId: tId, phaseId: laterId }, { session });
        await db
          .collection<TournamentPhaseDb>(PHASES)
          .updateOne(
            { _id: laterId, tournamentId: tId },
            { $set: { status: "not-started" }, $unset: { entryDroppedPlayerIds: "" } },
            { session }
          );
      }

      reopened = await db.collection<TournamentRoundDb>(ROUNDS).findOneAndUpdate(
        { _id: rId, tournamentId: tId, status: "completed" },
        { $set: { status: "in-progress" }, $unset: { completedAt: "" } },
        { returnDocument: "after", session }
      );
      if (!reopened) {
        throw new TournamentError("not-found", "Ronde non trouvée");
      }

      // La phase de la ronde rouverte redevient « ouverte » et la phase courante.
      if (phase.status !== "in-progress") {
        await db
          .collection<TournamentPhaseDb>(PHASES)
          .updateOne(
            { _id: new ObjectId(phase.id), tournamentId: tId },
            { $set: { status: "in-progress" } },
            { session }
          );
      }
      if (subsequentStarted.length > 0) {
        await db
          .collection<TournamentDb>(TOURNAMENTS)
          .updateOne({ _id: tId }, { $set: { currentPhaseId: phase.id } }, { session });
      }
    });
  } finally {
    await session.endSession();
  }

  if (!reopened) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  return toRound(reopened);
}

export async function completeRoundIfAllMatchesDone(tournamentId: ObjectId, roundId: ObjectId): Promise<void> {
  const remaining = await db.collection<TournamentMatchDb>(MATCHES).findOne({
    tournamentId,
    roundId,
    status: { $ne: "completed" },
  });
  if (!remaining) {
    await db.collection<TournamentRoundDb>(ROUNDS).updateOne(
      { _id: roundId, tournamentId, status: { $ne: "completed" } },
      { $set: { status: "completed", completedAt: new Date() } }
    );
  } else {
    // Un résultat a pu être invalidé (dispute) après complétion : rouvrir la ronde.
    await db.collection<TournamentRoundDb>(ROUNDS).updateOne(
      { _id: roundId, tournamentId, status: "completed" },
      { $set: { status: "in-progress" }, $unset: { completedAt: "" } }
    );
  }
}

/**
 * Déplace l'échéance d'un intervalle. Le document de ligue autorise
 * explicitement l'organisateur à accorder du temps supplémentaire quand des
 * joueurs n'ont pas pu se rencontrer ; c'est le geste qui l'implémente.
 * `deadlineAt` à null retire l'échéance (l'intervalle court alors sans limite).
 */
export async function setRoundDeadline(
  tournamentId: string,
  roundId: string,
  deadlineAt: Date | null
): Promise<TournamentRound> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const rId = parseObjectId(roundId, "Ronde");

  const result = await db.collection<TournamentRoundDb>(ROUNDS).findOneAndUpdate(
    { _id: rId, tournamentId: tId },
    deadlineAt
      ? // Repousser l'échéance relance le cycle de relances : la relance déjà
        // envoyée portait sur l'ancienne date et n'a plus lieu d'être.
        { $set: { deadlineAt }, $unset: { remindersSentAt: "" } }
      : { $unset: { deadlineAt: "", remindersSentAt: "" } },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  return toRound(result);
}

/**
 * Rondes asynchrones encore ouvertes dont l'échéance approche ou est dépassée,
 * avec les matchs restés sans résultat. Alimente le cron de relance : c'est la
 * seule lecture transverse à tous les tournois, d'où le filtre sur `deadlineAt`
 * plutôt qu'un balayage complet.
 */
export async function listRoundsNeedingDeadlineNotice(
  before: Date
): Promise<{ round: TournamentRound; pendingMatches: TournamentMatch[] }[]> {
  const roundDocs = await db
    .collection<TournamentRoundDb>(ROUNDS)
    .find({ status: "in-progress", deadlineAt: { $lte: before }, remindersSentAt: { $exists: false } })
    .sort({ deadlineAt: 1 })
    .limit(200)
    .toArray();

  const rounds = roundDocs.map(toRound);
  if (rounds.length === 0) return [];

  const pendingDocs = await db
    .collection<TournamentMatchDb>(MATCHES)
    .find({
      roundId: { $in: roundDocs.map((doc) => doc._id) },
      status: { $ne: "completed" },
    })
    .toArray();
  const pendingByRoundId = new Map<string, TournamentMatch[]>();
  for (const doc of pendingDocs) {
    const key = doc.roundId.toString();
    const list = pendingByRoundId.get(key);
    if (list) list.push(toMatch(doc));
    else pendingByRoundId.set(key, [toMatch(doc)]);
  }

  return rounds
    .map((round) => ({ round, pendingMatches: pendingByRoundId.get(round.id) ?? [] }))
    .filter((entry) => entry.pendingMatches.length > 0);
}

/** Marque une ronde comme relancée, pour ne pas renvoyer le même message. */
export async function markRoundReminded(roundId: string): Promise<void> {
  await db
    .collection<TournamentRoundDb>(ROUNDS)
    .updateOne({ _id: parseObjectId(roundId, "Ronde") }, { $set: { remindersSentAt: new Date() } });
}

/**
 * Réclame le droit d'annoncer qu'une ronde est complète, et ne le donne qu'une
 * fois.
 *
 * Le dernier résultat d'une ronde peut être confirmé par deux requêtes qui se
 * croisent : chacune constate que tous les matchs sont terminés, et chacune
 * prévient l'organisation. Le filtre porte donc sur l'absence du marqueur, et
 * c'est MongoDB qui départage — `modifiedCount` ne vaut 1 que pour le gagnant.
 * Un `find` puis un `update` laisseraient la fenêtre ouverte.
 */
export async function claimRoundCompleteNotice(
  tournamentId: string,
  roundId: string
): Promise<boolean> {
  const result = await db.collection<TournamentRoundDb>(ROUNDS).updateOne(
    {
      _id: parseObjectId(roundId, "Ronde"),
      tournamentId: parseObjectId(tournamentId, "Tournoi"),
      roundCompleteNotifiedAt: { $exists: false },
    },
    { $set: { roundCompleteNotifiedAt: new Date() } }
  );

  return result.modifiedCount === 1;
}

/** Change (ou retire) le scénario joué pendant une ronde. */
export async function setRoundScenario(
  tournamentId: string,
  roundId: string,
  scenario: TournamentScenario | null
): Promise<TournamentRound> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const rId = parseObjectId(roundId, "Ronde");

  const result = await db.collection<TournamentRoundDb>(ROUNDS).findOneAndUpdate(
    { _id: rId, tournamentId: tId },
    scenario ? { $set: { scenario } } : { $unset: { scenario: "" } },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  return toRound(result);
}

/**
 * Clôt un intervalle : applique la règle de la phase aux matchs encore ouverts,
 * puis termine la ronde.
 *
 * En `double-loss` (règle par défaut des ligues), les deux joueurs d'un match
 * non joué perdent. La ronde est ensuite fermée par
 * `completeRoundIfAllMatchesDone`, comme après le dernier résultat rentré.
 *
 * En `manual`, rien n'est appliqué : la fonction se contente de constater qu'il
 * reste des matchs ouverts et le dit — l'organisateur tranche match par match
 * (forfait d'un côté, prolongation, résultat saisi à la main).
 */
export async function closeRoundOnDeadline(
  tournamentId: string,
  roundId: string
): Promise<{ round: TournamentRound; resolvedMatchIds: string[] }> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const rId = parseObjectId(roundId, "Ronde");

  const round = await getRoundById(tournamentId, roundId);
  if (!round) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  if (round.status === "completed") {
    throw new TournamentError("conflict", "Cette ronde est déjà terminée");
  }

  const phase = await getPhaseById(tournamentId, round.phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }

  const openMatches = (
    await db
      .collection<TournamentMatchDb>(MATCHES)
      .find({ tournamentId: tId, roundId: rId, status: { $ne: "completed" } })
      .toArray()
  ).map(toMatch);

  // Un match rapporté mais pas encore confirmé, ou contesté, porte un résultat :
  // la clôture ne doit jamais l'écraser. L'organisateur tranche d'abord.
  const awaitingArbitration = openMatches.filter((m) => m.status !== "pending");
  if (awaitingArbitration.length > 0) {
    throw new TournamentError(
      "conflict",
      `${awaitingArbitration.length} match(s) attendent une confirmation ou un arbitrage : traitez-les avant de clore l'intervalle`
    );
  }

  const unplayedMatches = openMatches.filter((m) => m.status === "pending");
  if (phase.deadlineResolution === "manual") {
    if (unplayedMatches.length > 0) {
      throw new TournamentError(
        "conflict",
        `${unplayedMatches.length} match(s) sans résultat : renseignez-les ou accordez un forfait avant de clore l'intervalle`
      );
    }
  } else if (unplayedMatches.length > 0) {
    await db.collection<TournamentMatchDb>(MATCHES).updateMany(
      { tournamentId: tId, roundId: rId, status: "pending" },
      {
        $set: {
          status: "completed",
          resolution: "double-loss",
          winnerIds: [],
          games: [],
          updatedAt: new Date(),
        },
      }
    );
  }

  await completeRoundIfAllMatchesDone(tId, rId);

  const closed = await getRoundById(tournamentId, roundId);
  if (!closed) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }
  return { round: closed, resolvedMatchIds: unplayedMatches.map((m) => m.id) };
}

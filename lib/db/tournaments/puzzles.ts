import 'server-only';

// Phases chronométrées : temps relevés et tables attribuées.

import db from "@/lib/mongodb";
import { ObjectId, WithId } from "mongodb";
import {
  TournamentPhase,
  TournamentPuzzleResult,
  TournamentPuzzleResultDb,
  TournamentPuzzleSeat,
  TournamentPuzzleSeatDb,
} from "@/lib/types/Tournament";
import { planPuzzleSeats } from "@/lib/tournaments/puzzle-seats";
import { stopwatchElapsedNow } from "@/lib/db/tournaments/clock";
import { requireTournament } from "@/lib/db/tournaments/core";
import { getPhaseById } from "@/lib/db/tournaments/phases";
import { getPlayerById, listPlayers } from "@/lib/db/tournaments/players";
import {
  isDuplicateKeyError,
  parseObjectId,
  PUZZLE_RESULTS,
  PUZZLE_SEATS,
  TournamentError,
} from "@/lib/db/tournaments/shared";

// =====================
// RÉSULTATS DE PUZZLE
// =====================

function toPuzzleResult(doc: WithId<TournamentPuzzleResultDb>): TournamentPuzzleResult {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    phaseId: doc.phaseId.toString(),
    playerId: doc.playerId.toString(),
    durationSeconds: doc.durationSeconds,
    selfReported: doc.selfReported ?? false,
    reportedBy: doc.reportedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

// Vérifie qu'une phase existe, appartient au tournoi et est bien une phase
// puzzle : les temps n'ont de sens nulle part ailleurs.
async function requirePuzzlePhase(tournamentId: string, phaseId: string): Promise<TournamentPhase> {
  const phase = await getPhaseById(tournamentId, phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }
  if (phase.type !== "time-race") {
    throw new TournamentError("invalid", "Cette phase n'est pas une phase de puzzle");
  }
  return phase;
}

export async function listPuzzleResults(
  tournamentId: string,
  phaseId?: string
): Promise<TournamentPuzzleResult[]> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const filter: Record<string, unknown> = { tournamentId: tId };
  if (phaseId) filter.phaseId = parseObjectId(phaseId, "Phase");
  const docs = await db
    .collection<TournamentPuzzleResultDb>(PUZZLE_RESULTS)
    .find(filter)
    .sort({ durationSeconds: 1 })
    .toArray();
  return docs.map(toPuzzleResult);
}

/**
 * Enregistre le temps d'un joueur sur le puzzle d'une phase.
 * `durationSeconds` absent = le temps courant du chronomètre du tournoi, ce qui
 * est le cas d'usage normal : l'organisateur (ou le joueur) constate la fin du
 * puzzle au moment où il appuie.
 *
 * `overwrite` distingue les deux gestes : l'organisation peut repointer un
 * joueur déjà relevé (le nouveau temps remplace l'ancien), un joueur ne rend
 * son temps qu'une fois.
 */
export async function recordPuzzleResult(
  tournamentId: string,
  phaseId: string,
  data: {
    playerId: string;
    durationSeconds?: number;
    selfReported: boolean;
    reportedBy: string;
    overwrite: boolean;
  }
): Promise<TournamentPuzzleResult> {
  const tournament = await requireTournament(tournamentId);
  await requirePuzzlePhase(tournamentId, phaseId);

  const player = await getPlayerById(tournamentId, data.playerId);
  if (!player) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }
  if (player.status === "dropped") {
    throw new TournamentError("conflict", "Ce joueur ne participe plus au tournoi");
  }

  const elapsed = data.durationSeconds ?? stopwatchElapsedNow(tournament);
  if (elapsed === null) {
    throw new TournamentError(
      "conflict",
      "Le chronomètre de la phase n'a pas encore été lancé : impossible de relever un temps"
    );
  }
  const durationSeconds = Math.max(0, Math.round(elapsed));

  const now = new Date();
  const collection = db.collection<TournamentPuzzleResultDb>(PUZZLE_RESULTS);
  const key = {
    tournamentId: new ObjectId(tournamentId),
    phaseId: new ObjectId(phaseId),
    playerId: new ObjectId(data.playerId),
  };
  const value = {
    durationSeconds,
    selfReported: data.selfReported,
    reportedBy: data.reportedBy,
  };

  // Sans droit de réécriture, le « une seule fois » est porté par l'écriture
  // elle-même plutôt que par une lecture préalable : deux requêtes concurrentes
  // (double appui, rejeu réseau) passeraient toutes deux un contrôle fait
  // avant, et la seconde écraserait le temps rendu par la première.
  if (!data.overwrite) {
    let upsertedId: ObjectId | null;
    try {
      upsertedId = (
        await collection.updateOne(
          key,
          { $setOnInsert: { ...value, createdAt: now } },
          { upsert: true }
        )
      ).upsertedId;
    } catch (error) {
      // Course perdue sur l'index unique : l'autre requête a relevé le temps,
      // celui-ci est en trop.
      if (!isDuplicateKeyError(error)) throw error;
      upsertedId = null;
    }
    if (!upsertedId) {
      throw new TournamentError("conflict", "Un temps est déjà enregistré pour ce joueur");
    }
    return toPuzzleResult({ ...key, ...value, createdAt: now, _id: upsertedId });
  }

  const result = await collection.findOneAndUpdate(
    key,
    { $set: { ...value, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true, returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Résultat de puzzle non trouvé");
  }
  return toPuzzleResult(result);
}

/**
 * Corrige le temps enregistré d'un joueur (organisation). Distinct de
 * `recordPuzzleResult` : il n'y a rien à corriger tant que rien n'a été relevé,
 * et l'auteur du relevé initial n'a pas à être réécrit par la correction.
 */
export async function updatePuzzleResultTime(
  tournamentId: string,
  phaseId: string,
  playerId: string,
  durationSeconds: number
): Promise<TournamentPuzzleResult> {
  await requirePuzzlePhase(tournamentId, phaseId);
  const result = await db.collection<TournamentPuzzleResultDb>(PUZZLE_RESULTS).findOneAndUpdate(
    {
      tournamentId: parseObjectId(tournamentId, "Tournoi"),
      phaseId: parseObjectId(phaseId, "Phase"),
      playerId: parseObjectId(playerId, "Joueur"),
    },
    { $set: { durationSeconds: Math.max(0, Math.round(durationSeconds)), updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Aucun temps enregistré pour ce joueur");
  }
  return toPuzzleResult(result);
}

// Retire le temps enregistré d'un joueur : le puzzle redevient « non terminé ».
export async function deletePuzzleResult(
  tournamentId: string,
  phaseId: string,
  playerId: string
): Promise<void> {
  await requirePuzzlePhase(tournamentId, phaseId);
  const result = await db.collection<TournamentPuzzleResultDb>(PUZZLE_RESULTS).deleteOne({
    tournamentId: parseObjectId(tournamentId, "Tournoi"),
    phaseId: parseObjectId(phaseId, "Phase"),
    playerId: parseObjectId(playerId, "Joueur"),
  });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Aucun temps enregistré pour ce joueur");
  }
}

// =====================
// SIÈGES DE PUZZLE
// =====================

function toPuzzleSeat(doc: WithId<TournamentPuzzleSeatDb>): TournamentPuzzleSeat {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    phaseId: doc.phaseId.toString(),
    playerId: doc.playerId.toString(),
    tableNumber: doc.tableNumber,
    assignedBy: doc.assignedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** Les tables attribuées sur le puzzle d'une phase, dans l'ordre des tables. */
export async function listPuzzleSeats(
  tournamentId: string,
  phaseId: string
): Promise<TournamentPuzzleSeat[]> {
  const docs = await db
    .collection<TournamentPuzzleSeatDb>(PUZZLE_SEATS)
    .find({
      tournamentId: parseObjectId(tournamentId, "Tournoi"),
      phaseId: parseObjectId(phaseId, "Phase"),
    })
    .sort({ tableNumber: 1 })
    .toArray();
  return docs.map(toPuzzleSeat);
}

/**
 * Distribue les tables du puzzle d'une phase à tous les joueurs actifs, selon
 * `planPuzzleSeats` : tables fixes d'abord, puis la séquence à partir de la
 * première table du tournoi. Sans `reset`, les joueurs déjà placés gardent
 * leur table et seuls les nouveaux venus en reçoivent une.
 *
 * Renvoie l'ensemble des sièges, et à part ceux qui viennent d'être attribués
 * ou de changer : ce sont les seuls à annoncer aux joueurs.
 */
export async function assignPuzzleSeats(
  tournamentId: string,
  phaseId: string,
  options: { reset: boolean; assignedBy: string }
): Promise<{ seats: TournamentPuzzleSeat[]; changed: TournamentPuzzleSeat[] }> {
  const tournament = await requireTournament(tournamentId);
  await requirePuzzlePhase(tournamentId, phaseId);

  const [players, existing] = await Promise.all([
    listPlayers(tournamentId),
    listPuzzleSeats(tournamentId, phaseId),
  ]);

  const plan = planPuzzleSeats({
    players: players.map((player) => ({
      id: player.id,
      status: player.status,
      fixedTableNumber: player.fixedTableNumber,
    })),
    existing: existing.map((seat) => ({ playerId: seat.playerId, tableNumber: seat.tableNumber })),
    firstTable: tournament.settings.firstTableNumber ?? 1,
    reset: options.reset,
  });

  const collection = db.collection<TournamentPuzzleSeatDb>(PUZZLE_SEATS);
  const tId = new ObjectId(tournamentId);
  const pId = new ObjectId(phaseId);
  const now = new Date();

  // Le plan fait foi : les sièges qui n'y figurent plus (joueur retiré, ou
  // remise à zéro) disparaissent, ceux qui changent sont retirés puis reposés.
  // Retirer avant de reposer, et non corriger en place : une redistribution
  // échange des tables entre joueurs, et l'index unique (phase, table)
  // refuserait la première écriture tant que l'ancien occupant est encore là.
  const planned = new Set(plan.seats.map((seat) => seat.playerId));
  const stale = existing.filter((seat) => !planned.has(seat.playerId));
  const removed = [
    ...stale.map((seat) => seat.playerId),
    ...plan.changed.map((seat) => seat.playerId),
  ];
  if (removed.length > 0) {
    await collection.deleteMany({
      tournamentId: tId,
      phaseId: pId,
      playerId: { $in: removed.map((playerId) => new ObjectId(playerId)) },
    });
  }
  if (plan.changed.length > 0) {
    try {
      await collection.insertMany(
        plan.changed.map((seat) => ({
          tournamentId: tId,
          phaseId: pId,
          playerId: new ObjectId(seat.playerId),
          tableNumber: seat.tableNumber,
          assignedBy: options.assignedBy,
          createdAt: now,
        }))
      );
    } catch (error) {
      // Une correction manuelle concurrente a pris une table entre le retrait
      // et la repose : l'organisateur relance, le plan repart de l'état réel.
      if (!isDuplicateKeyError(error)) throw error;
      throw new TournamentError(
        "conflict",
        "Les tables ont changé pendant l'attribution : relancez-la"
      );
    }
  }

  const seats = await listPuzzleSeats(tournamentId, phaseId);
  const changedIds = new Set(plan.changed.map((seat) => seat.playerId));
  return { seats, changed: seats.filter((seat) => changedIds.has(seat.playerId)) };
}

/**
 * Attribue ou corrige la table d'un seul joueur. Une table déjà occupée par un
 * autre joueur de la phase est refusée : deux personnes à la même table, c'est
 * précisément ce que l'attribution doit éviter.
 */
export async function setPuzzleSeat(
  tournamentId: string,
  phaseId: string,
  playerId: string,
  tableNumber: number,
  assignedBy: string
): Promise<TournamentPuzzleSeat> {
  await requirePuzzlePhase(tournamentId, phaseId);
  const player = await getPlayerById(tournamentId, playerId);
  if (!player) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }
  if (player.status === "dropped") {
    throw new TournamentError("conflict", "Ce joueur ne participe plus au tournoi");
  }

  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(phaseId, "Phase");
  const collection = db.collection<TournamentPuzzleSeatDb>(PUZZLE_SEATS);
  const taken = await collection.findOne({
    tournamentId: tId,
    phaseId: pId,
    tableNumber,
    playerId: { $ne: new ObjectId(playerId) },
  });
  if (taken) {
    throw new TournamentError("conflict", `La table ${tableNumber} est déjà attribuée à un autre joueur`);
  }

  const now = new Date();
  let result;
  try {
    result = await collection.findOneAndUpdate(
      { tournamentId: tId, phaseId: pId, playerId: new ObjectId(playerId) },
      {
        $set: { tableNumber, assignedBy, updatedAt: now },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true, returnDocument: "after" }
    );
  } catch (error) {
    // Course perdue sur l'index unique (phase, table) : quelqu'un a pris la
    // table entre le contrôle ci-dessus et l'écriture. Même réponse qu'au
    // contrôle, plutôt qu'une erreur interne.
    if (!isDuplicateKeyError(error)) throw error;
    throw new TournamentError("conflict", `La table ${tableNumber} est déjà attribuée à un autre joueur`);
  }
  if (!result) {
    throw new TournamentError("not-found", "Siège de puzzle non trouvé");
  }
  return toPuzzleSeat(result);
}

/** Retire la table d'un joueur : il redevient « sans table ». */
export async function deletePuzzleSeat(
  tournamentId: string,
  phaseId: string,
  playerId: string
): Promise<void> {
  await requirePuzzlePhase(tournamentId, phaseId);
  const result = await db.collection<TournamentPuzzleSeatDb>(PUZZLE_SEATS).deleteOne({
    tournamentId: parseObjectId(tournamentId, "Tournoi"),
    phaseId: parseObjectId(phaseId, "Phase"),
    playerId: parseObjectId(playerId, "Joueur"),
  });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Aucune table attribuée à ce joueur");
  }
}

import 'server-only';

// Minuteur de ronde et chronomètre.

import db from "@/lib/mongodb";
import { Tournament, TournamentDb } from "@/lib/types/Tournament";
import { requireTournament } from "@/lib/db/tournaments/core";
import {
  parseObjectId,
  toTournament,
  TournamentError,
  TOURNAMENTS,
} from "@/lib/db/tournaments/shared";

// Démarre le minuteur : fixe l'instant de fin absolu (now + durée).
export async function startTimer(tournamentId: string, durationSeconds: number): Promise<Tournament> {
  return updateTournamentTimer(tournamentId, {
    durationSeconds,
    endsAt: new Date(Date.now() + durationSeconds * 1000),
    running: true,
  });
}

// Met le minuteur en pause : mémorise le temps restant et efface l'instant de
// fin. Sans effet si le minuteur ne tourne pas.
export async function pauseTimer(tournamentId: string): Promise<Tournament> {
  const tournament = await requireTournament(tournamentId);
  const timer = tournament.timer;
  if (!timer?.running || !timer.endsAt) {
    return tournament;
  }
  const remainingSeconds = (timer.endsAt.getTime() - Date.now()) / 1000;
  return updateTournamentTimer(tournamentId, {
    durationSeconds: timer.durationSeconds,
    running: false,
    remainingSeconds,
  });
}

// Reprend un minuteur en pause : recalcule un instant de fin à partir du temps
// restant mémorisé. Sans effet s'il n'y a pas de temps mémorisé.
export async function resumeTimer(tournamentId: string): Promise<Tournament> {
  const tournament = await requireTournament(tournamentId);
  const timer = tournament.timer;
  if (!timer || timer.running || timer.remainingSeconds === undefined) {
    return tournament;
  }
  return updateTournamentTimer(tournamentId, {
    durationSeconds: timer.durationSeconds,
    endsAt: new Date(Date.now() + timer.remainingSeconds * 1000),
    running: true,
  });
}

// Arrête le minuteur (conserve la durée configurée).
export async function stopTimer(tournamentId: string): Promise<Tournament> {
  const tournament = await requireTournament(tournamentId);
  return updateTournamentTimer(tournamentId, {
    durationSeconds: tournament.timer?.durationSeconds ?? 0,
    running: false,
  });
}

async function updateTournamentTimer(
  tournamentId: string,
  timer: NonNullable<Tournament["timer"]>
): Promise<Tournament> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const result = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .findOneAndUpdate({ _id }, { $set: { timer } }, { returnDocument: "after" });
  if (!result) {
    throw new TournamentError("not-found", "Tournoi non trouvé");
  }
  return toTournament(result);
}

// =====================
// CHRONOMÈTRE (phases puzzle)
// =====================

type Stopwatch = NonNullable<Tournament["stopwatch"]>;

// Secondes écoulées au chronomètre à l'instant présent : c'est ce temps qui est
// enregistré quand un joueur est marqué comme ayant terminé son puzzle. Renvoie
// null tant que le chronomètre n'a jamais été lancé.
export function stopwatchElapsedNow(tournament: Tournament, now = new Date()): number | null {
  const stopwatch = tournament.stopwatch;
  if (!stopwatch) return null;
  if (stopwatch.running && stopwatch.startedAt) {
    return Math.max(0, (now.getTime() - stopwatch.startedAt.getTime()) / 1000);
  }
  if (!stopwatch.running && stopwatch.elapsedSeconds !== undefined) {
    return stopwatch.elapsedSeconds;
  }
  return null;
}

// Lance le chronomètre à 0 : fixe l'instant de départ absolu, à partir duquel
// tous les postes recalculent le même temps écoulé.
export async function startStopwatch(tournamentId: string): Promise<Tournament> {
  return updateTournamentStopwatch(tournamentId, { running: true, startedAt: new Date() });
}

// Met le chronomètre en pause : fige le temps écoulé et efface l'instant de
// départ. Sans effet s'il ne tourne pas.
export async function pauseStopwatch(tournamentId: string): Promise<Tournament> {
  const tournament = await requireTournament(tournamentId);
  const stopwatch = tournament.stopwatch;
  if (!stopwatch?.running || !stopwatch.startedAt) {
    return tournament;
  }
  return updateTournamentStopwatch(tournamentId, {
    running: false,
    elapsedSeconds: Math.max(0, (Date.now() - stopwatch.startedAt.getTime()) / 1000),
  });
}

// Reprend un chronomètre en pause : recule l'instant de départ du temps déjà
// écoulé, pour que le décompte reparte d'où il s'était arrêté.
export async function resumeStopwatch(tournamentId: string): Promise<Tournament> {
  const tournament = await requireTournament(tournamentId);
  const stopwatch = tournament.stopwatch;
  if (!stopwatch || stopwatch.running || stopwatch.elapsedSeconds === undefined) {
    return tournament;
  }
  return updateTournamentStopwatch(tournamentId, {
    running: true,
    startedAt: new Date(Date.now() - stopwatch.elapsedSeconds * 1000),
  });
}

// Remet le chronomètre à zéro et l'arrête. Il retrouve l'état « jamais lancé »
// plutôt qu'une pause à 0 : « en pause à 00:00 » laisserait croire à une course
// commencée, et « Reprendre » plutôt que « Lancer » sur le bouton. Les temps
// déjà enregistrés ne sont pas touchés : ce sont des résultats, pas un état
// d'affichage.
export async function resetStopwatch(tournamentId: string): Promise<Tournament> {
  return updateTournamentStopwatch(tournamentId, { running: false });
}

async function updateTournamentStopwatch(
  tournamentId: string,
  stopwatch: Stopwatch
): Promise<Tournament> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  // Les deux champs facultatifs s'excluent (en marche / en pause) : le
  // chronomètre entier est réécrit, sinon une reprise laisserait derrière elle
  // le temps figé de la pause précédente.
  const result = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .findOneAndUpdate({ _id }, { $set: { stopwatch } }, { returnDocument: "after" });
  if (!result) {
    throw new TournamentError("not-found", "Tournoi non trouvé");
  }
  return toTournament(result);
}

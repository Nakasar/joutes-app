import 'server-only';

// Point d'entrée des tournois. Le code vit dans `lib/db/tournaments/`, un fichier
// par sujet ; le reste du site importe d'ici, et les modules du dossier
// s'importent entre eux directement.

export {
  TournamentError,
  sanitizePlayer,
} from "@/lib/db/tournaments/shared";
export {
  createTournament,
  getTournamentByJoinCode,
  ensureJoinCode,
  getTournamentByLiveCode,
  ensureLiveCode,
  getTournamentById,
  listTournamentsForUser,
  type TournamentListSummary,
  listTournamentSummaries,
  isTournamentOrganizer,
  isTournamentJudge,
  canManageTournament,
  assertCanManage,
  getTournamentByEventId,
  listPlayerTournamentsForUser,
  listPlayerTournamentsPageForUser,
  assertCanReadTournament,
  type TournamentPrincipal,
  assertPrincipalCanRead,
  principalCanManage,
  type MatchActor,
  buildMatchActor,
  assertIsOrganizer,
  type TournamentStaffRole,
  type TournamentStaffEntry,
  listTournamentStaff,
  addTournamentStaff,
  removeTournamentStaff,
  requireTournament,
  updateTournament,
  deleteTournament,
  listTournamentsByLeagueId,
  detachTournamentsFromLeague,
} from "@/lib/db/tournaments/core";
export {
  listAnnouncements,
  createAnnouncement,
  deleteAnnouncement,
  recordActivity,
  listActivity,
  listPenalties,
  createPenalty,
  deletePenalty,
  listNotes,
  createNote,
  deleteNote,
  listFeatAwards,
  createFeatAward,
  deleteFeatAward,
} from "@/lib/db/tournaments/follow-up";
export {
  updateDecklist,
  saveTournamentForm,
  formIsOpenForPlayer,
  formIsInLateWindow,
  formAcceptsPlayerAnswers,
  assertFormAcceptsPlayerAnswers,
  saveFormAnswers,
} from "@/lib/db/tournaments/form";
export {
  startTimer,
  pauseTimer,
  resumeTimer,
  stopTimer,
  stopwatchElapsedNow,
  startStopwatch,
  pauseStopwatch,
  resumeStopwatch,
  resetStopwatch,
} from "@/lib/db/tournaments/clock";
export {
  listPuzzleResults,
  recordPuzzleResult,
  updatePuzzleResultTime,
  deletePuzzleResult,
  listPuzzleSeats,
  assignPuzzleSeats,
  setPuzzleSeat,
  deletePuzzleSeat,
} from "@/lib/db/tournaments/puzzles";
export {
  listPlayers,
  getPlayerById,
  addPlayer,
  addPlayerByIdentifier,
  getPlayerBySyncKey,
  joinTournament,
  setPlayerCheckInForUser,
  updatePlayer,
  type EventImportCandidate,
  type EventImportPlan,
  planEventPlayersImport,
  applyEventPlayersImport,
  removePlayer,
} from "@/lib/db/tournaments/players";
export {
  listPhases,
  getPhaseById,
  addPhase,
  updatePhase,
  deletePhase,
} from "@/lib/db/tournaments/phases";
export {
  listRounds,
  getRoundById,
  listMatchesByPhase,
  listMatchesByTournament,
  createNextRound,
  deleteRound,
  reopenRound,
  setRoundDeadline,
  listRoundsNeedingDeadlineNotice,
  markRoundReminded,
  claimRoundCompleteNotice,
  setRoundScenario,
  closeRoundOnDeadline,
} from "@/lib/db/tournaments/rounds";
export {
  listMatchesByRound,
  getMatchById,
  createMatch,
  setMatchTable,
  extendMatch,
  reportMatchResult,
  confirmMatchResult,
  disputeMatchResult,
  forfeitMatch,
  clearMatchResult,
  deleteMatch,
} from "@/lib/db/tournaments/matches";
export {
  type TournamentStanding,
  getStandings,
  type RoundHistoryEntry,
  type PhaseHistory,
  getTournamentRoundHistory,
  validateRoundStandings,
} from "@/lib/db/tournaments/standings";
export {
  type PhaseEntryQualification,
  getNextPhaseTransition,
  advanceToNextPhase,
} from "@/lib/db/tournaments/transitions";

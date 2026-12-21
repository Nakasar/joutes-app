// Point d'entrée des ligues. Le code vit dans `lib/db/leagues/`, un fichier par
// sujet ; le reste du site importe d'ici, et les modules du dossier s'importent
// entre eux directement.

export {
  type LeagueDocument,
  type LeagueParticipantDocument,
  type LeagueParticipantFeatDocument,
  type LeagueParticipantManageFeat,
  type LeagueParticipantManualPointEntry,
  type LeagueParticipantManageDetails,
  getLeagueMatches,
} from "@/lib/db/leagues/shared";
export {
  createLeague,
  getLeagueById,
  getLeagueByInvitationCode,
  updateLeague,
  deleteLeague,
  searchLeagues,
  getLeaguesManagedBy,
  isLeagueOrganizer,
  getUserLeagues,
} from "@/lib/db/leagues/core";
export {
  getLeagueParticipant,
  getLeagueParticipantManageDetails,
  deleteLeagueParticipantFeat,
  deleteLeagueParticipantManualPointsEntry,
  addParticipant,
  removeParticipant,
  addPointsToParticipant,
  awardFeatToParticipant,
} from "@/lib/db/leagues/participants";
export {
  type TournamentContributionEntry,
  revertTournamentContribution,
  applyTournamentContribution,
  getLeagueTournamentFeats,
  getLeagueTournamentPoints,
} from "@/lib/db/leagues/tournaments";
export {
  recalculateLeaguePoints,
  recalculateLeagueParticipantPoints,
} from "@/lib/db/leagues/recalculation";
export {
  type LeagueRankingParticipant,
  getLeagueParticipantsCount,
  getLeagueRanking,
} from "@/lib/db/leagues/ranking";
export {
  type ReportPointsLeagueMatchInput,
  reportPointsLeagueMatch,
  confirmPointsLeagueMatch,
  confirmPointsLeagueMatchLair,
} from "@/lib/db/leagues/points-matches";
export {
  addLeagueMatch,
  deleteLeagueMatch,
  updateLeagueMatchDeck,
  confirmLeagueMatch,
  confirmLeagueMatchLair,
} from "@/lib/db/leagues/matches";
export {
  assignKillerTargets,
  reportKillerMatch,
  confirmKillerMatch,
  confirmKillerMatchLair,
} from "@/lib/db/leagues/killer";

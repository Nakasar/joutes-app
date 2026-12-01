import { GameMatch } from "@/lib/types/GameMatch";
import { BattleMap, BattleReportArmy, GameMatchGuest, GameTypeMatch } from "@/lib/types/Match";
import {
  countMatches,
  createMatch,
  getMatchById,
  getMatches,
  updateMatch,
  deleteMatch,
  addPlayerToMatch as addPlayerToMatchUnified,
  removePlayerFromMatch as removePlayerFromMatchUnified,
  rateMatch,
  voteMVP,
  toggleWinner,
  updateMatchBattleReport,
  setMatchBattleReportArmy,
  setMatchBattleMap,
  addGuestToMatch,
  removeGuestFromMatch,
} from "@/lib/db/matches";
import { queueAchievementCheck } from "@/lib/achievements/queue";

// Adapters pour maintenir la rétrocompatibilité avec l'API existante
function toGameMatch(match: GameTypeMatch): GameMatch {
  return {
    ...match,
    players: match.players || [],
  };
}

export interface GetGameMatchesFilters {
  userId?: string;
  gameId?: string;
  lairId?: string;
  playerUserIds?: string[];
  /** Pagination : sans plafond, la lecture ramène tout l'historique. */
  limit?: number;
  page?: number;
}

export async function createGameMatch(gameMatch: Omit<GameMatch, "id" | "createdAt" | "players">): Promise<GameMatch> {
  const match = await createMatch({
    ...gameMatch,
    matchType: 'game',
  });
  
  return toGameMatch(match as GameTypeMatch);
}

export async function getGameMatchById(id: string): Promise<GameMatch | null> {
  const match = await getMatchById(id);
  
  if (!match || match.matchType !== 'game') {
    return null;
  }
  
  return toGameMatch(match as GameTypeMatch);
}

export async function getGameMatches(filters: GetGameMatchesFilters = {}): Promise<GameMatch[]> {
  const matches = await getMatches({
    matchType: 'game',
    userId: filters.userId,
    gameId: filters.gameId,
    lairId: filters.lairId,
    playerUserIds: filters.playerUserIds,
    limit: filters.limit,
    page: filters.page,
  });

  return matches.filter(m => m.matchType === 'game').map(m => toGameMatch(m as GameTypeMatch));
}

export async function getGameMatchesByUser(userId: string, limit?: number): Promise<GameMatch[]> {
  const matches = await getMatches({
    matchType: 'game',
    userId,
    limit,
  });
  
  return matches.filter(m => m.matchType === 'game').map(m => toGameMatch(m as GameTypeMatch));
}

/**
 * Une page des parties d'un compte, et le total qui va avec.
 *
 * Le total n'est pas un ornement : sans lui, un client ne peut pas savoir s'il
 * a atteint le bout de la liste autrement qu'en tombant sur une page vide —
 * une requête de plus, systématiquement.
 */
export async function getGameMatchesPageByUser(filters: {
  userId: string;
  page?: number;
  limit?: number;
  gameId?: string;
  from?: Date;
  to?: Date;
}): Promise<{ matches: GameMatch[]; total: number }> {
  const query = { matchType: 'game' as const, ...filters };
  const [matches, total] = await Promise.all([getMatches(query), countMatches(query)]);

  return {
    matches: matches.filter(m => m.matchType === 'game').map(m => toGameMatch(m as GameTypeMatch)),
    total,
  };
}

export async function updateGameMatch(id: string, gameMatch: Partial<Omit<GameMatch, "id" | "createdAt" | "createdBy" | "players">>): Promise<boolean> {
  return updateMatch(id, gameMatch);
}

export async function deleteGameMatch(id: string): Promise<boolean> {
  return deleteMatch(id);
}

export async function removePlayerFromGameMatch(matchId: string, userId: string): Promise<boolean> {
  return removePlayerFromMatchUnified(matchId, userId);
}

export async function addPlayerToGameMatch(
  matchId: string,
  userId: string
): Promise<boolean> {
  const added = await addPlayerToMatchUnified(matchId, userId);
  if (added) queueAchievementCheck(userId, "matches");
  return added;
}

export async function rateGameMatch(
  matchId: string,
  userId: string,
  rating: 1 | 2 | 3 | 4 | 5
): Promise<boolean> {
  return rateMatch(matchId, userId, rating);
}

export async function voteGameMatchMVP(
  matchId: string,
  voterId: string,
  votedForId: string
): Promise<boolean> {
  return voteMVP(matchId, voterId, votedForId);
}

export async function toggleGameMatchWinner(
  matchId: string,
  userId: string
): Promise<boolean> {
  return toggleWinner(matchId, userId);
}

export async function updateGameMatchBattleReport(
  matchId: string,
  fields: { scenario?: string; notes?: string }
): Promise<boolean> {
  return updateMatchBattleReport(matchId, fields);
}

export async function setGameMatchBattleReportArmy(
  matchId: string,
  userId: string,
  army: BattleReportArmy
): Promise<boolean> {
  return setMatchBattleReportArmy(matchId, userId, army);
}

export async function setGameMatchBattleMap(matchId: string, map: BattleMap): Promise<boolean> {
  return setMatchBattleMap(matchId, map);
}

export async function addGuestToGameMatch(matchId: string, guest: GameMatchGuest): Promise<boolean> {
  return addGuestToMatch(matchId, guest);
}

export async function removeGuestFromGameMatch(matchId: string, guestId: string): Promise<boolean> {
  return removeGuestFromMatch(matchId, guestId);
}

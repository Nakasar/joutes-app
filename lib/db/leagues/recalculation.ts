// Recalcul des points, pour une ligue entière ou pour un participant.

import db from "@/lib/mongodb";
import { League, PointHistoryEntry } from "@/lib/types/League";
import { Document, ObjectId } from "mongodb";
import { DateTime } from "luxon";
import { decideFeatAward } from "@/lib/leagues/feat-limits";
import { OUTCOME_REASONS, outcomeForPlayer, pointsForOutcome } from "@/lib/leagues/points-rules";
import { getLeagueById } from "@/lib/db/leagues/core";
import { COLLECTION_NAME, PARTICIPANTS_COLLECTION } from "@/lib/db/leagues/shared";

// Recalculer tous les points des participants d'une ligue POINTS
export async function recalculateLeaguePoints(
  leagueId: string
): Promise<League | null> {
  const league = await getLeagueById(leagueId, {
    includeParticipants: true,
  });
  if (!league) {
    return null;
  }

  if (league.format !== "POINTS" || !league.pointsConfig) {
    throw new Error("Cette ligue n'est pas au format POINTS");
  }

  const { pointsRules } = league.pointsConfig;
  const featRulesById = new Map(
    pointsRules.feats.map((feat) => [feat.id, feat] as const)
  );
  const participantIds = new Set(
    league.participants.map((participant) => participant.userId)
  );

  const historiesByUser = new Map<string, PointHistoryEntry[]>();
  const featCountsByUser = new Map<string, Map<string, number>>();

  for (const participant of league.participants) {
    const preservedEntries = participant.pointsHistory
      .filter((entry) => {
        // Les lignes venues d'un tournoi rattaché appartiennent à ce tournoi :
        // seules applyTournamentContribution / revertTournamentContribution les
        // écrivent et les effacent. Un recalcul les recopie telles quelles,
        // même si le haut fait a depuis quitté le catalogue — sinon les points
        // disparaîtraient alors que le haut fait resterait en base.
        if (entry.tournamentId) {
          return true;
        }

        if (entry.matchId) {
          return false;
        }

        if (!entry.featId) {
          return true;
        }

        return featRulesById.has(entry.featId);
      })
      .map((entry) => ({
        ...entry,
        date: DateTime.fromJSDate(entry.date).toJSDate(),
      }));

    historiesByUser.set(participant.userId, preservedEntries);

    const manualFeatCounts = new Map<string, number>();
    for (const feat of participant.feats) {
      // Les hauts faits de match sont rejoués plus bas depuis les matchs. Ceux
      // d'un tournoi rattaché, en revanche, sont bien acquis : ils comptent
      // dans le quota `maxPerLeague` opposé aux matchs qui suivront.
      if (feat.matchId) {
        continue;
      }

      if (!featRulesById.has(feat.featId)) {
        continue;
      }

      const currentCount = manualFeatCounts.get(feat.featId) || 0;
      manualFeatCounts.set(feat.featId, currentCount + 1);
    }

    featCountsByUser.set(participant.userId, manualFeatCounts);
  }

  const pointsMatches = (league.matches || [])
    .filter(
      (match) =>
        match.matchType === "league" &&
        !match.isKillerMatch &&
        (match.status === "CONFIRMED" || typeof match.status === "undefined")
    )
    .sort(
      (a, b) =>
        DateTime.fromJSDate(a.playedAt).toMillis() -
        DateTime.fromJSDate(b.playedAt).toMillis()
    );

  for (const match of pointsMatches) {
    const matchDate = DateTime.fromJSDate(match.playedAt).toJSDate();

    for (const playerId of match.playerIds) {
      if (!participantIds.has(playerId)) {
        continue;
      }

      const outcome = outcomeForPlayer(match.winnerIds, playerId);
      const points = pointsForOutcome(pointsRules, outcome);

      const userHistory = historiesByUser.get(playerId) || [];
      userHistory.push({
        date: matchDate,
        points,
        reason: OUTCOME_REASONS[outcome],
        matchId: match.id,
      });
      historiesByUser.set(playerId, userHistory);
    }

    if (!match.featAwards || match.featAwards.length === 0) {
      continue;
    }

    const perMatchFeatCounts = new Map<string, number>();

    for (const featAward of match.featAwards) {
      if (featAward.pointsCounted === false) {
        continue;
      }

      if (!participantIds.has(featAward.playerId)) {
        continue;
      }

      const perMatchKey = `${featAward.playerId}:${featAward.featId}`;
      const countInCurrentMatch = perMatchFeatCounts.get(perMatchKey) || 0;
      const userFeatCounts =
        featCountsByUser.get(featAward.playerId) || new Map<string, number>();
      const countInLeague = userFeatCounts.get(featAward.featId) || 0;

      const decision = decideFeatAward(featRulesById.get(featAward.featId), {
        inLeague: countInLeague,
        inEvent: countInCurrentMatch,
      });
      if (!decision.counted) {
        continue;
      }

      const userHistory = historiesByUser.get(featAward.playerId) || [];
      userHistory.push({
        date: matchDate,
        points: decision.feat.points,
        reason: `Haut fait: ${decision.feat.title}`,
        featId: featAward.featId,
        matchId: match.id,
      });
      historiesByUser.set(featAward.playerId, userHistory);

      userFeatCounts.set(featAward.featId, countInLeague + 1);
      featCountsByUser.set(featAward.playerId, userFeatCounts);
      perMatchFeatCounts.set(perMatchKey, countInCurrentMatch + 1);
    }
  }

  await Promise.all(
    league.participants.map(async (participant) => {
      const rebuiltHistory = (historiesByUser.get(participant.userId) || []).sort(
        (a, b) =>
          DateTime.fromJSDate(a.date).toMillis() -
          DateTime.fromJSDate(b.date).toMillis()
      );

      const totalPoints = rebuiltHistory.reduce(
        (sum, entry) => sum + entry.points,
        0
      );

      await db.collection(PARTICIPANTS_COLLECTION).updateOne(
        { leagueId: new ObjectId(leagueId), userId: participant.userId },
        {
          $set: {
            points: totalPoints,
            pointsHistory: rebuiltHistory,
          },
        } as Document
      );
    })
  );

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: DateTime.now().toJSDate() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

// Recalculer les points d'un participant d'une ligue POINTS
export async function recalculateLeagueParticipantPoints(
  leagueId: string,
  userId: string
): Promise<League | null> {
  const league = await getLeagueById(leagueId, {
    includeParticipants: true,
  });
  if (!league) {
    return null;
  }

  if (league.format !== "POINTS" || !league.pointsConfig) {
    throw new Error("Cette ligue n'est pas au format POINTS");
  }

  const participant = league.participants.find((item) => item.userId === userId);
  if (!participant) {
    throw new Error("Participant non trouvé dans cette ligue");
  }

  const { pointsRules } = league.pointsConfig;
  const featRulesById = new Map(
    pointsRules.feats.map((feat) => [feat.id, feat] as const)
  );

  const rebuiltHistory: PointHistoryEntry[] = participant.pointsHistory
    .filter((entry) => {
      // Même règle que recalculateLeaguePoints : les lignes venues d'un tournoi
      // rattaché lui appartiennent et survivent au recalcul, même si le haut
      // fait a depuis quitté le catalogue.
      if (entry.tournamentId) {
        return true;
      }

      if (entry.matchId) {
        return false;
      }

      if (!entry.featId) {
        return true;
      }

      return featRulesById.has(entry.featId);
    })
    .map((entry) => ({
      ...entry,
      date: DateTime.fromJSDate(entry.date).toJSDate(),
    }));

  const featCounts = new Map<string, number>();
  for (const feat of participant.feats) {
    if (feat.matchId) {
      continue;
    }

    if (!featRulesById.has(feat.featId)) {
      continue;
    }

    const currentCount = featCounts.get(feat.featId) || 0;
    featCounts.set(feat.featId, currentCount + 1);
  }

  const pointsMatches = (league.matches || [])
    .filter(
      (match) =>
        match.matchType === "league" &&
        !match.isKillerMatch &&
        (match.status === "CONFIRMED" || typeof match.status === "undefined")
    )
    .sort(
      (a, b) =>
        DateTime.fromJSDate(a.playedAt).toMillis() -
        DateTime.fromJSDate(b.playedAt).toMillis()
    );

  for (const match of pointsMatches) {
    const matchDate = DateTime.fromJSDate(match.playedAt).toJSDate();

    if (match.playerIds.includes(userId)) {
      const outcome = outcomeForPlayer(match.winnerIds, userId);
      const points = pointsForOutcome(pointsRules, outcome);

      rebuiltHistory.push({
        date: matchDate,
        points,
        reason: OUTCOME_REASONS[outcome],
        matchId: match.id,
      });
    }

    if (!match.featAwards || match.featAwards.length === 0) {
      continue;
    }

    const perMatchFeatCounts = new Map<string, number>();

    for (const featAward of match.featAwards) {
      if (featAward.playerId !== userId || featAward.pointsCounted === false) {
        continue;
      }

      const countInCurrentMatch = perMatchFeatCounts.get(featAward.featId) || 0;
      const countInLeague = featCounts.get(featAward.featId) || 0;

      const decision = decideFeatAward(featRulesById.get(featAward.featId), {
        inLeague: countInLeague,
        inEvent: countInCurrentMatch,
      });
      if (!decision.counted) {
        continue;
      }

      rebuiltHistory.push({
        date: matchDate,
        points: decision.feat.points,
        reason: `Haut fait: ${decision.feat.title}`,
        featId: featAward.featId,
        matchId: match.id,
      });

      featCounts.set(featAward.featId, countInLeague + 1);
      perMatchFeatCounts.set(featAward.featId, countInCurrentMatch + 1);
    }
  }

  const sortedHistory = rebuiltHistory.sort(
    (a, b) =>
      DateTime.fromJSDate(a.date).toMillis() -
      DateTime.fromJSDate(b.date).toMillis()
  );

  const totalPoints = sortedHistory.reduce(
    (sum, entry) => sum + entry.points,
    0
  );

  await db.collection(PARTICIPANTS_COLLECTION).updateOne(
    { leagueId: new ObjectId(leagueId), userId },
    {
      $set: {
        points: totalPoints,
        pointsHistory: sortedHistory,
      },
    } as Document
  );

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: DateTime.now().toJSDate() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

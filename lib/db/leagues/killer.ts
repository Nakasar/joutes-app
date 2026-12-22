// Ligues « killer » : attribution des cibles, matchs et confirmations.

import db from "@/lib/mongodb";
import { KillerTarget } from "@/lib/types/League";
import { LeagueMatch, LeagueTypeMatch } from "@/lib/types/Match";
import { ObjectId } from "mongodb";
import { getUserById, getUsersByIds } from "@/lib/db/users";
import { notifyLairOwnersWithTemplate, notifyUserWithTemplate } from "@/lib/services/notifications";
import { getLairById } from "@/lib/db/lairs";
import { createMatch, getMatches } from "@/lib/db/matches";
import { getLeagueById } from "@/lib/db/leagues/core";
import { getLeagueParticipant } from "@/lib/db/leagues/participants";
import { COLLECTION_NAME, PARTICIPANTS_COLLECTION } from "@/lib/db/leagues/shared";

function shuffleArray<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}

function getActiveKillerMatches(
  matches: LeagueMatch[],
  userId: string
): LeagueMatch[] {
  return matches.filter(
    (match) =>
      match.isKillerMatch &&
      match.playerIds.includes(userId) &&
      match.status !== "CONFIRMED"
  );
}

function getKillerTargetsFromMatches(
  matches: LeagueMatch[],
  userId: string
): KillerTarget[] {
  return matches
    .filter(
      (match) =>
        match.isKillerMatch && match.playerIds.includes(userId)
    )
    .map((match) => {
      const opponentId = match.playerIds.find((id) => id !== userId) || userId;
      const status = match.status || "PENDING";
      return {
        targetId: opponentId,
        gameId: match.gameId,
        lairId: match.lairId || "",
        assignedAt: match.createdAt,
        status,
        matchId: match.id,
        reportedBy: match.reportedBy,
        reportedAt: match.reportedAt,
        confirmedBy: match.confirmedBy,
        lairConfirmedBy: match.lairConfirmedBy,
        confirmedAt: match.confirmedAt,
      } as KillerTarget;
    });
}

export async function assignKillerTargets(
  leagueId: string,
  userId: string
): Promise<KillerTarget[]> {
  const league = await getLeagueById(leagueId, {
    includeParticipants: true,
  });
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  if (league.format !== "KILLER" || !league.killerConfig) {
    throw new Error("Cette ligue n&apos;est pas au format KILLER");
  }

  const participant = await getLeagueParticipant(leagueId, userId);
  if (!participant) {
    throw new Error("Vous n&apos;êtes pas inscrit à cette ligue");
  }

  if (participant.isEliminated) {
    throw new Error("Vous avez été éliminé");
  }

  const currentTargets = getKillerTargetsFromMatches(league.matches || [], userId);
  const activeTargets = currentTargets.filter((target) => target.status !== "CONFIRMED");
  const targetLimit = Math.max(1, league.killerConfig.targets || 1);

  if (activeTargets.length >= targetLimit) {
    return currentTargets;
  }

  const user = await getUserById(userId);
  if (!user) {
    throw new Error("Utilisateur non trouvé");
  }

  const eligibleParticipants = league.participants.filter(
    (p) => p.userId !== userId && !p.isEliminated
  );
  const eligibleParticipantMap = new Map(
    eligibleParticipants.map((p) => [p.userId, p])
  );

  const activeCounts = new Map<string, number>();
  for (const participantItem of league.participants) {
    const count = getActiveKillerMatches(league.matches || [], participantItem.userId).length;
    activeCounts.set(participantItem.userId, count);
  }

  const candidateIds = eligibleParticipants
    .map((p) => p.userId)
    .filter((candidateId) =>
      !activeTargets.some((target) => target.targetId === candidateId)
    );

  const candidateUsers = await getUsersByIds(candidateIds);
  const userLairSet = new Set(
    (user.lairs || []).filter((lairId) => league.lairIds.includes(lairId))
  );
  const userGameSet = new Set(
    (user.games || []).filter((gameId) => league.gameIds.includes(gameId))
  );

  if (userLairSet.size === 0 || userGameSet.size === 0) {
    throw new Error("Votre profil ne contient pas de lieux ou jeux compatibles");
  }

  const matchesByOpponent = new Map<string, Set<string>>();
  for (const match of league.matches || []) {
    if (!match.playerIds.includes(userId)) {
      continue;
    }

    for (const opponentId of match.playerIds) {
      if (opponentId === userId) {
        continue;
      }

      const games = matchesByOpponent.get(opponentId) || new Set<string>();
      games.add(match.gameId);
      matchesByOpponent.set(opponentId, games);
    }
  }

  const activeOpponents = new Set(
    getActiveKillerMatches(league.matches || [], userId).map((match) =>
      match.playerIds.find((id) => id !== userId)
    )
  );

  const potentialTargets = candidateUsers
    .map((opponent) => {
      const opponentParticipant = eligibleParticipantMap.get(opponent.id);
      if (!opponentParticipant) {
        return null;
      }

      const opponentActiveCount = activeCounts.get(opponent.id) || 0;
      if (opponentActiveCount >= targetLimit) {
        return null;
      }

      if (activeOpponents.has(opponent.id)) {
        return null;
      }

      const commonLairs = (opponent.lairs || []).filter(
        (lairId) => userLairSet.has(lairId) && league.lairIds.includes(lairId)
      );
      const commonGames = (opponent.games || []).filter(
        (gameId) => userGameSet.has(gameId) && league.gameIds.includes(gameId)
      );
      const playedGames = matchesByOpponent.get(opponent.id) || new Set<string>();
      const availableGames = commonGames.filter(
        (gameId) => !playedGames.has(gameId)
      );

      if (commonLairs.length === 0 || availableGames.length === 0) {
        return null;
      }

      return {
        targetId: opponent.id,
        lairId: commonLairs[Math.floor(Math.random() * commonLairs.length)],
        gameId: availableGames[Math.floor(Math.random() * availableGames.length)],
      };
    })
    .filter((target): target is { targetId: string; lairId: string; gameId: string } =>
      !!target
    );

  if (potentialTargets.length === 0) {
    throw new Error(
      "Tous les matchs sont actuellement générés et vous obtiendrez vos cibles plus tard."
    );
  }

  const neededTargets = targetLimit - activeTargets.length;
  const selectedTargets = shuffleArray(potentialTargets).slice(0, neededTargets);
  const now = new Date();

  const newTargets: KillerTarget[] = [];
  for (const target of selectedTargets) {
    if (newTargets.length + activeTargets.length >= targetLimit) {
      break;
    }

    const opponentActiveCount = activeCounts.get(target.targetId) || 0;
    if (opponentActiveCount >= targetLimit) {
      continue;
    }

    if (activeOpponents.has(target.targetId)) {
      continue;
    }

    const match: Omit<LeagueTypeMatch, "id" | "createdAt"> = {
      matchType: 'league',
      leagueId,
      gameId: target.gameId,
      lairId: target.lairId,
      playedAt: now,
      playerIds: [userId, target.targetId],
      winnerIds: [],
      createdBy: userId,
      status: "PENDING",
      isKillerMatch: true,
    };

    const createdMatch = await createMatch(match);

    newTargets.push({
      targetId: target.targetId,
      gameId: target.gameId,
      lairId: target.lairId,
      assignedAt: now,
      status: "PENDING",
      matchId: createdMatch.id,
    });

    await notifyUserWithTemplate(
      userId,
      "Match de ligue assigné",
      `Un nouveau match a été assigné dans la ligue ${league.name}.`,
      "league-match-assigned",
      leagueId,
      createdMatch.id
    );

    await notifyUserWithTemplate(
      target.targetId,
      "Match de ligue assigné",
      `Un nouveau match a été assigné dans la ligue ${league.name}.`,
      "league-match-assigned",
      leagueId,
      createdMatch.id
    );

    activeCounts.set(target.targetId, opponentActiveCount + 1);
    activeOpponents.add(target.targetId);
  }

  if (newTargets.length === 0) {
    throw new Error(
      "Tous les matchs sont actuellement générés et vous obtiendrez vos cibles plus tard."
    );
  }

  const updatedTargets = [...currentTargets, ...newTargets];

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );

  return updatedTargets;
}

export async function reportKillerMatch(
  leagueId: string,
  userId: string,
  targetId: string | undefined,
  winnerId: string,
  playerScores: Record<string, number> | undefined,
  playedAt: Date,
  reporterDeckId?: string | null,
  matchId?: string
): Promise<string> {
  const league = await getLeagueById(leagueId, {
    includeParticipants: true,
  });
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  if (league.format !== "KILLER" || !league.killerConfig) {
    throw new Error("Cette ligue n&apos;est pas au format KILLER");
  }

  if (!league.participants.some((p) => p.userId === userId)) {
    throw new Error("Vous n'êtes pas inscrit à cette ligue");
  }

  if (!matchId && !targetId) {
    throw new Error("Cible introuvable");
  }

  const matches = await getMatches({
    matchType: 'league',
    leagueId,
  });
  
  let matchDoc: LeagueMatch | undefined;
  if (matchId) {
    matchDoc = matches.find(m => m.id === matchId && m.matchType === 'league') as LeagueMatch;
  } else if (targetId) {
    matchDoc = matches.find(
      m => m.matchType === 'league' &&
      m.isKillerMatch &&
      m.status !== "CONFIRMED" &&
      m.playerIds.includes(userId) &&
      m.playerIds.includes(targetId)
    ) as LeagueMatch;
  }

  if (!matchDoc) {
    throw new Error("Cible introuvable");
  }

  if (matchDoc.status === "CONFIRMED") {
    throw new Error("Ce match est déjà finalisé");
  }

  const isPlayer = matchDoc.playerIds.includes(userId);
  let isLairOwner = false;
  let lair = null;

  if (!isPlayer && matchDoc.lairId) {
    lair = await getLairById(matchDoc.lairId);
    isLairOwner = !!lair && lair.owners.includes(userId);
  }

  if (!isPlayer && !isLairOwner) {
    throw new Error("Vous n&apos;êtes pas autorisé à modifier ce match");
  }

  const normalizedScores = playerScores
    ? matchDoc.playerIds.reduce<Record<string, number>>((acc, playerId) => {
        const rawScore = playerScores?.[playerId];
        const safeScore = Number.isFinite(rawScore)
          ? Math.max(0, Math.floor(rawScore as number))
          : 0;
        acc[playerId] = safeScore;
        return acc;
      }, {})
    : undefined;

  const computedWinnerId = normalizedScores
    ? (() => {
        const scores = Object.values(normalizedScores);
        if (scores.length === 0) return undefined;
        const maxScore = Math.max(...scores);
        const winners = matchDoc.playerIds.filter(
          (playerId) => normalizedScores[playerId] === maxScore
        );
        return winners.length === 1 ? winners[0] : undefined;
      })()
    : winnerId;

  if (!computedWinnerId) {
    throw new Error("Impossible de déterminer un vainqueur");
  }

  if (!matchDoc.playerIds.includes(computedWinnerId)) {
    throw new Error("Le gagnant doit être un joueur du match");
  }

  if (!league.gameIds.includes(matchDoc.gameId)) {
    throw new Error("Ce jeu ne fait pas partie de la ligue");
  }

  if (matchDoc.lairId && !league.lairIds.includes(matchDoc.lairId)) {
    throw new Error("Ce lieu ne fait pas partie de la ligue");
  }

  const now = new Date();

  const updatePayload: { $set: Record<string, unknown>; $unset?: Record<string, ""> } = {
    $set: {
      playedAt,
      playerScores: normalizedScores,
      winnerIds: [computedWinnerId],
      status: "REPORTED",
      reportedBy: userId,
      reportedAt: now,
    },
  };

  if (isPlayer) {
    updatePayload.$unset = {
      confirmedBy: "",
      confirmedAt: "",
    };

    if (reporterDeckId) {
      updatePayload.$set[`decks.${userId}`] = reporterDeckId;
    } else {
      updatePayload.$unset[`decks.${userId}`] = "";
    }
  }

  if (isLairOwner) {
    updatePayload.$set.lairConfirmedBy = userId;
  }

  await db.collection("matches").updateOne(
    { matchType: 'league', leagueId, _id: new ObjectId(matchDoc.id) },
    updatePayload
  );

  if (isPlayer) {
    const opponentId = matchDoc.playerIds.find((id) => id !== userId);
    if (opponentId) {
      await notifyUserWithTemplate(
        opponentId,
        "Résultat de match à confirmer",
        `Le résultat de votre match a été rapporté dans la ligue ${league.name}. Confirmez-le pour valider le match.`,
        "league-match-result-confirmation-request",
        leagueId,
        matchDoc.id
      );
    }

    const requireLair = league.killerConfig.requireLair ?? true;
    if (requireLair && matchDoc.lairId) {
      await notifyLairOwnersWithTemplate(
        matchDoc.lairId,
        "Match à confirmer",
        `Un match de ligue est en attente de confirmation pour votre lieu dans ${league.name}.`,
        "league-match-lair-confirmation-request",
        leagueId,
        matchDoc.id
      );
    }
  }

  if (isLairOwner && matchDoc.confirmedBy) {
    const updatedMatch: LeagueMatch = {
      ...matchDoc,
      playedAt,
      playerScores: normalizedScores,
      winnerIds: [computedWinnerId],
      reportedBy: userId,
      reportedAt: now,
      lairConfirmedBy: userId,
      status: "REPORTED",
    };

    await finalizeKillerMatch(
      leagueId,
      updatedMatch,
      league.killerConfig?.eliminateOnDefeat ?? false
    );
  }

  return matchDoc.id;
}

async function finalizeKillerMatch(
  leagueId: string,
  match: LeagueMatch,
  eliminateOnDefeat: boolean
): Promise<void> {
  const now = new Date();

  await db.collection("matches").updateOne(
    { matchType: 'league', leagueId, _id: new ObjectId(match.id) },
    {
      $set: {
        status: "CONFIRMED",
        confirmedAt: now,
      },
    }
  );

  if (eliminateOnDefeat) {
    const winnerId = match.winnerIds[0];
    const loserId = match.playerIds.find((id) => id !== winnerId);

    if (winnerId && loserId) {
      await db.collection(PARTICIPANTS_COLLECTION).updateOne(
        { leagueId: new ObjectId(leagueId), userId: loserId, isEliminated: { $ne: true } },
        {
          $set: {
            isEliminated: true,
            eliminatedBy: winnerId,
            eliminatedAt: now,
          },
        }
      );
    }
  }

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: now } }
  );
}

export async function confirmKillerMatch(
  leagueId: string,
  matchId: string,
  userId: string
): Promise<void> {
  const league = await getLeagueById(leagueId);
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  const match = league.matches.find((m) => m.id === matchId);
  if (!match || !match.isKillerMatch) {
    throw new Error("Match non trouvé");
  }

  if (!match.playerIds.includes(userId)) {
    throw new Error("Vous ne faites pas partie de ce match");
  }

  if (match.reportedBy === userId) {
    throw new Error("Vous ne pouvez pas confirmer votre propre rapport");
  }

  if (match.confirmedBy) {
    throw new Error("Ce match a déjà été confirmé");
  }

  const requireLair = league.killerConfig?.requireLair ?? true;
  const shouldFinalize = !requireLair || !!match.lairConfirmedBy;

  const confirmedAt = shouldFinalize ? new Date() : undefined;

  await db.collection("matches").updateOne(
    { matchType: 'league', leagueId, _id: new ObjectId(matchId) },
    {
      $set: {
        confirmedBy: userId,
        status: shouldFinalize ? "CONFIRMED" : "REPORTED",
        confirmedAt,
      },
    }
  );

  const updatedMatch: LeagueMatch = {
    ...match,
    confirmedBy: userId,
    status: shouldFinalize ? "CONFIRMED" : "REPORTED",
    confirmedAt,
  };

  if (shouldFinalize) {
    await finalizeKillerMatch(
      leagueId,
      updatedMatch,
      league.killerConfig?.eliminateOnDefeat ?? false
    );
  }
}

export async function confirmKillerMatchLair(
  leagueId: string,
  matchId: string,
  userId: string
): Promise<void> {
  const league = await getLeagueById(leagueId);
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  const match = league.matches.find((m) => m.id === matchId);
  if (!match || !match.isKillerMatch) {
    throw new Error("Match non trouvé");
  }

  if (!match.lairId) {
    throw new Error("Ce match n&apos;a pas de lieu associé");
  }

  const lair = await getLairById(match.lairId);
  if (!lair || !lair.owners.includes(userId)) {
    throw new Error("Vous n&apos;êtes pas autorisé à confirmer pour ce lieu");
  }

  if (match.lairConfirmedBy) {
    throw new Error("Ce match a déjà été confirmé par le lieu");
  }

  const shouldFinalize = !!match.confirmedBy;

  const confirmedAt = shouldFinalize ? new Date() : undefined;

  await db.collection("matches").updateOne(
    { matchType: 'league', leagueId, _id: new ObjectId(matchId) },
    {
      $set: {
        lairConfirmedBy: userId,
        status: shouldFinalize ? "CONFIRMED" : "REPORTED",
        confirmedAt,
      },
    }
  );

  const updatedMatch: LeagueMatch = {
    ...match,
    lairConfirmedBy: userId,
    status: shouldFinalize ? "CONFIRMED" : "REPORTED",
    confirmedAt,
  };

  if (shouldFinalize) {
    await finalizeKillerMatch(
      leagueId,
      updatedMatch,
      league.killerConfig?.eliminateOnDefeat ?? false
    );
  }
}

// Matchs d'une ligue, quel que soit son format.

import db from "@/lib/mongodb";
import { CreateLeagueMatchInput, League } from "@/lib/types/League";
import { LeagueTypeMatch, MatchFeatAward } from "@/lib/types/Match";
import { Document, ObjectId } from "mongodb";
import { nanoid } from "nanoid";
import { decideFeatAward } from "@/lib/leagues/feat-limits";
import { OUTCOME_REASONS, outcomeForPlayer, pointsForOutcome } from "@/lib/leagues/points-rules";
import { createMatch, deleteMatch, getMatches } from "@/lib/db/matches";
import { getLeagueById, isLeagueOrganizer } from "@/lib/db/leagues/core";
import { confirmKillerMatch, confirmKillerMatchLair } from "@/lib/db/leagues/killer";
import { getLeagueParticipant } from "@/lib/db/leagues/participants";
import {
  confirmPointsLeagueMatch,
  confirmPointsLeagueMatchLair,
} from "@/lib/db/leagues/points-matches";
import {
  COLLECTION_NAME,
  FEATS_COLLECTION,
  type LeagueParticipantFeatDocument,
  PARTICIPANTS_COLLECTION,
} from "@/lib/db/leagues/shared";

// Ajouter un match à une ligue et mettre à jour les points des participants
export async function addLeagueMatch(
  leagueId: string,
  matchInput: CreateLeagueMatchInput,
  createdBy: string
): Promise<League | null> {
  const league = await getLeagueById(leagueId, {
    includeParticipants: true,
  });
  if (!league) return null;

  // Vérifier que tous les joueurs sont des participants de la ligue
  const participantIds = league.participants.map((p) => p.userId);
  const allPlayersAreParticipants = matchInput.playerIds.every((playerId) =>
    participantIds.includes(playerId)
  );
  if (!allPlayersAreParticipants) {
    throw new Error("Tous les joueurs doivent être des participants de la ligue");
  }

  // Vérifier que tous les gagnants font partie des joueurs du match
  const normalizedScores = matchInput.playerScores
    ? matchInput.playerIds.reduce<Record<string, number>>((acc, playerId) => {
        const rawScore = matchInput.playerScores?.[playerId];
        const safeScore = Number.isFinite(rawScore)
          ? Math.max(0, Math.floor(rawScore as number))
          : 0;
        acc[playerId] = safeScore;
        return acc;
      }, {})
    : undefined;

  const computedWinnerIds = normalizedScores
    ? (() => {
        const scores = Object.values(normalizedScores);
        if (scores.length === 0) return [];
        const maxScore = Math.max(...scores);
        return matchInput.playerIds.filter(
          (playerId) => normalizedScores[playerId] === maxScore
        );
      })()
    : matchInput.winnerIds;

  const allWinnersArePlayers = computedWinnerIds.every((winnerId) =>
    matchInput.playerIds.includes(winnerId)
  );
  if (!allWinnersArePlayers) {
    throw new Error("Les gagnants doivent faire partie des joueurs du match");
  }

  // Créer le match
  const matchId = nanoid(12);

  // Préparer les featAwards avec l'information de comptabilisation
  const processedFeatAwards: MatchFeatAward[] = [];

  // Préparer les mises à jour de points pour chaque participant du match
  const pointsUpdates: Array<{
    userId: string;
    points: number;
    reason: string;
  }> = [];

  if (league.format === "POINTS" && league.pointsConfig) {
    const {pointsRules} = league.pointsConfig;
    const matchDate = new Date();

    for (const playerId of matchInput.playerIds) {
      const outcome = outcomeForPlayer(computedWinnerIds, playerId);

      pointsUpdates.push({
        userId: playerId,
        points: pointsForOutcome(pointsRules, outcome),
        reason: OUTCOME_REASONS[outcome],
      });
    }

    // Mettre à jour les points de chaque participant
    for (const update of pointsUpdates) {
      const historyEntry = {
        date: matchDate,
        points: update.points,
        reason: update.reason,
        matchId,
      };

      await db.collection(PARTICIPANTS_COLLECTION).updateOne(
        { leagueId: new ObjectId(leagueId), userId: update.userId },
        {
          $inc: { points: update.points },
          $push: { pointsHistory: historyEntry },
        } as Document
      );
    }

    // Attribuer les hauts faits du match
    if (matchInput.featAwards && matchInput.featAwards.length > 0) {
      // Décompte de départ, figé avant la boucle. Le relire à chaque tour
      // remonterait les hauts faits que la boucle vient elle-même d'insérer,
      // et les additionner au compteur du match les compterait deux fois : à
      // partir du deuxième, chacun consommerait deux places du quota de ligue.
      const leagueCountsAtStart = new Map<string, number>();

      for (const featAward of matchInput.featAwards) {
        const participant = await getLeagueParticipant(leagueId, featAward.playerId);
        if (!participant) {
          // Joueur non trouvé, on ajoute quand même le feat mais sans points
          processedFeatAwards.push({
            ...featAward,
            pointsCounted: false,
          });
          continue;
        }

        const feat = pointsRules.feats.find((f) => f.id === featAward.featId);

        // Déjà attribué dans ce match, pour ce joueur : c'est ce que
        // `maxPerEvent` limite. Seules les attributions comptabilisées entrent
        // dans le décompte — un haut fait refusé n'a rien consommé.
        const featCountInThisMatch = processedFeatAwards.filter(
          (fa) => fa.playerId === featAward.playerId &&
            fa.featId === featAward.featId &&
            fa.pointsCounted === true
        ).length;

        const leagueKey = `${featAward.playerId}:${featAward.featId}`;
        if (!leagueCountsAtStart.has(leagueKey)) {
          leagueCountsAtStart.set(
            leagueKey,
            participant.feats.filter((f) => f.featId === featAward.featId).length
          );
        }

        const decision = decideFeatAward(feat, {
          inLeague: (leagueCountsAtStart.get(leagueKey) ?? 0) + featCountInThisMatch,
          inEvent: featCountInThisMatch,
        });

        if (!decision.counted) {
          // Le haut fait reste décerné, mais sans points : l'organisateur voit
          // ce qu'il a attribué, et le récapitulatif dit pourquoi ça ne compte
          // pas.
          processedFeatAwards.push({
            ...featAward,
            pointsCounted: false,
          });
        } else {
          // On peut attribuer les points
          processedFeatAwards.push({
            ...featAward,
            pointsCounted: true,
          });

          // Ajouter le haut fait dans la collection dédiée
          const featDoc: Omit<LeagueParticipantFeatDocument, "_id"> = {
            leagueId: new ObjectId(leagueId),
            userId: featAward.playerId,
            featId: featAward.featId,
            earnedAt: matchDate,
            matchId,
            createdAt: matchDate,
          };

          await db.collection(FEATS_COLLECTION).insertOne(featDoc as Document);

          // Ajouter les points dans l'historique
          const featHistoryEntry = {
            date: matchDate,
            points: decision.feat.points,
            reason: `Haut fait: ${decision.feat.title}`,
            featId: featAward.featId,
            matchId,
          };

          await db.collection(PARTICIPANTS_COLLECTION).updateOne(
            { leagueId: new ObjectId(leagueId), userId: featAward.playerId },
            {
              $inc: { points: decision.feat.points },
              $push: { pointsHistory: featHistoryEntry },
            } as Document
          );
        }
      }
    }
  } else if (matchInput.featAwards) {
    // Si pas en mode POINTS, on ajoute tous les feats sans comptabilisation
    for (const featAward of matchInput.featAwards) {
      processedFeatAwards.push({
        ...featAward,
        pointsCounted: false,
      });
    }
  }

  // Créer le match avec les featAwards traités
  const newMatch: Omit<LeagueTypeMatch, "id" | "createdAt"> = {
    matchType: 'league',
    leagueId,
    gameId: matchInput.gameId,
    playedAt: matchInput.playedAt,
    playerIds: matchInput.playerIds,
    playerScores: normalizedScores,
    winnerIds: computedWinnerIds,
    featAwards: processedFeatAwards.length > 0 ? processedFeatAwards : undefined,
    createdBy,
    notes: matchInput.notes,
    decks: matchInput.decks,
  };

  await createMatch(newMatch);

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

// Supprimer un match d'une ligue (annule aussi les points attribués)
export async function deleteLeagueMatch(
  leagueId: string,
  matchId: string
): Promise<League | null> {
  const league = await getLeagueById(leagueId);
  if (!league) return null;

  const matches = await getMatches({ matchType: 'league', leagueId });
  const match = matches.find(m => m.id === matchId);
  if (!match || match.matchType !== 'league') return null;

  // Annuler les points et hauts faits attribués pour ce match
  if (league.format === "POINTS" && league.pointsConfig) {
    for (const playerId of match.playerIds) {
      const participant = await getLeagueParticipant(leagueId, playerId);
      if (!participant) continue;

      // Calculer les points à retirer (depuis l'historique)
      const matchHistoryEntries = participant.pointsHistory.filter(
        (h) => h.matchId === matchId
      );
      const pointsToRemove = matchHistoryEntries.reduce(
        (sum, entry) => sum + entry.points,
        0
      );

      // Retirer les points et l'historique du participant
      await db.collection(PARTICIPANTS_COLLECTION).updateOne(
        { leagueId: new ObjectId(leagueId), userId: playerId },
        {
          $inc: { points: -pointsToRemove },
          $pull: { pointsHistory: { matchId } },
        } as Document
      );

      // Supprimer les hauts faits liés à ce match
      await db.collection(FEATS_COLLECTION).deleteMany({
        leagueId: new ObjectId(leagueId),
        userId: playerId,
        matchId,
      });
    }
  }

  await deleteMatch(matchId);

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

export async function updateLeagueMatchDeck(
  leagueId: string,
  matchId: string,
  actorUserId: string,
  playerId: string,
  deckId: string | null
): Promise<void> {
  const league = await getLeagueById(leagueId);
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  const match = league.matches.find((m) => m.id === matchId);
  if (!match || match.matchType !== "league") {
    throw new Error("Match non trouvé");
  }

  if (!match.playerIds.includes(playerId)) {
    throw new Error("Le joueur ne fait pas partie de ce match");
  }

  const isManager = await isLeagueOrganizer(leagueId, actorUserId);
  if (!isManager && actorUserId !== playerId) {
    throw new Error("Vous n&apos;êtes pas autorisé à modifier ce deck");
  }

  if (!isManager && !match.playerIds.includes(actorUserId)) {
    throw new Error("Vous n&apos;êtes pas autorisé à modifier ce deck");
  }

  const updateOperation = deckId
    ? {
        $set: {
          [`decks.${playerId}`]: deckId,
          updatedAt: new Date(),
        },
      }
    : {
        $set: { updatedAt: new Date() },
        $unset: { [`decks.${playerId}`]: "" },
      };

  await db.collection("matches").updateOne(
    { matchType: 'league', leagueId, _id: new ObjectId(matchId) },
    updateOperation
  );

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );
}

export async function confirmLeagueMatch(
  leagueId: string,
  matchId: string,
  userId: string
): Promise<void> {
  const league = await getLeagueById(leagueId);
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  const match = league.matches.find((item) => item.id === matchId);
  if (!match || match.matchType !== "league") {
    throw new Error("Match non trouvé");
  }

  if (match.isKillerMatch || league.format === "KILLER") {
    await confirmKillerMatch(leagueId, matchId, userId);
    return;
  }

  await confirmPointsLeagueMatch(leagueId, matchId, userId);
}

export async function confirmLeagueMatchLair(
  leagueId: string,
  matchId: string,
  userId: string
): Promise<void> {
  const league = await getLeagueById(leagueId);
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  const match = league.matches.find((item) => item.id === matchId);
  if (!match || match.matchType !== "league") {
    throw new Error("Match non trouvé");
  }

  if (match.isKillerMatch || league.format === "KILLER") {
    await confirmKillerMatchLair(leagueId, matchId, userId);
    return;
  }

  await confirmPointsLeagueMatchLair(leagueId, matchId, userId);
}

// Participants : inscription, retrait, points et hauts faits donnés à la main.

import db from "@/lib/mongodb";
import { League, LeagueParticipant, PointHistoryEntry } from "@/lib/types/League";
import { Document, ObjectId } from "mongodb";
import { DateTime } from "luxon";
import { User } from "@/lib/types/User";
import { decideFeatAward, FEAT_REFUSAL_MESSAGES } from "@/lib/leagues/feat-limits";
import { getLeagueById } from "@/lib/db/leagues/core";
import {
  COLLECTION_NAME,
  FEATS_COLLECTION,
  type LeagueParticipantDocument,
  type LeagueParticipantFeatDocument,
  type LeagueParticipantManageDetails,
  type LeagueParticipantManageFeat,
  type LeagueParticipantManualPointEntry,
  PARTICIPANTS_COLLECTION,
} from "@/lib/db/leagues/shared";

export async function getLeagueParticipant(leagueId: League['id'], userId: User['id']): Promise<LeagueParticipant | null> {
  const participantDoc = await db.collection(PARTICIPANTS_COLLECTION).findOne({
    leagueId: new ObjectId(leagueId),
    userId: userId,
  });

  if (!participantDoc) {
    return null;
  }

  // Récupérer les hauts faits du participant
  const featDocs = await db.collection(FEATS_COLLECTION)
    .find({
      leagueId: new ObjectId(leagueId),
      userId: userId
    })
    .toArray();

  return {
    userId: participantDoc.userId,
    points: participantDoc.points,
    pointsHistory: (participantDoc.pointsHistory || []).map((h: PointHistoryEntry) => ({
      ...h,
      date: new Date(h.date),
    })),
    feats: featDocs.map((f) => ({
      featId: f.featId,
      earnedAt: new Date(f.earnedAt),
      eventId: f.eventId,
      matchId: f.matchId,
    })),
    joinedAt: new Date(participantDoc.joinedAt),
    eliminatedAt: participantDoc.eliminatedAt ? new Date(participantDoc.eliminatedAt) : undefined,
    eliminatedBy: participantDoc.eliminatedBy,
    isEliminated: participantDoc.isEliminated,
  };
}

export async function getLeagueParticipantManageDetails(
  leagueId: League["id"],
  userId: User["id"]
): Promise<LeagueParticipantManageDetails> {
  const league = await getLeagueById(leagueId);
  if (!league) {
    throw new Error("Ligue non trouvée");
  }

  const participantDoc = await db.collection(PARTICIPANTS_COLLECTION).findOne({
    leagueId: new ObjectId(leagueId),
    userId,
  });

  if (!participantDoc) {
    throw new Error("Participant non trouvé");
  }

  const featRulesById = new Map(
    (league.pointsConfig?.pointsRules.feats || []).map((feat) => [feat.id, feat] as const)
  );

  const featDocs = await db
    .collection(FEATS_COLLECTION)
    .find({
      leagueId: new ObjectId(leagueId),
      userId,
    })
    .sort({ earnedAt: -1 })
    .toArray();

  const feats: LeagueParticipantManageFeat[] = featDocs.map((featDoc) => {
    const featRule = featRulesById.get(featDoc.featId);
    return {
      id: featDoc._id.toString(),
      featId: featDoc.featId,
      title: featRule?.title || featDoc.featId,
      points: featRule?.points || 0,
      earnedAt: new Date(featDoc.earnedAt),
      eventId: featDoc.eventId,
      matchId: featDoc.matchId,
      tournamentId: featDoc.tournamentId,
    };
  });

  type ManualPointCandidate = {
    historyIndex: number;
    date: Date;
    points: number;
    reason: string;
    eventId?: string;
    featId?: string;
    matchId?: string;
    tournamentId?: string;
  };

  const participantPointsHistory: PointHistoryEntry[] =
    participantDoc.pointsHistory || [];

  const manualPointCandidates: ManualPointCandidate[] =
    participantPointsHistory.map(
      (entry: PointHistoryEntry, historyIndex: number) => ({
        historyIndex,
        date: new Date(entry.date),
        points: entry.points,
        reason: entry.reason,
        eventId: entry.eventId,
        featId: entry.featId,
        matchId: entry.matchId,
        tournamentId: entry.tournamentId,
      })
    );

  // Une ligne issue d'un tournoi n'a rien de manuel : la proposer à la
  // suppression laisserait croire qu'on peut la retirer, alors que la
  // prochaine application du tournoi la réécrirait à l'identique.
  const manualPoints: LeagueParticipantManualPointEntry[] = manualPointCandidates
    .filter(
      (entry: ManualPointCandidate) => !entry.featId && !entry.matchId && !entry.tournamentId
    )
    .map((entry: ManualPointCandidate) => ({
      historyIndex: entry.historyIndex,
      date: entry.date,
      points: entry.points,
      reason: entry.reason,
      eventId: entry.eventId,
    }))
    .sort(
      (a: LeagueParticipantManualPointEntry, b: LeagueParticipantManualPointEntry) =>
        DateTime.fromJSDate(b.date).toMillis() -
        DateTime.fromJSDate(a.date).toMillis()
    );

  return {
    feats,
    manualPoints,
  };
}

export async function deleteLeagueParticipantFeat(
  leagueId: League["id"],
  userId: User["id"],
  participantFeatId: string
): Promise<void> {
  let featObjectId: ObjectId;
  try {
    featObjectId = new ObjectId(participantFeatId);
  } catch {
    throw new Error("Identifiant de haut fait invalide");
  }

  const featDoc = await db.collection(FEATS_COLLECTION).findOne<LeagueParticipantFeatDocument>({
    _id: featObjectId,
    leagueId: new ObjectId(leagueId),
    userId,
  });

  if (!featDoc) {
    throw new Error("Haut fait non trouvé");
  }

  // Un haut fait gagné dans un tournoi se retire depuis le tournoi : le
  // supprimer ici le ferait réapparaître à la prochaine application.
  if (featDoc.tournamentId) {
    throw new Error(
      "Ce haut fait vient d'un tournoi rattaché : retirez-le depuis le tournoi."
    );
  }

  const participantDoc = await db.collection(PARTICIPANTS_COLLECTION).findOne({
    leagueId: new ObjectId(leagueId),
    userId,
  });

  if (!participantDoc) {
    throw new Error("Participant non trouvé");
  }

  const pointsHistory: PointHistoryEntry[] = (participantDoc.pointsHistory || []).map(
    (entry: PointHistoryEntry) => ({
      ...entry,
      date: new Date(entry.date),
    })
  );

  const earnedAtMillis = DateTime.fromJSDate(new Date(featDoc.earnedAt)).toMillis();

  let historyIndex = pointsHistory.findIndex((entry: PointHistoryEntry) => {
    if (entry.featId !== featDoc.featId) {
      return false;
    }

    if ((entry.matchId || undefined) !== (featDoc.matchId || undefined)) {
      return false;
    }

    if ((entry.eventId || undefined) !== (featDoc.eventId || undefined)) {
      return false;
    }

    return DateTime.fromJSDate(new Date(entry.date)).toMillis() === earnedAtMillis;
  });

  if (historyIndex < 0) {
    historyIndex = pointsHistory.findIndex((entry: PointHistoryEntry) => {
      if (entry.featId !== featDoc.featId) {
        return false;
      }

      if ((entry.matchId || undefined) !== (featDoc.matchId || undefined)) {
        return false;
      }

      if ((entry.eventId || undefined) !== (featDoc.eventId || undefined)) {
        return false;
      }

      return true;
    });
  }

  const updatedHistory =
    historyIndex >= 0
      ? pointsHistory.filter((_: PointHistoryEntry, index: number) => index !== historyIndex)
      : pointsHistory;

  const totalPoints = updatedHistory.reduce((sum: number, entry: PointHistoryEntry) => {
    const safePoints = Number.isFinite(entry.points) ? entry.points : 0;
    return sum + safePoints;
  }, 0);

  await db.collection(PARTICIPANTS_COLLECTION).updateOne(
    { leagueId: new ObjectId(leagueId), userId },
    {
      $set: {
        points: totalPoints,
        pointsHistory: updatedHistory,
      },
    } as Document
  );

  await db.collection(FEATS_COLLECTION).deleteOne({
    _id: featObjectId,
    leagueId: new ObjectId(leagueId),
    userId,
  });

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: DateTime.now().toJSDate() } }
  );
}

export async function deleteLeagueParticipantManualPointsEntry(
  leagueId: League["id"],
  userId: User["id"],
  historyIndex: number
): Promise<void> {
  if (!Number.isInteger(historyIndex) || historyIndex < 0) {
    throw new Error("Index de points manuel invalide");
  }

  const participantDoc = await db.collection(PARTICIPANTS_COLLECTION).findOne({
    leagueId: new ObjectId(leagueId),
    userId,
  });

  if (!participantDoc) {
    throw new Error("Participant non trouvé");
  }

  const pointsHistory: PointHistoryEntry[] = (participantDoc.pointsHistory || []).map(
    (entry: PointHistoryEntry) => ({
      ...entry,
      date: new Date(entry.date),
    })
  );

  if (historyIndex >= pointsHistory.length) {
    throw new Error("Entrée de points manuelle introuvable");
  }

  const targetEntry = pointsHistory[historyIndex];
  if (targetEntry.matchId || targetEntry.featId || targetEntry.tournamentId) {
    throw new Error("Seuls les ajouts manuels de points peuvent être supprimés ici");
  }

  const updatedHistory = pointsHistory.filter(
    (_: PointHistoryEntry, index: number) => index !== historyIndex
  );
  const totalPoints = updatedHistory.reduce((sum: number, entry: PointHistoryEntry) => {
    const safePoints = Number.isFinite(entry.points) ? entry.points : 0;
    return sum + safePoints;
  }, 0);

  await db.collection(PARTICIPANTS_COLLECTION).updateOne(
    { leagueId: new ObjectId(leagueId), userId },
    {
      $set: {
        points: totalPoints,
        pointsHistory: updatedHistory,
      },
    } as Document
  );

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: DateTime.now().toJSDate() } }
  );
}

// Ajouter un participant à une ligue
export async function addParticipant(
  leagueId: string,
  userId: string
): Promise<League | null> {
  const league = await getLeagueById(leagueId);
  if (!league) return null;

  // Vérifier si l'utilisateur est déjà inscrit
  const existingParticipant = await db.collection(PARTICIPANTS_COLLECTION).findOne({
    leagueId: new ObjectId(leagueId),
    userId: userId,
  });

  if (existingParticipant) {
    return league;
  }

  // Vérifier le nombre maximum de participants
  if (
    league.maxParticipants &&
    league.participantsCount &&
    league.participantsCount >= league.maxParticipants
  ) {
    throw new Error("La ligue a atteint le nombre maximum de participants");
  }

  const newParticipant: Omit<LeagueParticipantDocument, "_id"> = {
    leagueId: new ObjectId(leagueId),
    userId,
    points: 0,
    pointsHistory: [],
    joinedAt: new Date(),
  };

  await db.collection(PARTICIPANTS_COLLECTION).insertOne(newParticipant as Document);
  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

// Retirer un participant d'une ligue
export async function removeParticipant(
  leagueId: string,
  userId: string
): Promise<League | null> {
  // Supprimer le participant
  await db.collection(PARTICIPANTS_COLLECTION).deleteOne({
    leagueId: new ObjectId(leagueId),
    userId: userId,
  });

  // Supprimer tous ses hauts faits
  await db.collection(FEATS_COLLECTION).deleteMany({
    leagueId: new ObjectId(leagueId),
    userId: userId,
  });

  // Mettre à jour la ligue
  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

// Ajouter des points à un participant
export async function addPointsToParticipant(
  leagueId: string,
  userId: string,
  points: number,
  reason: string,
  eventId?: string,
  featId?: string
): Promise<League | null> {
  const participant = await getLeagueParticipant(leagueId, userId);
  if (!participant) return null;

  const historyEntry = {
    date: new Date(),
    points,
    reason,
    eventId,
    featId,
  };

  await db.collection(PARTICIPANTS_COLLECTION).updateOne(
    { leagueId: new ObjectId(leagueId), userId: userId },
    {
      $inc: { points: points },
      $push: { pointsHistory: historyEntry },
    } as Document
  );

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

// Attribuer un haut fait à un participant
export async function awardFeatToParticipant(
  leagueId: string,
  userId: string,
  featId: string,
  eventId?: string
): Promise<League | null> {
  const league = await getLeagueById(leagueId);
  if (!league) return null;

  const participant = await getLeagueParticipant(leagueId, userId);
  if (!participant) return null;

  const feat = league.pointsConfig?.pointsRules.feats.find(
    (f) => f.id === featId
  );
  if (!feat) return null;

  // `maxPerEvent` n'a de sens que rapporté à un événement. Sans `eventId`,
  // l'attribution n'appartient à aucun : on retire la limite plutôt que de la
  // confronter à un décompte de zéro, qui refuserait tout dès qu'elle vaut
  // elle-même zéro. Seule la limite de ligue s'applique alors.
  const scopedFeat = eventId ? feat : { ...feat, maxPerEvent: undefined };

  const decision = decideFeatAward(scopedFeat, {
    inLeague: participant.feats.filter((f) => f.featId === featId).length,
    inEvent: eventId
      ? participant.feats.filter((f) => f.featId === featId && f.eventId === eventId).length
      : 0,
  });
  if (!decision.counted) {
    throw new Error(FEAT_REFUSAL_MESSAGES[decision.reason]);
  }

  const now = new Date();

  // Ajouter le haut fait dans la collection dédiée
  const featDoc: Omit<LeagueParticipantFeatDocument, "_id"> = {
    leagueId: new ObjectId(leagueId),
    userId: userId,
    featId,
    earnedAt: now,
    eventId,
    createdAt: now,
  };

  await db.collection(FEATS_COLLECTION).insertOne(featDoc as Document);

  // Ajouter les points associés
  const historyEntry = {
    date: now,
    points: feat.points,
    reason: `Haut fait: ${feat.title}`,
    eventId,
    featId,
  };

  await db.collection(PARTICIPANTS_COLLECTION).updateOne(
    { leagueId: new ObjectId(leagueId), userId: userId },
    {
      $inc: { points: feat.points },
      $push: { pointsHistory: historyEntry },
    } as Document
  );

  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(leagueId) },
    { $set: { updatedAt: new Date() } }
  );

  return getLeagueById(leagueId, { includeParticipants: true });
}

// Ce que partagent les modules des ligues : noms de collections, formes des
// documents et passage au type public. Ne dépend d'aucun de ses voisins, et ne
// s'importe que depuis ce dossier.

import db from "@/lib/mongodb";
import {
  CreateLeagueInput,
  League,
  LeagueParticipant,
  PointHistoryEntry,
} from "@/lib/types/League";
import { LeagueMatch } from "@/lib/types/Match";
import { Document, ObjectId, WithId } from "mongodb";
import { normalizePointsRules } from "@/lib/leagues/points-rules";

export const COLLECTION_NAME = "leagues";
export const PARTICIPANTS_COLLECTION = "league-participants";
export const FEATS_COLLECTION = "league-participant-feats";

// Type pour une ligue dans MongoDB (avec _id, sans participants)
export type LeagueDocument = Omit<League, "id" | "lairs" | "games" | "creator" | "participantsCount" | "participants"> & { _id: ObjectId };

// Type pour un participant dans MongoDB
export type LeagueParticipantDocument = Omit<LeagueParticipant, "feats"> & {
  _id: ObjectId;
  leagueId: ObjectId;
};

// Type pour un haut fait dans MongoDB
export type LeagueParticipantFeatDocument = {
  _id: ObjectId;
  leagueId: ObjectId;
  userId: string;
  featId: string;
  earnedAt: Date;
  eventId?: string;
  matchId?: string;
  // Tournoi rattaché dont la clôture a produit ce haut fait. Exclusif de
  // `matchId`, qui désigne un match de ligue.
  tournamentId?: string;
  tournamentMatchId?: string;
  createdAt: Date;
};

export type LeagueParticipantManageFeat = {
  id: string;
  featId: string;
  title: string;
  points: number;
  earnedAt: Date;
  eventId?: string;
  matchId?: string;
  tournamentId?: string;
};

export type LeagueParticipantManualPointEntry = {
  historyIndex: number;
  date: Date;
  points: number;
  reason: string;
  eventId?: string;
};

export type LeagueParticipantManageDetails = {
  feats: LeagueParticipantManageFeat[];
  manualPoints: LeagueParticipantManualPointEntry[];
};

// Convertir un document MongoDB en League
export async function toLeague(
  doc: WithId<Document>,
  includeParticipants: boolean = false,
  matchesOverride?: LeagueMatch[]
): Promise<League> {
  const leagueId = doc._id.toString();

  let participants: LeagueParticipant[] = [];

  if (includeParticipants) {
    // Récupérer les participants avec leurs hauts faits depuis les nouvelles collections
    const participantDocs = await db.collection(PARTICIPANTS_COLLECTION)
      .find({ leagueId: new ObjectId(leagueId) })
      .toArray();

    // Les hauts faits de toute la ligue en une lecture, répartis ensuite.
    const featDocsByUser = Map.groupBy(
      participantDocs.length > 0
        ? await db.collection(FEATS_COLLECTION).find({ leagueId: doc._id }).toArray()
        : [],
      (feat) => feat.userId as string
    );

    participants = participantDocs.map((p) => {
      const featDocs = featDocsByUser.get(p.userId) ?? [];

      return {
        userId: p.userId,
        points: p.points,
        pointsHistory: (p.pointsHistory || []).map((h: PointHistoryEntry) => ({
          ...h,
          date: new Date(h.date),
        })),
        feats: featDocs.map((f) => ({
          featId: f.featId,
          earnedAt: new Date(f.earnedAt),
          eventId: f.eventId,
          matchId: f.matchId,
          tournamentId: f.tournamentId,
        })),
        joinedAt: new Date(p.joinedAt),
        eliminatedAt: p.eliminatedAt ? new Date(p.eliminatedAt) : undefined,
        eliminatedBy: p.eliminatedBy,
        isEliminated: p.isEliminated,
      };
    });
  }

  return {
    id: leagueId,
    name: doc.name,
    description: doc.description,
    banner: doc.banner,
    format: doc.format,
    killerConfig: doc.killerConfig,
    // Le barème est complété à la lecture : une ligue créée avant les tournois
    // rattachés n'a en base ni points de nul ni table de rangs, et tout ce qui
    // lit `pointsConfig` doit pouvoir compter dessus sans se méfier.
    pointsConfig: doc.pointsConfig && {
      ...doc.pointsConfig,
      pointsRules: normalizePointsRules(doc.pointsConfig.pointsRules),
    },
    startDate: doc.startDate ? new Date(doc.startDate) : undefined,
    endDate: doc.endDate ? new Date(doc.endDate) : undefined,
    registrationDeadline: doc.registrationDeadline
      ? new Date(doc.registrationDeadline)
      : undefined,
    status: doc.status,
    creatorId: doc.creatorId,
    creator: doc.creator,
    organizerIds: doc.organizerIds || [],
    participantsCount: doc.participantsCount,
    participants,
    maxParticipants: doc.maxParticipants,
    minParticipants: doc.minParticipants,
    isPublic: doc.isPublic,
    invitationCode: doc.invitationCode,
    gameIds: doc.gameIds.map((g: ObjectId) => g.toString()) || [],
    games: doc.games || [],
    lairIds: doc.lairIds.map((g: ObjectId) => g.toString()) || [],
    lairs: doc.lairs || [],
    matches: (matchesOverride || doc.matches || []).map((m: LeagueMatch) => ({
      ...m,
      playedAt: new Date(m.playedAt),
      createdAt: new Date(m.createdAt),
      reportedAt: m.reportedAt ? new Date(m.reportedAt) : undefined,
      confirmedAt: m.confirmedAt ? new Date(m.confirmedAt) : undefined,
    })),
    createdAt: new Date(doc.createdAt),
    updatedAt: new Date(doc.updatedAt),
  };
}

// Convertir une League en document MongoDB (sans id ni participants)
export function toDocument(
  league: CreateLeagueInput
): Omit<LeagueDocument, "_id"> {
  return {
    name: league.name,
    description: league.description,
    banner: league.banner,
    format: league.format,
    killerConfig: league.killerConfig,
    pointsConfig: league.pointsConfig,
    startDate: league.startDate,
    endDate: league.endDate,
    registrationDeadline: league.registrationDeadline,
    status: league.status,
    creatorId: league.creatorId,
    organizerIds: league.organizerIds,
    maxParticipants: league.maxParticipants,
    minParticipants: league.minParticipants,
    isPublic: league.isPublic,
    invitationCode: league.invitationCode,
    gameIds: league.gameIds,
    lairIds: league.lairIds,
    matches: league.matches || [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

// Récupérer les matchs d'une ligue
export async function getLeagueMatches(leagueId: string): Promise<LeagueMatch[]> {
  const matchesRaw = await db.collection('matches')
    .aggregate<LeagueMatch>([
      {
        $match: {
          matchType: 'league',
          leagueId,
        },
      },
      {
        $lookup: {
          from: 'lairs',
          localField: 'lairId',
          foreignField: '_id',
          as: 'lair',
          pipeline: [
            {
              $project: {
                _id: 1,
                id: { $toString: "$_id" },
                name: 1,
              },
            },
          ],
        }
      },
      {
        $addFields: {
          lairName: { $arrayElemAt: ["$lair.name", 0] },
          id: { $toString: "$_id" },
        }
      },
      {
        $project: {
          lair: 0,
          _id: 0,
        },
      },
    ])
    .toArray();
  
  return matchesRaw;
}

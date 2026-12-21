// La ligue elle-même : création, lecture, réglages, suppression, recherche, droits.

import db from "@/lib/mongodb";
import { escapeRegex } from "@/lib/utils/regex";
import {
  CreateLeagueInput,
  League,
  PaginatedLeaguesResult,
  SearchLeaguesOptions,
  UpdateLeagueInput,
} from "@/lib/types/League";
import { Document, Filter, ObjectId } from "mongodb";
import { nanoid } from "nanoid";
import { DISPLAY_AVATAR_EXPRESSION } from "@/lib/users/document";
import {
  COLLECTION_NAME,
  getLeagueMatches,
  type LeagueDocument,
  PARTICIPANTS_COLLECTION,
  toDocument,
  toLeague,
} from "@/lib/db/leagues/shared";

// Créer une nouvelle ligue
export async function createLeague(
  input: CreateLeagueInput
): Promise<League> {
  const doc = toDocument(input);

  // Générer un code d'invitation si la ligue est privée
  if (!input.isPublic && !input.invitationCode) {
    doc.invitationCode = nanoid(10);
  }

  const result = await db.collection(COLLECTION_NAME).insertOne(doc);

  return {
    id: result.insertedId.toString(),
    ...input,
    participants: input.participants || [],
    matches: input.matches || [],
    invitationCode: doc.invitationCode,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    games: [],
    lairs: [],
  };
}

// Récupérer une ligue par son ID
type GetLeagueByIdOptions = {
  includeParticipants?: boolean;
};

export async function getLeagueById(
  id: string,
  options: GetLeagueByIdOptions = {}
): Promise<League | null> {
  const { includeParticipants = false } = options;

  try {
    const doc = await db
      .collection(COLLECTION_NAME)
      .aggregate<LeagueDocument>([
        {
          $match: { _id: new ObjectId(id) }
        },
        {
          $lookup: {
            from: PARTICIPANTS_COLLECTION,
            localField: "_id",
            foreignField: "leagueId",
            as: "participantsTemp",
          }
        },
        {
          $addFields: {
            participantsCount: { $size: "$participantsTemp" },
          }
        },
        {
          $project: {
            participantsTemp: 0,
          },
        },
        {
          $addFields: {
            creatorId: { $toObjectId: "$creatorId" },
          }
        },
        {
          $lookup: {
            from: "user",
            localField: "creatorId",
            foreignField: "_id",
            as: "creator",
            pipeline: [
              {
                $addFields: {
                  _id: { $toString: "$_id" },
                  id: { $toString: "$_id" },
                },
              },
              {
                $project: {
                  _id: 1,
                  id: 1,
                  username: 1,
                  displayName: 1,
                  discriminator: 1,
                  avatar: DISPLAY_AVATAR_EXPRESSION,
                },
              },
            ],
          },
        },
        {
          $unwind: '$creator',
        },
        {
          $addFields: {
            creatorId: {$toString: "$creatorId"},
            gameIds: {
              $map: {
                input: "$gameIds",
                as: "gid",
                in: {$toObjectId: "$$gid"}
              }
            },
            lairIds: {
              $map: {
                input: "$lairIds",
                as: "lid",
                in: {$toObjectId: "$$lid"}
              }
            }
          }
        },
        {
          $lookup: {
            from: 'games',
            localField: 'gameIds',
            foreignField: '_id',
            as: 'games',
            pipeline: [
              {
                $addFields: {
                  _id: { $toString: "$_id" },
                  id: { $toString: "$_id" },
                }
              },
              {
                $project: {
                  _id: 1,
                  id: 1,
                  name: 1,
                  slug: 1,
                  icon: 1,
                },
              },
            ],
          }
        },
        {
          $lookup: {
            from: 'lairs',
            localField: 'lairIds',
            foreignField: '_id',
            as: 'lairs',
            pipeline: [
              {
                $addFields: {
                  _id: { $toString: "$_id" },
                  id: { $toString: "$_id" },
                }
              },
              {
                $project: {
                  id: 1,
                  _id: 1,
                  name: 1,
                },
              },
            ],
          }
        }
      ]).next();

    if (!doc) {
      return null;
    }

    const matches = await getLeagueMatches(id);
    return toLeague(doc, includeParticipants, matches);
  } catch {
    return null;
  }
}

// Récupérer une ligue par son code d'invitation
export async function getLeagueByInvitationCode(
  code: string
): Promise<League | null> {
  const doc = await db
    .collection(COLLECTION_NAME)
    .findOne({invitationCode: code});

  if (!doc) {
    return null;
  }

  const matches = await getLeagueMatches(doc._id.toString());
  return toLeague(doc, false, matches);
}

// Mettre à jour une ligue
export async function updateLeague(
  id: string,
  input: UpdateLeagueInput
): Promise<League | null> {
  const updateData = {
    ...input,
    updatedAt: new Date(),
  };

  const result = await db.collection(COLLECTION_NAME).findOneAndUpdate(
    {_id: new ObjectId(id)},
    {$set: updateData},
    {returnDocument: "after"}
  );
  if (!result) {
    return null;
  }

  const matches = await getLeagueMatches(id);
  return toLeague(result, false, matches);
}

// Supprimer une ligue
export async function deleteLeague(id: string): Promise<boolean> {
  // Supprimer tous les matchs de la ligue
  await db.collection("matches").deleteMany({
    matchType: 'league',
    leagueId: id,
  });

  const result = await db
    .collection(COLLECTION_NAME)
    .deleteOne({_id: new ObjectId(id)});
  return result.deletedCount === 1;
}

// Rechercher des ligues avec pagination
export async function searchLeagues(
  options: SearchLeaguesOptions
): Promise<PaginatedLeaguesResult> {
  const {
    search,
    status,
    format,
    gameIds,
    creatorId,
    participantId,
    isPublic,
    page = 1,
    limit = 10,
  } = options;

  const filter: Filter<Document> = {};

  // Filtrer par visibilité
  if (isPublic !== undefined) {
    filter.isPublic = isPublic;
  }

  // Recherche textuelle
  if (search) {
    filter.$or = [
      {name: {$regex: escapeRegex(search), $options: "i"}},
      {description: {$regex: escapeRegex(search), $options: "i"}},
    ];
  }

  // Filtrer par statut
  if (status) {
    if (Array.isArray(status)) {
      filter.status = {$in: status};
    } else {
      filter.status = status;
    }
  }

  // Filtrer par format
  if (format) {
    filter.format = format;
  }

  // Filtrer par jeux
  if (gameIds && gameIds.length > 0) {
    filter.gameIds = {$in: gameIds};
  }

  // Filtrer par créateur
  if (creatorId) {
    filter.creatorId = creatorId;
  }

  // Filtrer par participant
  if (participantId) {
    // On doit chercher dans la collection participants
    const participantLeagueIds = await db.collection(PARTICIPANTS_COLLECTION)
      .find({ userId: participantId })
      .project({ leagueId: 1 })
      .toArray();

    const leagueIds = participantLeagueIds.map(p => p.leagueId);
    filter._id = { $in: leagueIds };
  }

  const skip = (page - 1) * limit;

  const [leagueDocs, total] = await Promise.all([
    db
      .collection(COLLECTION_NAME)
      .find(filter)
      .sort({createdAt: -1})
      .skip(skip)
      .limit(limit)
      .toArray(),
    db.collection(COLLECTION_NAME).countDocuments(filter),
  ]);

  // Les participants de toutes les ligues de la page, comptés en une lecture.
  const counts = new Map(
    leagueDocs.length === 0
      ? []
      : (
          await db
            .collection(PARTICIPANTS_COLLECTION)
            .aggregate<{ _id: ObjectId; count: number }>([
              { $match: { leagueId: { $in: leagueDocs.map((doc) => doc._id) } } },
              { $group: { _id: "$leagueId", count: { $sum: 1 } } },
            ])
            .toArray()
        ).map((row) => [row._id.toString(), row.count] as const)
  );
  const leaguesWithCounts = leagueDocs.map((doc) => ({
    ...doc,
    participantsCount: counts.get(doc._id.toString()) ?? 0,
  }));

  return {
    leagues: await Promise.all(leaguesWithCounts.map(doc => toLeague(doc, false))),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/** Ligues dont l'utilisateur est créateur ou organisateur. */
export async function getLeaguesManagedBy(userId: string): Promise<League[]> {
  const docs = await db
    .collection(COLLECTION_NAME)
    .find({ $or: [{ creatorId: userId }, { organizerIds: userId }] })
    .sort({ createdAt: -1 })
    .toArray();
  return Promise.all(docs.map((doc) => toLeague(doc)));
}

// Vérifier si un utilisateur est organisateur ou créateur d'une ligue
export async function isLeagueOrganizer(
  leagueId: string,
  userId: string
): Promise<boolean> {
  const league = await getLeagueById(leagueId);
  if (!league) return false;

  return (
    league.creatorId === userId || league.organizerIds.includes(userId)
  );
}

// Récupérer les ligues d'un utilisateur (créées ou participées)
export async function getUserLeagues(
  userId: string,
  options: { page?: number; limit?: number } = {}
): Promise<PaginatedLeaguesResult> {
  const {page = 1, limit = 10} = options;

  // Récupérer les IDs des ligues avec lesquelles l'utilisateur est participant
  const participantLeagueIds = await db.collection(PARTICIPANTS_COLLECTION)
    .find({ userId: userId })
    .project({ leagueId: 1 })
    .toArray();

  const filter: Filter<Document> = {
    $or: [
      {creatorId: userId},
      {organizerIds: userId},
      { _id: { $in: participantLeagueIds.map(p => p.leagueId) } },
    ],
  };

  const skip = (page - 1) * limit;

  const [leagues, total] = await Promise.all([
    db
      .collection(COLLECTION_NAME)
      .find(filter)
      .sort({updatedAt: -1})
      .skip(skip)
      .limit(limit)
      .toArray(),
    db.collection(COLLECTION_NAME).countDocuments(filter),
  ]);

  return {
    leagues: await Promise.all(leagues.map((doc) => toLeague(doc, false))),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

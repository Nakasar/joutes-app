// Classement d'une ligue.

import db from "@/lib/mongodb";
import { League, LeagueParticipant } from "@/lib/types/League";
import { Document, ObjectId } from "mongodb";
import { DISPLAY_AVATAR_EXPRESSION } from "@/lib/users/document";
import {
  COLLECTION_NAME,
  FEATS_COLLECTION,
  PARTICIPANTS_COLLECTION,
} from "@/lib/db/leagues/shared";

export type LeagueRankingParticipant = LeagueParticipant & {
  rank: number;
  wins?: number;
  losses?: number;
  ratio?: number;
  user?: {
    id: string;
    discriminator?: string;
    displayName?: string;
    avatar?: string;
    username: string;
  };
};

type GetLeagueRankingOptions = {
  page?: number;
  limit?: number;
};

export async function getLeagueParticipantsCount(
  leagueId: string
): Promise<number> {
  if (!ObjectId.isValid(leagueId)) {
    return 0;
  }

  return db.collection(PARTICIPANTS_COLLECTION).countDocuments({
    leagueId: new ObjectId(leagueId),
  });
}

// Obtenir le classement d'une ligue
export async function getLeagueRanking(
  leagueId: string,
  options: GetLeagueRankingOptions = {}
): Promise<LeagueRankingParticipant[]> {
  if (!ObjectId.isValid(leagueId)) {
    return [];
  }

  const leagueObjectId = new ObjectId(leagueId);
  const leagueDoc = await db.collection(COLLECTION_NAME).findOne<{
    format?: League["format"];
  }>(
    { _id: leagueObjectId },
    {
      projection: {
        format: 1,
      },
    }
  );

  if (!leagueDoc?.format) {
    return [];
  }

  const hasPagination =
    Number.isFinite(options.limit) && (options.limit || 0) > 0;
  const page =
    hasPagination && Number.isFinite(options.page) && (options.page || 0) > 0
      ? Math.floor(options.page as number)
      : 1;
  const limit = hasPagination
    ? Math.floor(options.limit as number)
    : 100;
  const skip = hasPagination ? (page - 1) * limit : 0;
  const rankOffset = skip;

  if (leagueDoc.format === "KILLER") {
    const pipeline: Document[] = [
      { $match: { leagueId: leagueObjectId } },
      {
        $addFields: {
          userObjectId: { $toObjectId: "$userId" },
        },
      },
      {
        $lookup: {
          from: "user",
          localField: "userObjectId",
          foreignField: "_id",
          as: "user",
          pipeline: [
            {
              $project: {
                _id: 1,
                username: 1,
                displayName: 1,
                discriminator: 1,
                avatar: DISPLAY_AVATAR_EXPRESSION,
              },
            },
          ],
        },
      },
      { $unwind: "$user" },
      {
        $lookup: {
          from: "matches",
          let: { participantId: "$userId", leagueId: "$leagueId" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$matchType", "league"] },
                    { $eq: ["$leagueId", { $toString: "$$leagueId" }] },
                    { $eq: ["$status", "CONFIRMED"] },
                    { $in: ["$$participantId", "$playerIds"] },
                  ],
                },
              },
            },
            {
              $project: {
                playerIds: 1,
                winnerIds: 1,
              },
            },
          ],
          as: "killerMatches",
        },
      },
      {
        $addFields: {
          wins: {
            $size: {
              $filter: {
                input: "$killerMatches",
                as: "match",
                cond: { $in: ["$userId", "$$match.winnerIds"] },
              },
            },
          },
          losses: {
            $size: {
              $filter: {
                input: "$killerMatches",
                as: "match",
                cond: {
                  $and: [
                    { $gt: [{ $size: "$$match.winnerIds" }, 0] },
                    { $not: { $in: ["$userId", "$$match.winnerIds"] } },
                  ],
                },
              },
            },
          },
        },
      },
      {
        $addFields: {
          ratio: {
            $add: [
              { $multiply: ["$wins", 1] },
              { $multiply: ["$losses", -1] },
            ],
          },
        },
      },
      {
        $lookup: {
          from: FEATS_COLLECTION,
          let: {
            userId: { $toString: "$userObjectId" },
            leagueId: "$leagueId",
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$userId", "$$userId"] },
                    { $eq: ["$leagueId", "$$leagueId"] },
                  ],
                },
              },
            },
          ],
          as: "feats",
        },
      },
      {
        $addFields: {
          userId: { $toString: "$userObjectId" },
          "user.id": { $toString: "$user._id" },
          feats: {
            $map: {
              input: "$feats",
              as: "feat",
              in: {
                featId: "$$feat.featId",
                earnedAt: "$$feat.earnedAt",
                eventId: "$$feat.eventId",
                matchId: "$$feat.matchId",
              },
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          "user._id": 0,
          leagueId: 0,
          userObjectId: 0,
          killerMatches: 0,
        },
      },
      { $sort: { ratio: -1, wins: -1, joinedAt: 1 } },
    ];

    if (hasPagination) {
      pipeline.push({ $skip: skip }, { $limit: limit });
    } else {
      pipeline.push({ $limit: limit });
    }

    const participants = await db
      .collection(PARTICIPANTS_COLLECTION)
      .aggregate<Omit<LeagueRankingParticipant, "rank">>(pipeline)
      .toArray();

    return participants.map((participant, index) => ({
      ...participant,
      rank: rankOffset + index + 1,
    }));
  }

  const pipeline: Document[] = [
    { $match: { leagueId: leagueObjectId } },
    { $sort: { points: -1, joinedAt: 1 } },
  ];

  if (hasPagination) {
    pipeline.push({ $skip: skip }, { $limit: limit });
  } else {
    pipeline.push({ $limit: limit });
  }

  pipeline.push(
    {
      $addFields: {
        userId: { $toObjectId: "$userId" },
      },
    },
    {
      $lookup: {
        from: "user",
        localField: "userId",
        foreignField: "_id",
        as: "user",
        pipeline: [
          {
            $project: {
              _id: 1,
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
      $unwind: "$user",
    },
    {
      $lookup: {
        from: FEATS_COLLECTION,
        let: { userId: { $toString: "$userId" }, leagueId: "$leagueId" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$userId", "$$userId"] },
                  { $eq: ["$leagueId", "$$leagueId"] },
                ],
              },
            },
          },
        ],
        as: "feats",
      },
    },
    {
      $addFields: {
        userId: { $toString: "$userId" },
        "user.id": { $toString: "$user._id" },
        feats: {
          $map: {
            input: "$feats",
            as: "feat",
            in: {
              featId: "$$feat.featId",
              earnedAt: "$$feat.earnedAt",
              eventId: "$$feat.eventId",
              matchId: "$$feat.matchId",
            },
          },
        },
      },
    },
    {
      $project: {
        _id: 0,
        "user._id": 0,
        leagueId: 0,
      },
    }
  );

  const participants = await db
    .collection(PARTICIPANTS_COLLECTION)
    .aggregate<Omit<LeagueRankingParticipant, "rank">>(pipeline)
    .toArray();

  return participants.map((participant, index) => ({
    ...participant,
    rank: rankOffset + index + 1,
  }));
}

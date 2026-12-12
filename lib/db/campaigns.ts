import 'server-only';

import { ObjectId, type Document, type WithId } from "mongodb";
import db from "@/lib/mongodb";
import { getUsersByIds } from "@/lib/db/users";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";
import type { Campaign } from "@/lib/types/Character";
import type { PlayGroup } from "@/lib/types/PlayGroup";

const CAMPAIGNS = "campaigns";

export class CampaignError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "CampaignError";
    this.status = status;
  }
}

async function toCampaigns(docs: WithId<Document>[]): Promise<Campaign[]> {
  const gameIds = [...new Set(docs.map((doc) => doc.gameId?.toString()).filter(Boolean))].map((id) => new ObjectId(id));
  const games = gameIds.length ? await db.collection("games").find({ _id: { $in: gameIds } }, { projection: { slug: 1, name: 1 } }).toArray() : [];
  const gameMap = new Map(games.map((game) => [game._id.toString(), game]));
  const users = await getUsersByIds([...new Set(docs.map((doc) => doc.gmUserId as string))]);
  const names = new Map(users.map((user) => [user.id, user.displayName || user.username || ""]));
  return docs.map((doc) => {
    const game = doc.gameId ? gameMap.get(doc.gameId.toString()) : undefined;
    return {
      id: doc._id.toString(),
      playGroupId: doc.playGroupId,
      name: doc.name,
      ...(game ? { gameId: game._id.toString(), gameSlug: game.slug, gameName: game.name } : {}),
      gmUserId: doc.gmUserId,
      ...(names.get(doc.gmUserId) ? { gmName: names.get(doc.gmUserId) } : {}),
      ...(doc.product ? { product: doc.product } : {}),
      status: doc.status ?? "active",
      sessionCount: doc.sessionCount ?? 0,
      createdAt: (doc.createdAt as Date).toISOString(),
      updatedAt: (doc.updatedAt as Date).toISOString(),
    };
  });
}

export async function listCampaigns(playGroupId: string): Promise<Campaign[]> {
  const docs = await db.collection(CAMPAIGNS).find({ playGroupId }).sort({ status: 1, updatedAt: -1 }).limit(100).toArray();
  return toCampaigns(docs);
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  if (!ObjectId.isValid(id)) return null;
  const doc = await db.collection(CAMPAIGNS).findOne({ _id: new ObjectId(id) });
  return doc ? (await toCampaigns([doc]))[0] : null;
}

/** Les campagnes des groupes où je joue : pour rattacher une fiche. */
export async function listCampaignsForUser(userId: string): Promise<(Campaign & { playGroupName: string })[]> {
  const groups = await db.collection("playGroups").find({ "members.userId": userId }, { projection: { id: 1, name: 1 } }).toArray();
  if (!groups.length) return [];
  const names = new Map(groups.map((group) => [group.id as string, group.name as string]));
  const docs = await db
    .collection(CAMPAIGNS)
    .find({ playGroupId: { $in: [...names.keys()] }, status: "active" })
    .sort({ updatedAt: -1 })
    .limit(100)
    .toArray();
  return (await toCampaigns(docs)).map((campaign) => ({ ...campaign, playGroupName: names.get(campaign.playGroupId) ?? "" }));
}

function isGroupAdmin(group: PlayGroup, userId: string): boolean {
  return group.members.some((member) => member.userId === userId && (member.role === "owner" || member.role === "admin"));
}

export type CampaignInput = {
  name: string;
  gameId?: string | null;
  product?: { gameSlug: string; productId: string; name: string } | null;
  gmUserId?: string;
  status?: "active" | "ended";
};

/** Crée une campagne dans un groupe ; son créateur en est le MJ. */
export async function createCampaign(playGroupId: string, userId: string, input: CampaignInput): Promise<Campaign> {
  const group = await getPlayGroupByIdAndUser(playGroupId, userId);
  if (!group) throw new CampaignError("Groupe introuvable.", 404);
  const now = new Date();
  const gmUserId = input.gmUserId && group.members.some((member) => member.userId === input.gmUserId) ? input.gmUserId : userId;
  const result = await db.collection(CAMPAIGNS).insertOne({
    playGroupId,
    name: input.name.trim().slice(0, 100),
    ...(input.gameId && ObjectId.isValid(input.gameId) ? { gameId: new ObjectId(input.gameId) } : {}),
    ...(input.product ? { product: input.product } : {}),
    gmUserId,
    status: "active",
    sessionCount: 0,
    createdById: userId,
    createdAt: now,
    updatedAt: now,
  });
  return (await getCampaign(result.insertedId.toString()))!;
}

/** Le MJ, ou un administrateur du groupe, modifie la campagne. */
export async function updateCampaign(id: string, userId: string, input: Partial<CampaignInput>): Promise<Campaign> {
  const campaign = await getCampaign(id);
  if (!campaign) throw new CampaignError("Campagne introuvable.", 404);
  const group = await getPlayGroupByIdAndUser(campaign.playGroupId, userId);
  if (!group) throw new CampaignError("Campagne introuvable.", 404);
  if (campaign.gmUserId !== userId && !isGroupAdmin(group, userId)) throw new CampaignError("Seul le MJ modifie la campagne.", 403);
  const set: Document = { updatedAt: new Date() };
  const unset: Document = {};
  if (input.name !== undefined) set.name = input.name.trim().slice(0, 100) || campaign.name;
  if (input.status) set.status = input.status;
  if (input.gameId !== undefined) {
    if (input.gameId && ObjectId.isValid(input.gameId)) set.gameId = new ObjectId(input.gameId);
    else unset.gameId = "";
  }
  if (input.product !== undefined) {
    if (input.product) set.product = input.product;
    else unset.product = "";
  }
  if (input.gmUserId) {
    if (!group.members.some((member) => member.userId === input.gmUserId)) throw new CampaignError("Le MJ doit être membre du groupe.");
    set.gmUserId = input.gmUserId;
  }
  await db.collection(CAMPAIGNS).updateOne({ _id: new ObjectId(id) }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  return (await getCampaign(id))!;
}

export async function deleteCampaign(id: string, userId: string): Promise<void> {
  const campaign = await updateCampaign(id, userId, {});
  await db.collection("characters").updateMany({ campaignId: new ObjectId(campaign.id) }, { $unset: { campaignId: "" } });
  await db.collection(CAMPAIGNS).deleteOne({ _id: new ObjectId(campaign.id) });
}

/** Compte une séance de plus ; rend son numéro. */
export async function countCampaignSession(id: string): Promise<number> {
  const doc = await db
    .collection(CAMPAIGNS)
    .findOneAndUpdate({ _id: new ObjectId(id) }, { $inc: { sessionCount: 1 }, $set: { updatedAt: new Date() } }, { returnDocument: "after" });
  return doc?.sessionCount ?? 0;
}

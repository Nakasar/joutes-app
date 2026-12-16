import "server-only";
import type { Locale } from "@/i18n/config";

import db from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import type {
  ContentSubscription,
  ContentSubscriptionChannels,
  ContentSubscriptionKind,
} from "@/lib/daily-quiz/subscriptions";

/**
 * Les abonnements aux rendez-vous (quiz du jour, plus tard d'autres
 * mini-jeux) : un par joueur, rendez-vous et jeu.
 */
export const SUBSCRIPTIONS = "contentSubscriptions";

type SubscriptionDoc = Omit<ContentSubscription, "id"> & { _id: ObjectId };

const subscriptions = () => db.collection<SubscriptionDoc>(SUBSCRIPTIONS);

function toSubscription({ _id, ...rest }: SubscriptionDoc): ContentSubscription {
  return { ...rest, id: _id.toHexString() };
}

export async function listUserSubscriptions(userId: string, kind?: ContentSubscriptionKind): Promise<ContentSubscription[]> {
  const docs = await subscriptions()
    .find({ userId, ...(kind ? { kind } : {}) })
    .sort({ createdAt: 1 })
    .toArray();
  return docs.map(toSubscription);
}

export async function getUserSubscription(userId: string, kind: ContentSubscriptionKind, gameId: string): Promise<ContentSubscription | null> {
  const doc = await subscriptions().findOne({ userId, kind, gameId });
  return doc ? toSubscription(doc) : null;
}

/** Crée ou met à jour l'abonnement (un seul par joueur, rendez-vous et jeu). */
export async function upsertSubscription(
  userId: string,
  { kind, gameId, channels, hour, lang }: { kind: ContentSubscriptionKind; gameId: string; channels: ContentSubscriptionChannels; hour: number; lang?: Locale }
): Promise<ContentSubscription> {
  const now = new Date();
  const doc = await subscriptions().findOneAndUpdate(
    { userId, kind, gameId },
    { $set: { channels, hour, ...(lang ? { lang } : {}), updatedAt: now }, $setOnInsert: { userId, kind, gameId, createdAt: now } },
    { upsert: true, returnDocument: "after" }
  );
  return toSubscription(doc!);
}

export async function deleteSubscription(userId: string, kind: ContentSubscriptionKind, gameId: string): Promise<boolean> {
  const result = await subscriptions().deleteOne({ userId, kind, gameId });
  return result.deletedCount > 0;
}

/**
 * Les abonnements à envoyer cette heure-ci et pas encore servis aujourd'hui,
 * par lots. `markSent` les retire de la file : rappeler la fonction donne le
 * lot suivant.
 */
export async function listDueSubscriptions(
  kind: ContentSubscriptionKind,
  { hour, day, limit }: { hour: number; day: string; limit: number }
): Promise<ContentSubscription[]> {
  const docs = await subscriptions()
    .find({ kind, hour: { $lte: hour }, lastSentDay: { $ne: day } })
    .sort({ gameId: 1, _id: 1 })
    .limit(limit)
    .toArray();
  return docs.map(toSubscription);
}

/**
 * Réserve l'envoi du jour d'un abonnement, juste avant d'envoyer : rend `false`
 * s'il est déjà servi (un autre passage du cron l'a pris). Un passage coupé en
 * cours de route ne renvoie donc rien à ceux déjà servis.
 */
export async function claimSend(id: string, day: string): Promise<boolean> {
  const result = await subscriptions().updateOne({ _id: new ObjectId(id), lastSentDay: { $ne: day } }, { $set: { lastSentDay: day } });
  return result.modifiedCount === 1;
}

/** La langue des envois de chaque joueur pour un jeu (celle de son abonnement). */
export async function subscriptionLangs(userIds: string[], gameId: string): Promise<Map<string, Locale>> {
  if (!userIds.length) return new Map();
  const docs = await subscriptions()
    .find({ userId: { $in: userIds }, gameId, lang: { $exists: true } }, { projection: { userId: 1, lang: 1 } })
    .toArray();
  return new Map(docs.map((doc) => [doc.userId, doc.lang as Locale]));
}

export async function markSent(ids: string[], day: string): Promise<void> {
  if (!ids.length) return;
  await subscriptions().updateMany({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { $set: { lastSentDay: day } });
}

/** Le nombre d'abonnés d'un jeu, pour l'admin. */
export async function countSubscribers(kind: ContentSubscriptionKind, gameId: string): Promise<number> {
  return subscriptions().countDocuments({ kind, gameId });
}

/** Les comptes Discord liés d'une liste de joueurs (sans exiger le réglage global des messages privés : l'abonnement le demande lui-même). */
export async function discordIdsOf(userIds: string[]): Promise<Map<string, string>> {
  const ids = userIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (!ids.length) return new Map();
  const accounts = await db
    .collection<{ userId: ObjectId; accountId: string }>("account")
    .find({ providerId: "discord", userId: { $in: ids } }, { projection: { userId: 1, accountId: 1 } })
    .toArray();
  return new Map(accounts.map((account) => [account.userId.toString(), account.accountId]));
}

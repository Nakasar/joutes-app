import "server-only";

import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import { getGamesStats, getOwnedCardGameIds } from "@/lib/db/collection";
import { getProductGamesStats } from "@/lib/db/products-collection";
import { countUserAttendanceBetween } from "@/lib/db/events";
import { TOURNAMENT_RESULTS_COLLECTION } from "@/lib/db/tournament-results";
import type { AchievementMetric } from "./metrics-catalog";

/**
 * La lecture des mesures, compte par compte.
 *
 * Chaque lecture **recompte** à partir de la base plutôt que d'incrémenter un
 * compteur : une action annulée, rejouée ou faite par un script ne fausse
 * jamais rien, et un succès ajouté plus tard se mesure sans rattrapage.
 */

/** Une valeur lue. Pour une complétion, `target` est le total à posséder et `scope` le périmètre. */
export type MetricReading = {
  value: number;
  target?: number;
  scope?: string;
  scopeLabel?: string;
};

/**
 * En dessous de ce nombre de cartes, une extension est un set de promos ou de
 * jetons : la compléter ne vaut pas un succès en or.
 */
export const MIN_SET_SIZE = 20;
/** Une gamme de jeu de rôle de moins de trois titres ne se « complète » pas vraiment. */
export const MIN_LINE_TITLES = 3;

const PAINTED_STATES = ["painted", "based"];

function oid(userId: string): ObjectId | null {
  return ObjectId.isValid(userId) ? new ObjectId(userId) : null;
}

async function count(collection: string, filter: Record<string, unknown>): Promise<number> {
  return db.collection(collection).countDocuments(filter);
}

async function setCompletions(userId: string, which: "game" | "master"): Promise<MetricReading[]> {
  const owner = { type: "user" as const, id: userId };
  const gameIds = await getOwnedCardGameIds(owner);
  if (gameIds.length === 0) return [];
  const stats = await getGamesStats(owner, gameIds);
  const readings: MetricReading[] = [];
  for (const game of stats) {
    for (const set of game.sets) {
      const total = which === "game" ? set.gameTotal : set.masterTotal;
      const owned = which === "game" ? set.gameOwned : set.masterOwned;
      if (total < MIN_SET_SIZE || owned === 0) continue;
      readings.push({
        value: owned,
        target: total,
        scope: `${game.slug ?? game.gameId}:${set.setCode}`,
        scopeLabel: `${set.setCode} · ${game.name}`,
      });
    }
  }
  return readings;
}

async function rpgLines(userId: string): Promise<MetricReading[]> {
  const user = oid(userId);
  if (!user) return [];
  const gameIds = (await db.collection("collection-products").distinct("gameId", { userId: user })) as ObjectId[];
  if (gameIds.length === 0) return [];
  const roleplaying = await db
    .collection<{ _id: ObjectId }>("games")
    .find({ _id: { $in: gameIds }, type: "RolePlaying" }, { projection: { _id: 1 } })
    .toArray();
  if (roleplaying.length === 0) return [];
  const stats = await getProductGamesStats({ type: "user", id: userId }, roleplaying.map((game) => game._id));
  const readings: MetricReading[] = [];
  for (const game of stats) {
    for (const line of game.books?.lines ?? []) {
      if (line.titlesTotal < MIN_LINE_TITLES || line.titlesOwned === 0) continue;
      const edition = game.edition ? ` · ${game.edition}` : "";
      readings.push({
        value: line.titlesOwned,
        target: line.titlesTotal,
        scope: `${game.slug ?? game.gameId}:${line.setCode}${game.edition ? `:${game.edition}` : ""}`,
        scopeLabel: `${line.setCode}${edition} · ${game.name}`,
      });
    }
  }
  return readings;
}

async function trackingPlays(userId: string, withRating: boolean): Promise<number> {
  const user = oid(userId);
  if (!user) return 0;
  const [row] = await db
    .collection("product-tracking")
    .aggregate<{ total: number }>([
      { $match: { userId: user } },
      { $unwind: "$plays" },
      ...(withRating ? [{ $match: { "plays.rating": { $gt: 0 } } }] : []),
      { $count: "total" },
    ])
    .toArray();
  return row?.total ?? 0;
}

async function resultsCount(userId: string, placement?: { $lte: number }): Promise<number> {
  return count(TOURNAMENT_RESULTS_COLLECTION, { userId, ...(placement ? { placement } : {}) });
}

async function accountYears(userId: string, now: Date): Promise<number> {
  const user = oid(userId);
  if (!user) return 0;
  const doc = await db.collection<{ createdAt?: Date | string }>("user").findOne({ _id: user }, { projection: { createdAt: 1 } });
  const created = doc?.createdAt ? new Date(doc.createdAt) : user.getTimestamp();
  if (Number.isNaN(created.getTime())) return 0;
  // Un anniversaire se fête le jour même : on compte les années civiles écoulées.
  let years = now.getUTCFullYear() - created.getUTCFullYear();
  const beforeAnniversary =
    now.getUTCMonth() < created.getUTCMonth() ||
    (now.getUTCMonth() === created.getUTCMonth() && now.getUTCDate() < created.getUTCDate());
  if (beforeAnniversary) years -= 1;
  return Math.max(0, years);
}

/**
 * Lit une mesure. `window` borne les mesures de saison (`events.season`) ;
 * les autres l'ignorent.
 */
export async function readMetric(
  metric: AchievementMetric,
  userId: string,
  options: { now: Date; window?: { from: Date; to: Date } },
): Promise<MetricReading[]> {
  const user = oid(userId);
  const one = (value: number): MetricReading[] => [{ value }];

  switch (metric) {
    case "collection.cards":
      return one(user ? await count("collection-cards", { userId: user }) : 0);
    case "collection.foils":
      return one(user ? await count("collection-cards", { userId: user, foil: true }) : 0);
    case "collection.playset":
      return setCompletions(userId, "game");
    case "collection.collectorset":
      return setCompletions(userId, "master");
    case "collection.boosters":
      return one(user ? await count("boosters", { userId: user }) : 0);
    case "products.owned":
      return one(user ? await count("collection-products", { userId: user }) : 0);
    case "products.painted":
      return one(user ? await count("collection-products", { userId: user, paintState: { $in: PAINTED_STATES } }) : 0);
    case "rpg.line":
      return rpgLines(userId);
    case "rpg.scenarios":
      return one(await trackingPlays(userId, false));
    case "rpg.reviews":
      return one(await trackingPlays(userId, true));
    case "decks.created":
      // Les decks de la méta importés par l'équipe ne sont pas les siens.
      return one(await count("decks", { playerId: userId, "meta.imported": { $ne: true } }));
    case "play.matches":
      return one(await count("matches", { playerIds: userId }));
    case "play.wins":
      return one(await count("matches", { winnerIds: userId }));
    case "events.attended":
      return one(await countUserAttendanceBetween(userId, new Date(0), options.now, options.now));
    case "events.season":
      if (!options.window) return [];
      return one(await countUserAttendanceBetween(userId, options.window.from, options.window.to, options.now));
    case "results.tournaments":
      return one(await resultsCount(userId));
    case "results.podiums":
      return one(await resultsCount(userId, { $lte: 3 }));
    case "results.victories":
      return one(await resultsCount(userId, { $lte: 1 }));
    case "community.friends": {
      if (!user) return one(0);
      const doc = await db.collection<{ friends?: string[] }>("user").findOne({ _id: user }, { projection: { friends: 1 } });
      return one(doc?.friends?.length ?? 0);
    }
    case "community.groups":
      return one(await count("playGroups", { "members.userId": userId }));
    case "account.years":
      return one(await accountYears(userId, options.now));
    case "contributions.published":
      return one(await count("contributionProposals", { authorId: userId, status: "published" }));
    case "contributions.products":
      return one(await count("contributionProposals", { authorId: userId, status: "published", kind: "product.create" }));
    case "contributions.errata":
      return one(await count("contributionProposals", { authorId: userId, status: "published", kind: "errata" }));
    case "contributions.translations":
      return one(await count("contributionProposals", { authorId: userId, status: "published", kind: "card.translation" }));
    case "contributions.reviews":
      return one(await count("contributionReviews", { reviewerId: userId, rewarded: true }));
    case "quiz.streak": {
      // La meilleure série, tous jeux confondus : une série se compte par jeu.
      const [best] = await db
        .collection("dailyQuizStreaks")
        .find({ userId }, { projection: { best: 1 } })
        .sort({ best: -1 })
        .limit(1)
        .toArray();
      return one(Number(best?.best ?? 0));
    }
    case "quiz.answered":
      return one(await count("dailyQuestionAnswers", { userId }));
    case "quiz.found":
      return one(await count("dailyQuestionAnswers", { userId, found: true }));
  }
}

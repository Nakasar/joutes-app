import "server-only";

import { ObjectId, type Filter } from "mongodb";

import db from "@/lib/mongodb";
import { getGameById } from "@/lib/db/games";
import { getProductSummariesByIds } from "@/lib/db/products";
import { getResourcesByIds, LibraryError, viewerFor, type HydratedResource } from "@/lib/db/library-resources";
import { formatUserTag, userProfilePath } from "@/lib/users/handle";
import {
  MAX_COLLECTIONS_PER_USER,
  MAX_COLLECTION_ITEMS,
  canReadCollection,
  canReadResource,
  isListed,
  type CollectionItem,
  type CollectionVisibility,
  type LibraryCollection,
  type ResourceViewer,
} from "@/lib/library/model";
import type { z } from "zod";
import type { collectionInputSchema, collectionPatchSchema } from "@/lib/schemas/library.schema";

/**
 * Les collections thématiques de la librairie : une liste ordonnée et
 * commentée de ressources (de tous les auteurs) et de produits du catalogue,
 * que d'autres peuvent suivre. « Kit du meneur débutant à Cthulhu ».
 */

const COLLECTIONS = "library-collections";
const FOLLOWS = "library-collection-follows";

type CollectionDoc = {
  _id: ObjectId;
  ownerId: ObjectId;
  title: string;
  description?: string;
  gameId?: ObjectId;
  visibility: CollectionVisibility;
  items: CollectionItem[];
  followers: number;
  createdAt: Date;
  updatedAt: Date;
};

type FollowDoc = { _id: ObjectId; userId: ObjectId; collectionId: ObjectId; createdAt: Date };

const collections = () => db.collection<CollectionDoc>(COLLECTIONS);
const follows = () => db.collection<FollowDoc>(FOLLOWS);

function oid(id: string): ObjectId | null {
  return ObjectId.isValid(id) && id.length === 24 ? new ObjectId(id) : null;
}

type CollectionInput = z.infer<typeof collectionInputSchema>;
type CollectionPatch = z.infer<typeof collectionPatchSchema>;

export type CollectionEntry =
  | { type: "resource"; note?: string; resource: HydratedResource }
  | {
      type: "product";
      note?: string;
      product: { id: string; name: string; image?: string; gameId: string; gameSlug?: string; gameName?: string };
    };

export type HydratedCollection = LibraryCollection & {
  entries?: CollectionEntry[];
  /** Ressources masquées au lecteur (privées, retirées) : comptées, pas montrées. */
  hiddenCount?: number;
};

function toCollection(doc: CollectionDoc): LibraryCollection {
  return {
    id: doc._id.toString(),
    ownerId: doc.ownerId.toString(),
    title: doc.title,
    ...(doc.description ? { description: doc.description } : {}),
    ...(doc.gameId ? { gameId: doc.gameId.toString() } : {}),
    visibility: doc.visibility,
    items: doc.items ?? [],
    followers: doc.followers ?? 0,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function owners(docs: CollectionDoc[]) {
  const ids = [...new Set(docs.map((doc) => doc.ownerId.toString()))].map((id) => new ObjectId(id));
  if (ids.length === 0) return new Map<string, { id: string; name: string; path: string }>();
  const users = await db
    .collection<{ name?: string; displayName?: string; discriminator?: string }>("user")
    .find({ _id: { $in: ids } }, { projection: { name: 1, displayName: 1, discriminator: 1 } })
    .toArray();
  return new Map(
    users.map((user) => {
      const id = user._id.toString();
      return [
        id,
        {
          id,
          name: formatUserTag(user.displayName, user.discriminator) ?? user.name ?? "Joueur",
          path: userProfilePath({ id, displayName: user.displayName, discriminator: user.discriminator }),
        },
      ];
    }),
  );
}

async function summarize(docs: CollectionDoc[]): Promise<HydratedCollection[]> {
  const byOwner = await owners(docs);
  return docs.map((doc) => {
    const collection = toCollection(doc);
    const owner = byOwner.get(collection.ownerId);
    return { ...collection, ...(owner ? { owner } : {}) };
  });
}

/** La collection et ses entrées, telles que le lecteur a le droit de les voir. */
export async function getCollectionForViewer(id: string, viewer: ResourceViewer): Promise<HydratedCollection | null> {
  const _id = oid(id);
  if (!_id) return null;
  const doc = await collections().findOne({ _id });
  if (!doc || !canReadCollection(toCollection(doc), viewer)) return null;
  const [summary] = await summarize([doc]);

  const resourceIds = doc.items.filter((item) => item.type === "resource").map((item) => item.id);
  const resourcesById = new Map((await getResourcesByIds(resourceIds)).map((resource) => [resource.id, resource]));

  const productsByGame = new Map<string, string[]>();
  for (const item of doc.items) {
    if (item.type === "product") productsByGame.set(item.gameId, [...(productsByGame.get(item.gameId) ?? []), item.id]);
  }
  const productsByKey = new Map<string, Extract<CollectionEntry, { type: "product" }>["product"]>();
  for (const [gameId, ids] of productsByGame) {
    const game = await getGameById(gameId);
    if (!game) continue;
    for (const product of await getProductSummariesByIds(new ObjectId(game.id), ids)) {
      productsByKey.set(`${gameId}:${product.id}`, {
        id: product.id,
        name: product.name,
        ...(product.image ? { image: product.image } : {}),
        gameId,
        ...(game.slug ? { gameSlug: game.slug } : {}),
        gameName: game.name,
      });
    }
  }

  const entries: CollectionEntry[] = [];
  let hiddenCount = 0;
  for (const item of doc.items) {
    if (item.type === "resource") {
      const resource = resourcesById.get(item.id);
      if (resource && canReadResource(resource, viewer)) {
        entries.push({ type: "resource", ...(item.note ? { note: item.note } : {}), resource });
      } else hiddenCount += 1;
    } else {
      const product = productsByKey.get(`${item.gameId}:${item.id}`);
      if (product) entries.push({ type: "product", ...(item.note ? { note: item.note } : {}), product });
      else hiddenCount += 1;
    }
  }
  return { ...summary!, entries, hiddenCount };
}

export async function listMyCollections(userId: string): Promise<HydratedCollection[]> {
  const _id = oid(userId);
  if (!_id) return [];
  return summarize(await collections().find({ ownerId: _id }).sort({ updatedAt: -1 }).limit(MAX_COLLECTIONS_PER_USER).toArray());
}

export async function listPublicCollections(
  options: { gameId?: string; ownerId?: string; q?: string; limit?: number; page?: number } = {},
): Promise<{ collections: HydratedCollection[]; total: number }> {
  const filter: Filter<CollectionDoc> = { visibility: "public", "items.0": { $exists: true } };
  if (options.gameId) {
    const gameId = oid(options.gameId);
    if (!gameId) return { collections: [], total: 0 };
    filter.gameId = gameId;
  }
  if (options.ownerId) {
    const ownerId = oid(options.ownerId);
    if (!ownerId) return { collections: [], total: 0 };
    filter.ownerId = ownerId;
  }
  if (options.q) {
    const pattern = new RegExp(options.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ title: pattern }, { description: pattern }];
  }
  const limit = Math.min(options.limit ?? 24, 60);
  const page = Math.max(options.page ?? 1, 1);
  const [docs, total] = await Promise.all([
    collections()
      .find(filter)
      .sort({ followers: -1, updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    collections().countDocuments(filter),
  ]);
  return { collections: await summarize(docs), total };
}

export async function listFollowedCollections(userId: string): Promise<HydratedCollection[]> {
  const _id = oid(userId);
  if (!_id) return [];
  const rows = await follows().find({ userId: _id }).sort({ createdAt: -1 }).limit(100).toArray();
  const docs = await collections()
    .find({ _id: { $in: rows.map((row) => row.collectionId) }, visibility: { $ne: "private" } })
    .toArray();
  return summarize(docs);
}

async function ownedDoc(id: string, userId: string, moderator = false): Promise<CollectionDoc> {
  const _id = oid(id);
  const doc = _id ? await collections().findOne({ _id }) : null;
  if (!doc) throw new LibraryError("Collection introuvable", 404);
  if (!moderator && doc.ownerId.toString() !== userId) throw new LibraryError("Seul son auteur peut la modifier", 403);
  return doc;
}

/**
 * Les entrées acceptées : une ressource que le propriétaire peut lire et qui
 * se montre à d'autres (une collection publique ne doit pas révéler une
 * ressource privée), un produit qui existe. Les doublons tombent.
 */
async function checkItems(items: CollectionItem[], userId: string): Promise<CollectionItem[]> {
  if (items.length > MAX_COLLECTION_ITEMS) throw new LibraryError(`${MAX_COLLECTION_ITEMS} entrées au plus`);
  const seen = new Set<string>();
  const unique = items.filter((item) => {
    const key = item.type === "resource" ? `r:${item.id}` : `p:${item.gameId}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const viewer = await viewerFor(userId);
  const resources = new Map(
    (await getResourcesByIds(unique.filter((item) => item.type === "resource").map((item) => item.id))).map((resource) => [
      resource.id,
      resource,
    ]),
  );
  for (const item of unique) {
    if (item.type === "resource") {
      const resource = resources.get(item.id);
      if (!resource || !canReadResource(resource, viewer)) throw new LibraryError("Une ressource de la liste est introuvable", 404);
      if (!isListed(resource) && resource.visibility !== "unlisted" && resource.authorId !== userId) {
        throw new LibraryError(`« ${resource.title} » n'est pas publique`);
      }
    }
  }
  const byGame = new Map<string, string[]>();
  for (const item of unique) if (item.type === "product") byGame.set(item.gameId, [...(byGame.get(item.gameId) ?? []), item.id]);
  for (const [gameId, ids] of byGame) {
    const game = await getGameById(gameId);
    if (!game) throw new LibraryError("Jeu introuvable", 404);
    const found = await getProductSummariesByIds(new ObjectId(game.id), ids);
    if (found.length !== new Set(ids).size) throw new LibraryError("Un produit de la liste est introuvable", 404);
  }
  return unique;
}

export async function createCollection(userId: string, input: CollectionInput): Promise<HydratedCollection> {
  const ownerId = oid(userId);
  if (!ownerId) throw new LibraryError("Compte introuvable", 404);
  if ((await collections().countDocuments({ ownerId })) >= MAX_COLLECTIONS_PER_USER) {
    throw new LibraryError(`${MAX_COLLECTIONS_PER_USER} collections au plus`, 409);
  }
  let gameId: ObjectId | undefined;
  if (input.gameId) {
    const game = await getGameById(input.gameId);
    if (!game) throw new LibraryError("Jeu introuvable", 404);
    gameId = new ObjectId(game.id);
  }
  const now = new Date();
  const doc: CollectionDoc = {
    _id: new ObjectId(),
    ownerId,
    title: input.title,
    ...(input.description ? { description: input.description } : {}),
    ...(gameId ? { gameId } : {}),
    visibility: input.visibility,
    items: await checkItems(input.items ?? [], userId),
    followers: 0,
    createdAt: now,
    updatedAt: now,
  };
  await collections().insertOne(doc);
  return (await summarize([doc]))[0]!;
}

export async function updateCollection(id: string, userId: string, patch: CollectionPatch): Promise<HydratedCollection> {
  const doc = await ownedDoc(id, userId);
  const set: Partial<CollectionDoc> = { updatedAt: new Date() };
  const unset: Record<string, ""> = {};
  if (patch.title) set.title = patch.title;
  if (patch.visibility) set.visibility = patch.visibility;
  if (patch.description === null || patch.description === "") unset.description = "";
  else if (patch.description !== undefined) set.description = patch.description;
  if (patch.gameId === null || patch.gameId === "") unset.gameId = "";
  else if (patch.gameId !== undefined) {
    const game = await getGameById(patch.gameId);
    if (!game) throw new LibraryError("Jeu introuvable", 404);
    set.gameId = new ObjectId(game.id);
  }
  if (patch.items) set.items = await checkItems(patch.items, userId);
  const updated = await collections().findOneAndUpdate(
    { _id: doc._id },
    { $set: set, ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}) },
    { returnDocument: "after" },
  );
  return (await summarize([updated!]))[0]!;
}

/** Ajoute une entrée en fin de liste (ou remplace sa note si elle y est déjà). */
export async function addCollectionItem(id: string, userId: string, item: CollectionItem): Promise<HydratedCollection> {
  const doc = await ownedDoc(id, userId);
  const same = (entry: CollectionItem) =>
    entry.type === item.type && entry.id === item.id && (entry.type !== "product" || item.type !== "product" || entry.gameId === item.gameId);
  const items = doc.items.some(same) ? doc.items.map((entry) => (same(entry) ? item : entry)) : [...doc.items, item];
  return updateCollection(id, userId, { items });
}

export async function removeCollectionItem(id: string, userId: string, itemType: "resource" | "product", itemId: string) {
  const doc = await ownedDoc(id, userId);
  return updateCollection(id, userId, { items: doc.items.filter((entry) => !(entry.type === itemType && entry.id === itemId)) });
}

export async function deleteCollection(id: string, userId: string, options: { moderator?: boolean } = {}): Promise<void> {
  const doc = await ownedDoc(id, userId, options.moderator);
  await collections().deleteOne({ _id: doc._id });
  await follows().deleteMany({ collectionId: doc._id });
}

export async function isFollowingCollection(id: string, userId: string): Promise<boolean> {
  const c = oid(id);
  const u = oid(userId);
  if (!c || !u) return false;
  return Boolean(await follows().findOne({ collectionId: c, userId: u }, { projection: { _id: 1 } }));
}

export async function setCollectionFollow(id: string, userId: string, on: boolean): Promise<{ following: boolean; followers: number }> {
  const viewer = await viewerFor(userId);
  const collection = await getCollectionForViewer(id, viewer);
  if (!collection) throw new LibraryError("Collection introuvable", 404);
  if (collection.ownerId === userId) throw new LibraryError("On ne suit pas sa propre collection");
  const c = new ObjectId(collection.id);
  const u = new ObjectId(userId);
  if (on) {
    const result = await follows().updateOne(
      { collectionId: c, userId: u },
      { $setOnInsert: { _id: new ObjectId(), collectionId: c, userId: u, createdAt: new Date() } },
      { upsert: true },
    );
    if (result.upsertedCount > 0) await collections().updateOne({ _id: c }, { $inc: { followers: 1 } });
  } else {
    const result = await follows().deleteOne({ collectionId: c, userId: u });
    if (result.deletedCount > 0) await collections().updateOne({ _id: c }, { $inc: { followers: -1 } });
  }
  const doc = await collections().findOne({ _id: c }, { projection: { followers: 1 } });
  return { following: on, followers: Math.max(0, doc?.followers ?? 0) };
}

export async function findCollectionDoc(id: string) {
  const _id = oid(id);
  return _id ? collections().findOne({ _id }) : null;
}

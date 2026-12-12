import "server-only";

import { randomUUID } from "node:crypto";
import { ObjectId, type Document, type Filter } from "mongodb";
import { del, head, list } from "@vercel/blob";

import db from "@/lib/mongodb";
import { getGameById } from "@/lib/db/games";
import { getProductsByIds } from "@/lib/db/products";
import { getPlayGroupById, getPlayGroupByIdAndUser, getPlayGroupsForUser } from "@/lib/db/play-groups";
import { notifyUser } from "@/lib/services/notifications";
import { trackingKey } from "@/lib/products/tracking";
import { formatUserTag, userProfilePath } from "@/lib/users/handle";
import { DISPLAY_AVATAR_EXPRESSION } from "@/lib/users/document";
import {
  MAX_FILES_PER_RESOURCE,
  MAX_RESOURCES_PER_USER,
  MAX_VERSIONS_KEPT,
  allowedUploadBytes,
  blobFolderFor,
  canReadResource,
  fileKindOf,
  hasUnreviewedRiskyFile,
  newShareKey,
  nextResourceStatus,
  nextVersionNumber,
  safeFileName,
  withShareKey,
  sniffFileKind,
  type AuthorRef,
  type LibraryResource,
  type LibraryReviewTag,
  type ResourceFile,
  type ResourceStatus,
  type ResourceViewer,
  type ResourceVisibility,
} from "@/lib/library/model";
import type {
  ResourceInput,
  ResourcePatch,
  ResourceSearch,
  ReviewInput,
} from "@/lib/schemas/library.schema";

/**
 * La librairie de ressources partagées (2026-12-12).
 *
 * - `library-resources` : une ressource par document, ses fichiers et ses
 *   versions dedans (une ressource en porte quelques-uns, jamais des milliers).
 *   Les compteurs (`stats`) y sont tenus à jour pour trier sans jointure.
 * - `library-favorites` : un document par (membre, ressource).
 * - `library-reviews` : un avis par (membre, ressource) ; les compteurs de la
 *   ressource se recalculent à chaque avis, plutôt que d'être incrémentés,
 *   pour qu'une écriture concurrente ne les fasse jamais dériver.
 *
 * Les fichiers vivent dans le magasin de blobs sous `library/<auteur>/` : le
 * dossier sert à compter l'espace et à refuser qu'une ressource rattache le
 * fichier d'un autre compte.
 */

const RESOURCES = "library-resources";
const FAVORITES = "library-favorites";
const REVIEWS = "library-reviews";
const DOWNLOADS = "library-downloads";
const USERS = "user";

type FileDoc = Omit<ResourceFile, "uploadedAt" | "url" | "pathname"> & { url: string; pathname: string; uploadedAt: Date };

type ResourceDoc = {
  _id: ObjectId;
  authorId: ObjectId;
  kind: LibraryResource["kind"];
  title: string;
  summary?: string;
  body?: string;
  gameId?: ObjectId;
  productIds: string[];
  works: string[];
  language: LibraryResource["language"];
  visibility: ResourceVisibility;
  playGroupId?: string;
  status: ResourceStatus;
  statusReason?: string;
  license: LibraryResource["license"];
  rightsAttestedAt?: Date;
  play?: LibraryResource["play"];
  tags: string[];
  coverUrl?: string;
  files: FileDoc[];
  links: LibraryResource["links"];
  version: string;
  versions: { number: string; notes?: string; at: Date }[];
  stats: LibraryResource["stats"];
  createdAt: Date;
  updatedAt: Date;
  publishedAt?: Date;
  /** L'article du profil dont ce Guide vient (scripts/db/migrate-articles-to-library.ts). */
  legacyContentId?: ObjectId;
  /** Clé du lien de partage (`?k=`) : sans elle, une ressource « par lien » ne se lit pas. */
  shareKey?: string;
  /** Vrai si `body` n'est pas vide : les listes ne lisent pas le texte, seulement ce drapeau. */
  hasBody?: boolean;
  /** Dernière relecture des fichiers par un modérateur : un PDF ou un ZIP plus récent n'est pas relu. */
  filesReviewedAt?: Date;
};

type FavoriteDoc = { _id: ObjectId; userId: ObjectId; resourceId: ObjectId; createdAt: Date };

type ReviewDoc = {
  _id: ObjectId;
  userId: ObjectId;
  resourceId: ObjectId;
  rating: number;
  tags: LibraryReviewTag[];
  text?: string;
  role?: "gm" | "player" | "reader";
  createdAt: Date;
  updatedAt: Date;
};

export type LibraryReview = {
  id: string;
  rating: number;
  tags: LibraryReviewTag[];
  text?: string;
  role?: "gm" | "player" | "reader";
  createdAt: string;
  updatedAt: string;
  author: AuthorRef;
};


export class LibraryError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 = 400,
  ) {
    super(message);
  }
}

const resources = () => db.collection<ResourceDoc>(RESOURCES);
const favorites = () => db.collection<FavoriteDoc>(FAVORITES);
const reviews = () => db.collection<ReviewDoc>(REVIEWS);
const downloads = () => db.collection<{ _id: ObjectId; resourceId: ObjectId; userId: ObjectId; at: Date }>(DOWNLOADS);

/** Ce qu'une liste lit d'une ressource : ni le texte, ni l'historique des versions. */
const LIST_PROJECTION = { body: 0, versions: 0 } as const;

const EMPTY_STATS: LibraryResource["stats"] = {
  favorites: 0,
  downloads: 0,
  views: 0,
  reviewCount: 0,
  ratingSum: 0,
  tagCounts: {},
};

function oid(id: string): ObjectId | null {
  return ObjectId.isValid(id) && id.length === 24 ? new ObjectId(id) : null;
}

function requireOid(id: string, what = "Ressource introuvable"): ObjectId {
  const value = oid(id);
  if (!value) throw new LibraryError(what, 404);
  return value;
}

// ---------------------------------------------------------------- lecture

async function authorsByIds(ids: ObjectId[]): Promise<Map<string, AuthorRef>> {
  if (ids.length === 0) return new Map();
  const docs = await db
    .collection(USERS)
    .aggregate<{ _id: ObjectId; name?: string; displayName?: string; discriminator?: string; avatar?: string }>([
      { $match: { _id: { $in: [...new Map(ids.map((id) => [id.toString(), id])).values()] } } },
      { $project: { name: 1, displayName: 1, discriminator: 1, avatar: DISPLAY_AVATAR_EXPRESSION } },
    ])
    .toArray();
  return new Map(
    docs.map((doc) => {
      const id = doc._id.toString();
      const tag = formatUserTag(doc.displayName, doc.discriminator) ?? undefined;
      return [
        id,
        {
          id,
          name: tag ?? doc.name ?? "Joueur",
          ...(tag ? { tag } : {}),
          ...(doc.avatar ? { avatar: doc.avatar } : {}),
          path: userProfilePath({ id, displayName: doc.displayName, discriminator: doc.discriminator }),
        },
      ];
    }),
  );
}

/**
 * Une ressource telle qu'elle sort de la base.
 *
 * Par défaut, ce qu'un lecteur quelconque peut recevoir : ni la clé de
 * partage, ni l'adresse directe des fichiers (le téléchargement passe par la
 * route qui contrôle l'accès). `owner` : l'auteur ou un modérateur.
 */
function toResource(doc: ResourceDoc, options: { owner?: boolean } = {}): LibraryResource {
  const owner = Boolean(options.owner);
  return {
    id: doc._id.toString(),
    authorId: doc.authorId.toString(),
    kind: doc.kind,
    title: doc.title,
    ...(doc.summary ? { summary: doc.summary } : {}),
    ...(doc.body ? { body: doc.body } : {}),
    ...(doc.gameId ? { gameId: doc.gameId.toString() } : {}),
    productIds: doc.productIds ?? [],
    works: doc.works ?? [],
    language: doc.language,
    visibility: doc.visibility,
    ...(doc.playGroupId ? { playGroupId: doc.playGroupId } : {}),
    status: doc.status,
    ...(doc.statusReason ? { statusReason: doc.statusReason } : {}),
    license: doc.license,
    ...(doc.play ? { play: doc.play } : {}),
    tags: doc.tags ?? [],
    ...(doc.coverUrl ? { coverUrl: doc.coverUrl } : {}),
    files: (doc.files ?? []).map(({ url, pathname, ...file }) => ({
      ...file,
      ...(owner ? { url, pathname } : {}),
      uploadedAt: file.uploadedAt.toISOString(),
    })),
    links: doc.links ?? [],
    version: doc.version,
    versions: (doc.versions ?? []).map((version) => ({ ...version, at: version.at.toISOString() })),
    stats: { ...EMPTY_STATS, ...doc.stats },
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    ...(doc.publishedAt ? { publishedAt: doc.publishedAt.toISOString() } : {}),
    hasBody: doc.hasBody ?? Boolean(doc.body),
    ...(owner && doc.shareKey ? { shareKey: doc.shareKey } : {}),
  };
}

/** Le lecteur peut-il lire ce document ? La clé de partage reste dans le serveur. */
function readable(doc: ResourceDoc, viewer: ResourceViewer, options: { unlocked?: boolean } = {}): boolean {
  return canReadResource({ ...toResource(doc), shareKey: doc.shareKey }, viewer, options);
}

function isOwner(doc: ResourceDoc, viewer: ResourceViewer): boolean {
  return Boolean(viewer.moderator || (viewer.userId && viewer.userId === doc.authorId.toString()));
}

/** Auteurs, jeux et groupes, en une lecture par sorte plutôt qu'une par ressource. */
async function hydrate(docs: ResourceDoc[], options: { owner?: boolean } = {}): Promise<LibraryResource[]> {
  const authors = await authorsByIds(docs.map((doc) => doc.authorId));
  const gameIds = [...new Set(docs.map((doc) => doc.gameId?.toString()).filter((id): id is string => Boolean(id)))];
  const games = new Map(
    (await Promise.all(gameIds.map((id) => getGameById(id)))).flatMap((game) =>
      game ? [[game.id, { id: game.id, name: game.name, ...(game.slug ? { slug: game.slug } : {}) }] as const] : [],
    ),
  );
  const groupIds = [...new Set(docs.map((doc) => doc.playGroupId).filter((id): id is string => Boolean(id)))];
  const groups = new Map(
    (await Promise.all(groupIds.map((id) => getPlayGroupById(id)))).flatMap((group) =>
      group ? [[group.id, { id: group.id, name: group.name }] as const] : [],
    ),
  );
  return docs.map((doc) => {
    const resource = toResource(doc, options);
    const author = authors.get(resource.authorId);
    return {
      ...resource,
      ...(author ? { author } : {}),
      ...(resource.gameId && games.get(resource.gameId) ? { game: games.get(resource.gameId) } : {}),
      ...(resource.playGroupId && groups.get(resource.playGroupId) ? { playGroup: groups.get(resource.playGroupId) } : {}),
    };
  });
}

export type HydratedResource = LibraryResource;
export type { AuthorRef };

export async function viewerFor(userId: string | undefined, moderator = false): Promise<ResourceViewer> {
  if (!userId) return { moderator };
  const groups = await getPlayGroupsForUser(userId);
  return { userId, playGroupIds: groups.map((group) => group.id), moderator };
}

/** Une ressource, si la personne a le droit de la lire. */
export async function getResourceForViewer(id: string, viewer: ResourceViewer): Promise<HydratedResource | null> {
  const _id = oid(id);
  if (!_id) return null;
  const doc = await resources().findOne({ _id });
  if (!doc || !readable(doc, viewer)) return null;
  const owner = isOwner(doc, viewer);
  if (owner && !doc.shareKey) {
    // Ressource d'avant la clé de partage (articles migrés) : l'auteur en reçoit une.
    doc.shareKey = newShareKey();
    await resources().updateOne({ _id, shareKey: { $exists: false } }, { $set: { shareKey: doc.shareKey } });
  }
  return (await hydrate([doc], { owner }))[0]!;
}

async function getOwnedDoc(id: string, userId: string, moderator = false): Promise<ResourceDoc> {
  const doc = await resources().findOne({ _id: requireOid(id) });
  if (!doc) throw new LibraryError("Ressource introuvable", 404);
  if (!moderator && doc.authorId.toString() !== userId) throw new LibraryError("Seul l'auteur peut la modifier", 403);
  return doc;
}

// ---------------------------------------------------------------- recherche

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type ResourcePage = {
  resources: HydratedResource[];
  total: number;
  page: number;
  totalPages: number;
};

/** La librairie publique : ressources publiques et publiées seulement. */
export async function searchResources(search: ResourceSearch, viewerId?: string): Promise<ResourcePage> {
  const filter: Filter<ResourceDoc> = { visibility: "public", status: "published" };
  const and: Filter<ResourceDoc>[] = [];

  if (search.gameId) {
    const gameId = oid(search.gameId);
    if (!gameId) return { resources: [], total: 0, page: 1, totalPages: 0 };
    filter.gameId = gameId;
  }
  if (search.kind) filter.kind = search.kind;
  if (search.language) filter.language = search.language;
  if (search.authorId) {
    const authorId = oid(search.authorId);
    if (!authorId) return { resources: [], total: 0, page: 1, totalPages: 0 };
    filter.authorId = authorId;
  }
  if (search.productId) {
    // Avec le jeu, le titre du produit est retrouvé : VF et VO partagent leurs ressources.
    let work = search.productId;
    if (filter.gameId) {
      const [product] = await getProductsByIds(filter.gameId as ObjectId, [search.productId]);
      if (product) work = trackingKey(product.id, product.attributes);
    }
    and.push({ $or: [{ productIds: search.productId }, { works: work }] });
  }
  if (search.q) {
    const pattern = new RegExp(escapeRegex(search.q), "i");
    and.push({ $or: [{ title: pattern }, { summary: pattern }, { tags: pattern }] });
  }
  if (search.players === "1-2") and.push({ "play.playersMin": { $lte: 2 } });
  if (search.players === "3-5") and.push({ "play.playersMin": { $lte: 5 }, "play.playersMax": { $gte: 3 } });
  if (search.players === "6+") and.push({ "play.playersMax": { $gte: 6 } });
  if (search.length === "oneShot") and.push({ "play.sessionsMin": { $lte: 1 } });
  if (search.length === "short") and.push({ "play.sessionsMax": { $gte: 2 }, "play.sessionsMin": { $lte: 3 } });
  if (search.length === "campaign") and.push({ "play.sessionsMax": { $gte: 4 } });
  if (search.format === "online") and.push({ body: { $exists: true, $ne: "" } });
  if (search.format === "files") and.push({ "files.0": { $exists: true } });

  if (search.sort === "favorites") {
    const userId = viewerId ? oid(viewerId) : null;
    if (!userId) return { resources: [], total: 0, page: 1, totalPages: 0 };
    // Les 1 000 derniers favoris : au-delà, la liste ne se parcourt plus de toute façon.
    const ids = await favorites()
      .find({ userId }, { projection: { resourceId: 1 } })
      .sort({ createdAt: -1 })
      .limit(1000)
      .toArray();
    and.push({ _id: { $in: ids.map((favorite) => favorite.resourceId) } });
  }
  if (and.length > 0) filter.$and = and;

  const sort: Record<string, 1 | -1> =
    search.sort === "recent"
      ? { publishedAt: -1, _id: -1 }
      : search.sort === "rating"
        ? { "stats.score": -1, "stats.reviewCount": -1, _id: -1 }
        : { "stats.favorites": -1, publishedAt: -1, _id: -1 };

  const skip = (search.page - 1) * search.limit;
  const [docs, total] = await Promise.all([
    resources().find(filter, { projection: LIST_PROJECTION }).sort(sort).skip(skip).limit(search.limit).toArray(),
    resources().countDocuments(filter),
  ]);

  return {
    resources: await hydrate(docs),
    total,
    page: search.page,
    totalPages: Math.ceil(total / search.limit),
  };
}

/**
 * Les ressources d'un produit du catalogue : celles qui le nomment, et celles
 * qui nomment un autre produit du même titre (VF et VO partagent leurs aides).
 */
export async function listResourcesForProduct(
  gameId: string,
  productId: string,
  limit = 8,
): Promise<{ resources: HydratedResource[]; total: number }> {
  const gameOid = oid(gameId);
  if (!gameOid) return { resources: [], total: 0 };
  const [product] = await getProductsByIds(gameOid, [productId]);
  const work = product ? trackingKey(product.id, product.attributes) : productId;
  const filter: Filter<ResourceDoc> = {
    visibility: "public",
    status: "published",
    $or: [{ productIds: productId }, { works: work }],
  };
  const [docs, total] = await Promise.all([
    resources().find(filter, { projection: LIST_PROJECTION }).sort({ "stats.favorites": -1, publishedAt: -1, _id: -1 }).limit(limit).toArray(),
    resources().countDocuments(filter),
  ]);
  return { resources: await hydrate(docs), total };
}

/** Toutes les ressources d'un auteur, brouillons compris : son espace personnel. */
export async function listMyResources(authorId: string): Promise<HydratedResource[]> {
  const _id = oid(authorId);
  if (!_id) return [];
  const docs = await resources()
    .find({ authorId: _id }, { projection: LIST_PROJECTION })
    .sort({ updatedAt: -1 })
    .limit(MAX_RESOURCES_PER_USER)
    .toArray();
  return hydrate(docs, { owner: true });
}

/** Les ressources réservées aux groupes de la personne. */
export async function listGroupResources(userId: string, limit = 50): Promise<HydratedResource[]> {
  const groups = await getPlayGroupsForUser(userId);
  if (groups.length === 0) return [];
  const docs = await resources()
    .find({ visibility: "group", status: "published", playGroupId: { $in: groups.map((group) => group.id) } }, { projection: LIST_PROJECTION })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .toArray();
  return hydrate(docs);
}

export async function listFavoriteResources(userId: string, limit = 100): Promise<HydratedResource[]> {
  const _id = oid(userId);
  if (!_id) return [];
  const favs = await favorites().find({ userId: _id }).sort({ createdAt: -1 }).limit(limit).toArray();
  if (favs.length === 0) return [];
  const docs = await resources()
    .find({ _id: { $in: favs.map((fav) => fav.resourceId) } }, { projection: LIST_PROJECTION })
    .toArray();
  const viewer = await viewerFor(userId);
  const byId = new Map(docs.map((doc) => [doc._id.toString(), doc]));
  // Une ressource « par lien » mise en favori reste lisible : la personne a eu le lien.
  const ordered = favs
    .map((fav) => byId.get(fav.resourceId.toString()))
    .filter((doc): doc is ResourceDoc => Boolean(doc) && readable(doc!, viewer, { unlocked: true }));
  return hydrate(ordered);
}

/**
 * Lecture groupée pour les collections, filtrée pour le lecteur.
 *
 * `unlockedFor` : le propriétaire d'une collection ; ses propres ressources
 * « par lien » se montrent dans sa collection, puisqu'il les y a mises.
 */
export async function getReadableResourcesByIds(
  ids: string[],
  viewer: ResourceViewer,
  options: { unlockedFor?: string } = {},
): Promise<HydratedResource[]> {
  const oids = ids.map(oid).filter((id): id is ObjectId => Boolean(id));
  if (oids.length === 0) return [];
  const docs = await resources().find({ _id: { $in: oids } }, { projection: LIST_PROJECTION }).toArray();
  return hydrate(
    docs.filter((doc) => readable(doc, viewer, { unlocked: options.unlockedFor === doc.authorId.toString() })),
  );
}

/** Pour vérifier les entrées d'une collection : le minimum, sans contrôle d'accès (l'appelant filtre). */
export async function getResourceRefs(
  ids: string[],
): Promise<{ id: string; authorId: string; title: string; visibility: ResourceVisibility; status: ResourceStatus; playGroupId?: string }[]> {
  const oids = ids.map(oid).filter((id): id is ObjectId => Boolean(id));
  if (oids.length === 0) return [];
  const docs = await resources()
    .find({ _id: { $in: oids } }, { projection: { authorId: 1, title: 1, visibility: 1, status: 1, playGroupId: 1 } })
    .toArray();
  return docs.map((doc) => ({
    id: doc._id.toString(),
    authorId: doc.authorId.toString(),
    title: doc.title,
    visibility: doc.visibility,
    status: doc.status,
    ...(doc.playGroupId ? { playGroupId: doc.playGroupId } : {}),
  }));
}

/** L'espace occupé par les fichiers d'un compte. */
export async function usedBytes(userId: string): Promise<number> {
  const _id = oid(userId);
  if (!_id) return 0;
  const [row] = await resources()
    .aggregate<{ total: number }>([
      { $match: { authorId: _id } },
      { $unwind: "$files" },
      { $group: { _id: null, total: { $sum: "$files.size" } } },
    ])
    .toArray();
  return row?.total ?? 0;
}

/** Un dépôt jamais rattaché est effacé au bout d'une heure : l'éditeur rattache dans la foulée. */
const ORPHAN_GRACE_MS = 60 * 60 * 1000;

/**
 * L'espace occupé, compté dans le magasin de blobs lui-même : les fichiers
 * déposés mais jamais rattachés pèsent aussi, sans quoi des jetons de dépôt
 * à répétition contourneraient le quota. Les dépôts abandonnés depuis plus
 * d'une heure sont effacés au passage.
 */
export async function storedBytes(userId: string): Promise<number> {
  const _id = oid(userId);
  if (!_id) return 0;
  const attached = new Set(
    (await resources().find({ authorId: _id }, { projection: { "files.pathname": 1 } }).toArray()).flatMap((doc) =>
      (doc.files ?? []).map((file) => file.pathname),
    ),
  );
  const cutoff = Date.now() - ORPHAN_GRACE_MS;
  const stale: string[] = [];
  let total = 0;
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: blobFolderFor(userId), cursor, limit: 1000 });
    for (const blob of page.blobs) {
      if (!attached.has(blob.pathname) && new Date(blob.uploadedAt).getTime() < cutoff) stale.push(blob.url);
      else total += blob.size;
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  if (stale.length > 0) await deleteBlobs(stale);
  return total;
}

// ---------------------------------------------------------------- écriture

async function authorReputation(userId: ObjectId): Promise<number> {
  const user = await db
    .collection<{ contributor?: { reputation?: number } }>(USERS)
    .findOne({ _id: userId }, { projection: { "contributor.reputation": 1 } });
  return user?.contributor?.reputation ?? 0;
}

/** Le statut après une modification : la règle est dans `nextResourceStatus` (lib/library/model.ts). */
export async function statusFor(
  doc: Pick<ResourceDoc, "authorId" | "visibility" | "files" | "status" | "filesReviewedAt">,
  options: { edited?: boolean } = {},
): Promise<ResourceStatus> {
  const lowReputation =
    doc.visibility !== "private" && hasUnreviewedRiskyFile(doc) ? (await authorReputation(doc.authorId)) <= 0 : false;
  return nextResourceStatus(doc, { lowReputation, edited: Boolean(options.edited) });
}

async function resolveGameAndWorks(
  gameId: string | undefined | null,
  productIds: string[] | undefined,
): Promise<{ gameId?: ObjectId; productIds: string[]; works: string[] }> {
  if (!gameId) {
    if (productIds && productIds.length > 0) throw new LibraryError("Choisir le jeu des produits liés");
    return { productIds: [], works: [] };
  }
  const game = await getGameById(gameId);
  if (!game) throw new LibraryError("Jeu introuvable", 404);
  const gameOid = new ObjectId(game.id);
  const ids = [...new Set(productIds ?? [])];
  if (ids.length === 0) return { gameId: gameOid, productIds: [], works: [] };
  const products = await getProductsByIds(gameOid, ids);
  if (products.length !== ids.length) throw new LibraryError("Un produit lié est introuvable dans ce jeu", 404);
  return {
    gameId: gameOid,
    productIds: products.map((product) => product.id),
    works: [...new Set(products.map((product) => trackingKey(product.id, product.attributes)))],
  };
}

async function checkGroup(visibility: ResourceVisibility, playGroupId: string | undefined | null, userId: string) {
  if (visibility !== "group") return undefined;
  if (!playGroupId) throw new LibraryError("Choisir le groupe de jeu");
  const group = await getPlayGroupByIdAndUser(playGroupId, userId);
  if (!group) throw new LibraryError("Vous n'êtes pas membre de ce groupe", 403);
  return group.id;
}

function checkRights(visibility: ResourceVisibility, attested: boolean | undefined, already: boolean) {
  if (visibility !== "private" && !attested && !already) {
    throw new LibraryError("Confirmez que vous avez le droit de partager ce contenu");
  }
}

function cleanPlay(play: ResourcePatch["play"]): LibraryResource["play"] | undefined {
  if (!play) return undefined;
  const entries = Object.entries(play).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0));
  return entries.length > 0 ? (Object.fromEntries(entries) as LibraryResource["play"]) : undefined;
}

export async function createResource(authorId: string, input: ResourceInput): Promise<HydratedResource> {
  const author = requireOid(authorId, "Compte introuvable");
  const count = await resources().countDocuments({ authorId: author });
  if (count >= MAX_RESOURCES_PER_USER) throw new LibraryError(`${MAX_RESOURCES_PER_USER} ressources au plus par compte`, 409);

  const { gameId, productIds, works } = await resolveGameAndWorks(input.gameId, input.productIds);
  const playGroupId = await checkGroup(input.visibility, input.playGroupId, authorId);
  checkRights(input.visibility, input.rightsAttested, false);

  const now = new Date();
  const doc: ResourceDoc = {
    _id: new ObjectId(),
    authorId: author,
    kind: input.kind,
    title: input.title,
    ...(input.summary ? { summary: input.summary } : {}),
    ...(input.body ? { body: input.body } : {}),
    hasBody: Boolean(input.body),
    ...(gameId ? { gameId } : {}),
    productIds,
    works,
    language: input.language,
    visibility: input.visibility,
    ...(playGroupId ? { playGroupId } : {}),
    status: "published",
    shareKey: newShareKey(),
    license: input.license,
    ...(input.rightsAttested ? { rightsAttestedAt: now } : {}),
    ...(cleanPlay(input.play) ? { play: cleanPlay(input.play) } : {}),
    tags: input.tags ?? [],
    ...(input.coverUrl ? { coverUrl: input.coverUrl } : {}),
    files: [],
    links: input.links ?? [],
    version: "1.0",
    versions: [{ number: "1.0", notes: "Première publication", at: now }],
    stats: { ...EMPTY_STATS },
    createdAt: now,
    updatedAt: now,
    ...(input.visibility !== "private" ? { publishedAt: now } : {}),
  };
  await resources().insertOne(doc);
  return (await hydrate([doc], { owner: true }))[0]!;
}

export async function updateResource(
  id: string,
  userId: string,
  patch: ResourcePatch,
  options: { moderator?: boolean } = {},
): Promise<HydratedResource> {
  const doc = await getOwnedDoc(id, userId, options.moderator);
  const set: Partial<ResourceDoc> = {};
  const unset: Record<string, ""> = {};

  if (patch.kind) set.kind = patch.kind;
  if (patch.title) set.title = patch.title;
  for (const field of ["summary", "body", "coverUrl"] as const) {
    if (patch[field] === null || patch[field] === "") unset[field] = "";
    else if (patch[field] !== undefined) set[field] = patch[field]!;
  }
  if (patch.body !== undefined) set.hasBody = Boolean(patch.body);
  if (patch.language) set.language = patch.language;
  if (patch.license) set.license = patch.license;
  if (patch.tags) set.tags = patch.tags;
  if (patch.links) set.links = patch.links;
  if (patch.play === null) unset.play = "";
  else if (patch.play !== undefined) {
    const play = cleanPlay(patch.play);
    if (play) set.play = play;
    else unset.play = "";
  }

  if (patch.gameId !== undefined || patch.productIds !== undefined) {
    const gameId = patch.gameId === undefined ? doc.gameId?.toString() : patch.gameId;
    const resolved = await resolveGameAndWorks(gameId, patch.productIds ?? (patch.gameId === undefined ? doc.productIds : []));
    if (resolved.gameId) set.gameId = resolved.gameId;
    else unset.gameId = "";
    set.productIds = resolved.productIds;
    set.works = resolved.works;
  }

  const visibility = patch.visibility ?? doc.visibility;
  if (patch.visibility !== undefined || patch.playGroupId !== undefined) {
    const playGroupId = await checkGroup(
      visibility,
      patch.playGroupId === undefined ? doc.playGroupId : patch.playGroupId,
      doc.authorId.toString(),
    );
    set.visibility = visibility;
    if (playGroupId) set.playGroupId = playGroupId;
    else unset.playGroupId = "";
  }
  checkRights(visibility, patch.rightsAttested, Boolean(doc.rightsAttestedAt));
  if (patch.rightsAttested && !doc.rightsAttestedAt) set.rightsAttestedAt = new Date();
  if (visibility !== "private" && !doc.publishedAt) set.publishedAt = new Date();

  const status = await statusFor({ ...doc, visibility }, { edited: !options.moderator });
  set.status = status;
  if (status !== "rejected") unset.statusReason = "";
  set.updatedAt = new Date();

  const updated = await resources().findOneAndUpdate(
    { _id: doc._id },
    { $set: set, ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}) },
    { returnDocument: "after" },
  );
  if (!updated) throw new LibraryError("Ressource introuvable", 404);
  return (await hydrate([updated], { owner: true }))[0]!;
}

async function deleteBlobs(urls: string[]) {
  if (urls.length === 0) return;
  try {
    await del(urls);
  } catch (error) {
    // Un blob orphelin coûte quelques octets ; une suppression refusée pour
    // autant laisserait une ressource qu'on ne peut plus retirer.
    console.error("Suppression des fichiers de la librairie impossible", error);
  }
}

export async function deleteResource(id: string, userId: string, options: { moderator?: boolean } = {}): Promise<void> {
  const doc = await getOwnedDoc(id, userId, options.moderator);
  await resources().deleteOne({ _id: doc._id });
  await Promise.all([
    favorites().deleteMany({ resourceId: doc._id }),
    reviews().deleteMany({ resourceId: doc._id }),
    db
      .collection("library-collections")
      .updateMany({ "items.id": doc._id.toString() }, { $pull: { items: { type: "resource", id: doc._id.toString() } } } as Document),
    deleteBlobs(doc.files.map((file) => file.url)),
  ]);
}

// ---------------------------------------------------------------- fichiers

/**
 * L'espace du compte. `strict` compte dans le magasin de blobs (dépôts non
 * rattachés compris) : pour accorder un dépôt. Sinon, les fichiers rattachés :
 * pour l'affichage, sans appel au magasin.
 */
export async function quotaState(userId: string, quotaBytes: number, options: { strict?: boolean } = {}) {
  const used = options.strict ? await storedBytes(userId) : await usedBytes(userId);
  return { used, quota: quotaBytes, allowed: allowedUploadBytes(used, quotaBytes) };
}

/** Les premiers octets d'un blob, pour vérifier ce qu'il contient vraiment. */
async function readMagic(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { headers: { Range: "bytes=0-15" } });
  if (!response.ok) throw new LibraryError("Fichier illisible après le dépôt");
  return new Uint8Array(await response.arrayBuffer()).slice(0, 16);
}

/**
 * Rattache un fichier que le navigateur vient de déposer.
 *
 * Le jeton de dépôt a déjà borné la taille et le type ; tout est revérifié
 * ici à partir du blob lui-même, car le navigateur pourrait annoncer
 * n'importe quoi : dossier du compte, taille réelle, espace restant, premiers
 * octets. Un fichier refusé est effacé du magasin.
 */
export async function attachFile(
  id: string,
  userId: string,
  input: { url: string; name: string; label?: string; gmOnly?: boolean },
  quotaBytes: number,
): Promise<HydratedResource> {
  const doc = await getOwnedDoc(id, userId);

  // Rien n'est effacé avant d'avoir vérifié que le blob est bien dans le
  // dossier du compte : l'adresse vient du navigateur.
  let blob: Awaited<ReturnType<typeof head>>;
  try {
    blob = await head(input.url);
  } catch {
    throw new LibraryError("Fichier introuvable dans le stockage", 404);
  }
  if (!blob.pathname.startsWith(blobFolderFor(userId))) throw new LibraryError("Ce fichier n'appartient pas à votre espace", 403);
  if (doc.files.some((file) => file.pathname === blob.pathname)) throw new LibraryError("Fichier déjà rattaché", 409);
  const ownBlobUrl = blob.url;
  const reject = async (message: string, status: 400 | 413 = 400): Promise<never> => {
    await deleteBlobs([ownBlobUrl]);
    throw new LibraryError(message, status);
  };

  if (doc.files.length >= MAX_FILES_PER_RESOURCE) await reject(`${MAX_FILES_PER_RESOURCE} fichiers au plus par ressource`);

  const kind = fileKindOf(blob.contentType);
  if (!kind) await reject("Format refusé : PDF, image (JPEG, PNG, WebP) ou ZIP");
  const sniffed = sniffFileKind(await readMagic(blob.url));
  if (sniffed !== kind) await reject("Le contenu du fichier ne correspond pas à son format");

  // L'espace se compte après coup, dans le magasin : le blob est déjà là, il pèse déjà.
  if ((await storedBytes(userId)) > quotaBytes) await reject("Espace de stockage plein", 413);

  const file: FileDoc = {
    id: randomUUID(),
    name: input.name.slice(0, 200),
    url: blob.url,
    pathname: blob.pathname,
    size: blob.size,
    contentType: blob.contentType,
    kind: kind!,
    ...(input.label ? { label: input.label } : {}),
    ...(input.gmOnly ? { gmOnly: true } : {}),
    addedIn: doc.version,
    uploadedAt: new Date(),
  };
  const files = [...doc.files, file];
  const status = await statusFor({ ...doc, files }, { edited: true });
  const updated = await resources().findOneAndUpdate(
    { _id: doc._id, "files.pathname": { $ne: blob.pathname } },
    { $push: { files: file }, $set: { status, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) throw new LibraryError("Fichier déjà rattaché", 409);
  return (await hydrate([updated], { owner: true }))[0]!;
}

export async function updateFile(
  id: string,
  userId: string,
  fileId: string,
  patch: { label?: string | null; gmOnly?: boolean },
): Promise<HydratedResource> {
  const doc = await getOwnedDoc(id, userId);
  if (!doc.files.some((file) => file.id === fileId)) throw new LibraryError("Fichier introuvable", 404);
  const set: Record<string, unknown> = { updatedAt: new Date() };
  const unset: Record<string, ""> = {};
  if (patch.label === null || patch.label === "") unset["files.$.label"] = "";
  else if (patch.label !== undefined) set["files.$.label"] = patch.label;
  if (patch.gmOnly !== undefined) set["files.$.gmOnly"] = patch.gmOnly;
  const updated = await resources().findOneAndUpdate(
    { _id: doc._id, "files.id": fileId },
    { $set: set, ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}) },
    { returnDocument: "after" },
  );
  if (!updated) throw new LibraryError("Fichier introuvable", 404);
  return (await hydrate([updated], { owner: true }))[0]!;
}

export async function removeFile(id: string, userId: string, fileId: string): Promise<HydratedResource> {
  const doc = await getOwnedDoc(id, userId);
  const file = doc.files.find((entry) => entry.id === fileId);
  if (!file) throw new LibraryError("Fichier introuvable", 404);
  const files = doc.files.filter((entry) => entry.id !== fileId);
  // Sans le fichier qui attendait la relecture, la ressource peut repasser publiée.
  const status = await statusFor({ ...doc, files }, { edited: false });
  const updated = await resources().findOneAndUpdate(
    { _id: doc._id, "files.id": fileId },
    { $pull: { files: { id: fileId } }, $set: { status, updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!updated) throw new LibraryError("Fichier introuvable", 404);
  await deleteBlobs([file.url]);
  return (await hydrate([updated], { owner: true }))[0]!;
}

/** L'adresse d'un fichier, après contrôle d'accès ; compte le téléchargement. */
export async function fileForDownload(
  id: string,
  fileId: string,
  viewer: ResourceViewer,
): Promise<{ url: string; name: string } | null> {
  const _id = oid(id);
  if (!_id) return null;
  const doc = await resources().findOne({ _id });
  if (!doc || !readable(doc, viewer)) return null;
  const file = doc.files.find((entry) => entry.id === fileId);
  if (!file) return null;
  // Un téléchargement compte une fois par membre et par ressource, hors auteur ;
  // un visiteur anonyme ne compte pas (rien ne le distingue d'un robot).
  const userId = viewer.userId ? oid(viewer.userId) : null;
  if (userId && !userId.equals(doc.authorId)) {
    const result = await downloads().updateOne(
      { resourceId: _id, userId },
      { $setOnInsert: { _id: new ObjectId(), resourceId: _id, userId, at: new Date() } },
      { upsert: true },
    );
    if (result.upsertedCount > 0) await resources().updateOne({ _id }, { $inc: { "stats.downloads": 1 } });
  }
  return { url: file.url, name: file.name };
}

/** Un nom de blob propre à l'auteur, sous son dossier. */
export function blobPathFor(userId: string, fileName: string): string {
  return `${blobFolderFor(userId)}${safeFileName(fileName)}`;
}

// ---------------------------------------------------------------- versions

/**
 * Publie une nouvelle version : le numéro et la note s'ajoutent à
 * l'historique, et chacun de ceux qui ont la ressource en favori l'apprend.
 */
export async function publishVersion(
  id: string,
  userId: string,
  input: { number?: string; notes?: string },
): Promise<HydratedResource> {
  const doc = await getOwnedDoc(id, userId);
  const number = input.number ?? nextVersionNumber(doc.version);
  if (doc.versions.some((version) => version.number === number)) throw new LibraryError(`La version ${number} existe déjà`, 409);
  const now = new Date();
  const updated = await resources().findOneAndUpdate(
    { _id: doc._id, version: doc.version },
    {
      $set: { version: number, updatedAt: now },
      $push: {
        versions: { $each: [{ number, ...(input.notes ? { notes: input.notes } : {}), at: now }], $slice: -MAX_VERSIONS_KEPT },
      },
    },
    { returnDocument: "after" },
  );
  if (!updated) throw new LibraryError("La ressource a changé entre-temps, réessayez", 409);
  const result = (await hydrate([updated], { owner: true }))[0]!;

  if (updated.status === "published" && updated.visibility !== "private") {
    const fans = await favorites()
      .find({ resourceId: doc._id, userId: { $ne: doc.authorId } }, { projection: { userId: 1 } })
      .limit(5000)
      .toArray();
    const viewerChecks = updated.visibility === "group" && updated.playGroupId ? await getPlayGroupById(updated.playGroupId) : null;
    const members = viewerChecks ? new Set(viewerChecks.members.map((member) => member.userId)) : null;
    await Promise.all(
      fans
        .filter((fan) => !members || members.has(fan.userId.toString()))
        .map((fan) =>
          notifyUser(
            fan.userId.toString(),
            `Nouvelle version : ${updated.title}`,
            input.notes ? `Version ${number} · ${input.notes}` : `Version ${number}`,
            { link: withShareKey(`/library/${updated._id.toString()}`, updated.visibility === "unlisted" ? updated.shareKey : undefined) },
          ).catch(() => undefined),
        ),
    );
  }
  return result;
}

// ---------------------------------------------------------------- favoris

export async function isFavorite(resourceId: string, userId: string): Promise<boolean> {
  const r = oid(resourceId);
  const u = oid(userId);
  if (!r || !u) return false;
  return Boolean(await favorites().findOne({ resourceId: r, userId: u }, { projection: { _id: 1 } }));
}

export async function setFavorite(
  resourceId: string,
  userId: string,
  on: boolean,
  shareKey?: string,
): Promise<{ favorite: boolean; count: number }> {
  const viewer = { ...(await viewerFor(userId)), ...(shareKey ? { shareKey } : {}) };
  const r = oid(resourceId);
  const target = r ? await resources().findOne({ _id: r }, { projection: LIST_PROJECTION }) : null;
  // Retirer un favori reste possible sans la clé : la personne l'avait.
  if (!r || !target || !readable(target, viewer, { unlocked: !on })) throw new LibraryError("Ressource introuvable", 404);
  const u = new ObjectId(userId);
  if (on) {
    const result = await favorites().updateOne(
      { resourceId: r, userId: u },
      { $setOnInsert: { _id: new ObjectId(), resourceId: r, userId: u, createdAt: new Date() } },
      { upsert: true },
    );
    if (result.upsertedCount > 0) await resources().updateOne({ _id: r }, { $inc: { "stats.favorites": 1 } });
  } else {
    const result = await favorites().deleteOne({ resourceId: r, userId: u });
    if (result.deletedCount > 0) await resources().updateOne({ _id: r }, { $inc: { "stats.favorites": -1 } });
  }
  const doc = await resources().findOne({ _id: r }, { projection: { "stats.favorites": 1 } });
  return { favorite: on, count: Math.max(0, doc?.stats?.favorites ?? 0) };
}

// ---------------------------------------------------------------- avis

/**
 * La clé du tri « Mieux notées » : la moyenne tirée vers 3 par trois avis
 * fictifs, pour qu'un unique 5 ne passe pas devant vingt avis à 4,6. Calculée
 * à l'écriture, elle se trie et se pagine dans la base.
 */
function ratingScore(count: number, sum: number): number {
  return Math.round(((sum + 3 * 3) / (count + 3)) * 1000) / 1000;
}

/** Les compteurs d'avis, recalculés dans la base : deux agrégations bornées, quel que soit le nombre d'avis. */
async function recomputeReviewStats(resourceId: ObjectId) {
  const [[totals], tags] = await Promise.all([
    reviews()
      .aggregate<{ count: number; sum: number }>([
        { $match: { resourceId } },
        { $group: { _id: null, count: { $sum: 1 }, sum: { $sum: "$rating" } } },
      ])
      .toArray(),
    reviews()
      .aggregate<{ _id: LibraryReviewTag; count: number }>([
        { $match: { resourceId } },
        { $unwind: "$tags" },
        { $group: { _id: "$tags", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  const count = totals?.count ?? 0;
  const sum = totals?.sum ?? 0;
  const tagCounts: Partial<Record<LibraryReviewTag, number>> = Object.fromEntries(tags.map((tag) => [tag._id, tag.count]));
  await resources().updateOne(
    { _id: resourceId },
    {
      $set: {
        "stats.reviewCount": count,
        "stats.ratingSum": sum,
        "stats.tagCounts": tagCounts,
        "stats.score": ratingScore(count, sum),
      },
    },
  );
}

async function toReviews(docs: ReviewDoc[]): Promise<LibraryReview[]> {
  const authors = await authorsByIds(docs.map((doc) => doc.userId));
  return docs.map((doc) => ({
    id: doc._id.toString(),
    rating: doc.rating,
    tags: doc.tags ?? [],
    ...(doc.text ? { text: doc.text } : {}),
    ...(doc.role ? { role: doc.role } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    author: authors.get(doc.userId.toString()) ?? {
      id: doc.userId.toString(),
      name: "Joueur",
      path: `/users/${doc.userId.toString()}`,
    },
  }));
}

/** Noter une ressource : un avis par membre, que l'on peut reprendre. L'auteur ne se note pas. */
export async function upsertReview(resourceId: string, userId: string, input: ReviewInput, shareKey?: string): Promise<LibraryReview> {
  const viewer = { ...(await viewerFor(userId)), ...(shareKey ? { shareKey } : {}) };
  const resource = await getResourceForViewer(resourceId, viewer);
  if (!resource || resource.status !== "published") throw new LibraryError("Ressource introuvable", 404);
  if (resource.authorId === userId) throw new LibraryError("On ne note pas sa propre ressource", 403);
  const r = new ObjectId(resource.id);
  const u = new ObjectId(userId);
  const now = new Date();
  const doc = await reviews().findOneAndUpdate(
    { resourceId: r, userId: u },
    {
      $set: {
        rating: input.rating,
        tags: [...new Set(input.tags)],
        updatedAt: now,
        ...(input.text ? { text: input.text } : {}),
        ...(input.role ? { role: input.role } : {}),
      },
      $unset: { ...(input.text ? {} : { text: "" }), ...(input.role ? {} : { role: "" }) },
      $setOnInsert: { _id: new ObjectId(), resourceId: r, userId: u, createdAt: now },
    },
    { upsert: true, returnDocument: "after" },
  );
  await recomputeReviewStats(r);
  return (await toReviews([doc!]))[0]!;
}

export async function deleteReview(resourceId: string, userId: string, options: { moderator?: boolean; reviewId?: string } = {}) {
  const r = requireOid(resourceId);
  const filter: Filter<ReviewDoc> =
    options.moderator && options.reviewId ? { _id: requireOid(options.reviewId, "Avis introuvable"), resourceId: r } : { resourceId: r, userId: requireOid(userId) };
  const result = await reviews().deleteOne(filter);
  if (result.deletedCount === 0) throw new LibraryError("Avis introuvable", 404);
  await recomputeReviewStats(r);
}

export async function listReviews(
  resourceId: string,
  options: { page?: number; limit?: number } = {},
): Promise<{ reviews: LibraryReview[]; total: number }> {
  const r = oid(resourceId);
  if (!r) return { reviews: [], total: 0 };
  const limit = Math.min(options.limit ?? 20, 50);
  const page = Math.max(options.page ?? 1, 1);
  const [docs, total] = await Promise.all([
    reviews()
      .find({ resourceId: r })
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews().countDocuments({ resourceId: r }),
  ]);
  return { reviews: await toReviews(docs), total };
}

export async function getMyReview(resourceId: string, userId: string): Promise<LibraryReview | null> {
  const r = oid(resourceId);
  const u = oid(userId);
  if (!r || !u) return null;
  const doc = await reviews().findOne({ resourceId: r, userId: u });
  return doc ? (await toReviews([doc]))[0]! : null;
}

// ---------------------------------------------------------------- modération

export async function listPendingResources(limit = 50): Promise<HydratedResource[]> {
  const docs = await resources().find({ status: "pending" }, { projection: LIST_PROJECTION }).sort({ updatedAt: 1 }).limit(limit).toArray();
  return hydrate(docs, { owner: true });
}

export async function countPendingResources(): Promise<number> {
  return resources().countDocuments({ status: "pending" });
}

/** Le verdict d'un modérateur sur une ressource en relecture. L'auteur est prévenu. */
export async function reviewPendingResource(id: string, decision: "approve" | "reject", reason?: string): Promise<HydratedResource> {
  const _id = requireOid(id);
  const updated = await resources().findOneAndUpdate(
    { _id, status: "pending" },
    decision === "approve"
      ? { $set: { status: "published", filesReviewedAt: new Date(), updatedAt: new Date() }, $unset: { statusReason: "" } }
      : { $set: { status: "rejected", updatedAt: new Date(), ...(reason ? { statusReason: reason } : {}) } },
    { returnDocument: "after" },
  );
  if (!updated) throw new LibraryError("Ressource introuvable ou déjà relue", 404);
  await notifyUser(
    updated.authorId.toString(),
    decision === "approve" ? `Publiée : ${updated.title}` : `Refusée : ${updated.title}`,
    decision === "approve"
      ? "Votre ressource a été relue et est maintenant visible."
      : reason ?? "Votre ressource n'a pas été acceptée. Modifiez-la pour la soumettre à nouveau.",
    { link: `/library/${updated._id.toString()}` },
  ).catch(() => undefined);
  return (await hydrate([updated], { owner: true }))[0]!;
}

/** Signalements : ce que l'écran de modération montre d'une ressource. */
export async function findResourceDoc(id: string) {
  const _id = oid(id);
  return _id ? resources().findOne({ _id }) : null;
}

export async function deleteResourceAsModerator(id: string): Promise<boolean> {
  const doc = await findResourceDoc(id);
  if (!doc) return false;
  await deleteResource(id, doc.authorId.toString(), { moderator: true });
  return true;
}

/** Une lecture de la fiche, comptée hors auteur. */
export async function recordView(id: string, viewerId?: string): Promise<void> {
  const _id = oid(id);
  if (!_id) return;
  const filter: Filter<ResourceDoc> = { _id };
  const viewer = viewerId ? oid(viewerId) : null;
  if (viewer) filter.authorId = { $ne: viewer };
  await resources().updateOne(filter, { $inc: { "stats.views": 1 } });
}

/** Le Guide issu d'un ancien article du profil, pour que son adresse y mène encore. */
export async function findResourceIdByLegacyContent(contentId: string): Promise<string | null> {
  const _id = oid(contentId);
  if (!_id) return null;
  const doc = await resources().findOne({ legacyContentId: _id }, { projection: { _id: 1 } });
  return doc ? doc._id.toString() : null;
}

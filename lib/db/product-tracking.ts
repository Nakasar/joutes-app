import "server-only";

import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";
import {
  communityStats,
  isEmptyTracking,
  normalizeParts,
  statusAfterPlay,
  statusFromParts,
  trackingKey,
  type CommunityStats,
  type Play,
  type Tracking,
  type TrackingStatus,
} from "@/lib/products/tracking";
import type { PlayInput, TrackingPatch } from "@/lib/schemas/product-tracking.schema";
import { readEditorInfo } from "@/lib/products/editor-info";
import { productProfileOf } from "@/lib/products/profile";

/**
 * Le suivi personnel des livres de jeu de rôle (issue #460).
 *
 * Un document par joueur et par **titre** (`key` : le `work` du produit, sinon
 * son identifiant) : la VF et la VO d'un scénario partagent le même suivi, et
 * le suivi n'a pas besoin d'un exemplaire possédé.
 *
 * Les notes et les notes de partie sont privées. Ce que la fiche montre à
 * tous (« Sur Joutes ») est calculé par `communityStats`, qui ne lit ni les
 * notes, ni les groupes, ni les noms.
 */
const COLLECTION = "product-tracking";

type TrackingDoc = {
  _id: ObjectId;
  userId: ObjectId;
  gameId: ObjectId;
  key: string;
  status?: TrackingStatus;
  notes?: string;
  parts: string[];
  plays: Play[];
  createdAt: Date;
  updatedAt: Date;
};

export class TrackingError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400
  ) {
    super(message);
  }
}

function toTracking(doc: Pick<TrackingDoc, "key" | "status" | "notes" | "parts" | "plays" | "updatedAt">): Tracking {
  return {
    key: doc.key,
    ...(doc.status ? { status: doc.status } : {}),
    ...(doc.notes ? { notes: doc.notes } : {}),
    parts: doc.parts ?? [],
    plays: doc.plays ?? [],
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt.toISOString() } : {}),
  };
}

function filterOf(userId: string, gameId: ObjectId, key: string) {
  return { userId: new ObjectId(userId), gameId, key };
}

export async function getTracking(userId: string, gameId: ObjectId, key: string): Promise<Tracking | null> {
  const doc = await db.collection<TrackingDoc>(COLLECTION).findOne(filterOf(userId, gameId, key));
  return doc ? toTracking(doc) : null;
}

/** Tous les suivis d'un joueur dans un jeu : pastilles des tuiles, filtre et carnet de jeu. */
export async function getUserTrackings(userId: string, gameId: ObjectId): Promise<Tracking[]> {
  const docs = await db
    .collection<TrackingDoc>(COLLECTION)
    .find({ userId: new ObjectId(userId), gameId }, { projection: { notes: 0 } })
    .toArray();
  return docs.map(toTracking);
}

/**
 * Écrit le suivi tel que le calcul l'a laissé. Un suivi vide (plus de statut,
 * de notes, de case cochée ni de partie) disparaît : « sans suivi » se lit
 * alors comme avant qu'on y touche.
 */
async function save(userId: string, gameId: ObjectId, tracking: Tracking): Promise<Tracking | null> {
  const filter = filterOf(userId, gameId, tracking.key);
  if (isEmptyTracking(tracking)) {
    await db.collection<TrackingDoc>(COLLECTION).deleteOne(filter);
    return null;
  }

  const now = new Date();
  const unset = {
    ...(tracking.status ? {} : { status: "" as const }),
    ...(tracking.notes ? {} : { notes: "" as const }),
  };
  await db.collection<TrackingDoc>(COLLECTION).updateOne(
    filter,
    {
      $set: {
        parts: tracking.parts,
        plays: tracking.plays,
        updatedAt: now,
        ...(tracking.status ? { status: tracking.status } : {}),
        ...(tracking.notes ? { notes: tracking.notes } : {}),
      },
      // MongoDB refuse un `$unset` vide.
      ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );
  return { ...tracking, updatedAt: now.toISOString() };
}

async function current(userId: string, gameId: ObjectId, key: string): Promise<Tracking> {
  return (await getTracking(userId, gameId, key)) ?? { key, parts: [], plays: [] };
}

/**
 * Statut, notes, scénarios cochés. Cocher ou décocher un scénario d'un
 * recueil recalcule le statut ; un statut choisi à la main l'emporte quand il
 * est envoyé avec.
 */
export async function patchTracking(
  userId: string,
  gameId: ObjectId,
  key: string,
  patch: TrackingPatch,
  scenarios: string[]
): Promise<Tracking | null> {
  const tracking = await current(userId, gameId, key);

  if (patch.parts !== undefined) {
    tracking.parts = normalizeParts(patch.parts, scenarios);
    tracking.status = statusFromParts(tracking.status, tracking.parts, scenarios);
  }
  if (patch.status !== undefined) {
    tracking.status = patch.status ?? undefined;
  }
  if (patch.notes !== undefined) {
    tracking.notes = patch.notes?.trim() || undefined;
  }

  return save(userId, gameId, tracking);
}

/**
 * Une partie, prête à ranger : le groupe de jeu est vérifié (l'utilisateur
 * doit en être membre) et son nom recopié, pour que la partie se lise encore
 * si le groupe change de nom ou disparaît.
 */
async function toPlay(userId: string, input: PlayInput, id: string, createdAt: string, scenarios: string[]): Promise<Play> {
  let withText = input.with?.trim() || undefined;
  if (input.playGroupId) {
    const group = await getPlayGroupByIdAndUser(input.playGroupId, userId);
    if (!group) {
      throw new TrackingError("Groupe de jeu introuvable");
    }
    withText = group.name;
  }
  if (input.scenario && !scenarios.includes(input.scenario)) {
    throw new TrackingError("Ce scénario ne fait pas partie du recueil");
  }

  return {
    id,
    role: input.role,
    outcome: input.outcome,
    createdAt,
    ...(input.playGroupId ? { playGroupId: input.playGroupId } : {}),
    ...(withText ? { with: withText } : {}),
    ...(input.startedAt ? { startedAt: input.startedAt } : {}),
    ...(input.endedAt ? { endedAt: input.endedAt } : {}),
    ...(input.sessions ? { sessions: input.sessions } : {}),
    ...(input.minutes ? { minutes: input.minutes } : {}),
    ...(input.players ? { players: input.players } : {}),
    ...(input.rating ? { rating: input.rating } : {}),
    ...(input.tags?.length ? { tags: [...new Set(input.tags)] } : {}),
    ...(input.scenario ? { scenario: input.scenario } : {}),
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  };
}

/**
 * Le statut après une partie. Sur un recueil, une partie terminée qui nomme
 * son scénario le coche, et ce sont les cases qui décident ; sinon, c'est
 * l'issue de la partie.
 */
function applyPlay(tracking: Tracking, play: Play, scenarios: string[]): void {
  if (play.scenario && play.outcome === "finished") {
    tracking.parts = normalizeParts([...tracking.parts, play.scenario], scenarios);
    tracking.status = statusFromParts(tracking.status, tracking.parts, scenarios);
    return;
  }
  if (play.scenario && scenarios.length > 0) {
    // Une partie en cours ou abandonnée d'un des scénarios : le recueil est
    // entamé, il n'est pas abandonné pour autant.
    if (!tracking.status || tracking.status === "toPlay") tracking.status = "inProgress";
    return;
  }
  tracking.status = statusAfterPlay(tracking.status, play.outcome);
}

export async function addPlay(
  userId: string,
  gameId: ObjectId,
  key: string,
  input: PlayInput,
  scenarios: string[]
): Promise<Tracking | null> {
  const tracking = await current(userId, gameId, key);
  if (tracking.plays.length >= 200) {
    throw new TrackingError("Trop de parties pour ce titre");
  }
  const play = await toPlay(userId, input, randomUUID(), new Date().toISOString(), scenarios);
  tracking.plays = [...tracking.plays, play];
  applyPlay(tracking, play, scenarios);
  return save(userId, gameId, tracking);
}

export async function updatePlay(
  userId: string,
  gameId: ObjectId,
  key: string,
  playId: string,
  input: PlayInput,
  scenarios: string[]
): Promise<Tracking | null> {
  const tracking = await current(userId, gameId, key);
  const index = tracking.plays.findIndex((play) => play.id === playId);
  if (index < 0) {
    throw new TrackingError("Partie introuvable", 404);
  }
  const before = tracking.plays[index];
  const play = await toPlay(userId, input, playId, before.createdAt, scenarios);
  tracking.plays = tracking.plays.map((existing, at) => (at === index ? play : existing));
  // Le statut ne bouge que si l'issue ou le scénario changent : corriger une
  // durée ne doit pas défaire un statut remis à la main.
  if (before.outcome !== play.outcome || before.scenario !== play.scenario) {
    applyPlay(tracking, play, scenarios);
  }
  return save(userId, gameId, tracking);
}

export async function deletePlay(userId: string, gameId: ObjectId, key: string, playId: string): Promise<Tracking | null> {
  const tracking = await current(userId, gameId, key);
  if (!tracking.plays.some((play) => play.id === playId)) {
    throw new TrackingError("Partie introuvable", 404);
  }
  tracking.plays = tracking.plays.filter((play) => play.id !== playId);
  return save(userId, gameId, tracking);
}

/**
 * « Sur Joutes » pour plusieurs titres d'un jeu à la fois (une page du
 * catalogue). Seuls le statut et les champs chiffrés des parties sont lus :
 * ni notes, ni groupes, ni noms.
 */
export async function getCommunityStats(gameId: ObjectId, keys: string[]): Promise<Map<string, CommunityStats>> {
  const result = new Map<string, CommunityStats>();
  if (keys.length === 0) return result;

  const docs = await db
    .collection<TrackingDoc>(COLLECTION)
    .find(
      { gameId, key: { $in: keys } },
      {
        projection: {
          _id: 0,
          userId: 1,
          key: 1,
          status: 1,
          "plays.role": 1,
          "plays.outcome": 1,
          "plays.sessions": 1,
          "plays.minutes": 1,
          "plays.rating": 1,
          "plays.tags": 1,
          "plays.startedAt": 1,
          "plays.endedAt": 1,
          "plays.createdAt": 1,
        },
      }
    )
    .toArray();

  const byKey = new Map<string, TrackingDoc[]>();
  for (const doc of docs) {
    byKey.set(doc.key, [...(byKey.get(doc.key) ?? []), doc]);
  }
  for (const [key, group] of byKey) {
    result.set(
      key,
      communityStats(
        group.map((doc) => ({ userId: doc.userId.toString(), status: doc.status, plays: doc.plays ?? [] }))
      )
    );
  }
  return result;
}

/**
 * Ce qu'une écriture du suivi doit savoir du produit : le titre suivi et les
 * scénarios du recueil. `null` si le produit n'existe pas ou que le jeu n'est
 * pas une gamme de jeu de rôle — le suivi n'existe que là.
 */
export async function getTrackingTarget(
  game: { id: string; type?: string },
  productId: string
): Promise<{ gameId: ObjectId; key: string; scenarios: string[] } | null> {
  if (productProfileOf(game.type) !== "books") return null;
  const gameId = new ObjectId(game.id);
  const product = await db
    .collection("products")
    .findOne({ gameId, id: productId }, { projection: { _id: 0, id: 1, attributes: 1 } });
  if (!product) return null;
  const attributes = (product.attributes as Record<string, unknown> | undefined) ?? {};
  return {
    gameId,
    key: trackingKey(productId, attributes),
    scenarios: readEditorInfo(attributes).scenarios,
  };
}

/** Ce que rendent les routes d'écriture : mon suivi et « Sur Joutes » à jour. */
export async function trackingResponse(gameId: ObjectId, tracking: Tracking | null, key: string) {
  const community = (await getCommunityStats(gameId, [key])).get(key) ?? null;
  return { tracking, community };
}

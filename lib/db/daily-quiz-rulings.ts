import "server-only";

import db from "@/lib/mongodb";
import { ObjectId, type Filter } from "mongodb";
import type { ErrataDb } from "@/lib/types/errata";
import type { Locale } from "@/i18n/config";
import type { Page, PageCursor } from "@/lib/daily-quiz/cursor";
import { encodeCursor } from "@/lib/daily-quiz/cursor";

/**
 * Les rulings d'un jeu pas encore convertis en question du jour, pour la
 * banque de l'admin. Un errata n'a pas de jeu : il en a un par ses cartes.
 */

export type RulingToConvert = {
  id: string;
  details: string;
  originalLang: Locale;
  source?: string;
  errataDate: Date;
  cardNames: string[];
};

type RulingDoc = ErrataDb & { _id: ObjectId; cardId?: string };

/** Un ruling qui peut encore devenir une question. */
const OPEN_RULING: Filter<RulingDoc> = { type: "ruling", deprecatedAt: { $exists: false } };

/**
 * Les cartes de ce jeu sur lesquelles porte au moins un ruling.
 *
 * On part des rulings, quelques milliers au plus, et non du catalogue : lister
 * toutes les cartes d'un jeu leur ferait faire l'aller-retour entre la base et
 * la fonction.
 */
async function ruledCardIds(gameId: string): Promise<string[]> {
  if (!ObjectId.isValid(gameId)) return [];
  const docs = await db
    .collection<RulingDoc>("erratas")
    .find(OPEN_RULING, { projection: { _id: 0, cardIds: 1, cardId: 1 } })
    .toArray();
  const ids = [...new Set(docs.flatMap((doc) => [...(doc.cardIds ?? []), ...(doc.cardId ? [doc.cardId] : [])]))];
  if (!ids.length) return [];
  return db.collection<{ id: string }>("cards").distinct("id", { id: { $in: ids }, gameId: new ObjectId(gameId) });
}

export async function listRulingsToConvert(
  gameId: string,
  { search }: { search?: string },
  { limit, after, before }: { limit: number; after?: PageCursor | null; before?: PageCursor | null }
): Promise<Page<RulingToConvert>> {
  const cardIds = await ruledCardIds(gameId);
  if (!cardIds.length) return { items: [], next: null, prev: null, total: 0 };
  const converted = (await db.collection("dailyQuestions").distinct("source.errataId", { gameId, "source.kind": "ruling" })).filter(
    (id): id is string => typeof id === "string" && ObjectId.isValid(id)
  );

  const base: Filter<RulingDoc> = {
    ...OPEN_RULING,
    $or: [{ cardIds: { $in: cardIds } }, { cardId: { $in: cardIds } }],
    ...(converted.length ? { _id: { $nin: converted.map((id) => new ObjectId(id)) } } : {}),
    ...(search ? { details: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") } : {}),
  };

  const backwards = !after && Boolean(before);
  const cursor = after ?? before ?? null;
  const step: 1 | -1 = backwards ? 1 : -1;
  const value = cursor?.value instanceof Date ? cursor.value : null;
  const filter: Filter<RulingDoc> =
    cursor && value
      ? {
          $and: [
            base,
            {
              $or: [
                { errataDate: step > 0 ? { $gt: value } : { $lt: value } },
                { errataDate: value, _id: step > 0 ? { $gt: new ObjectId(cursor.id) } : { $lt: new ObjectId(cursor.id) } },
              ],
            },
          ],
        }
      : base;

  const collection = db.collection<RulingDoc>("erratas");
  const [docs, total] = await Promise.all([
    collection.find(filter).sort({ errataDate: step, _id: step }).limit(limit + 1).toArray(),
    collection.countDocuments(base),
  ]);
  const more = docs.length > limit;
  const page = docs.slice(0, limit);
  if (backwards) page.reverse();

  const ids = [...new Set(page.flatMap((doc) => doc.cardIds ?? (doc.cardId ? [doc.cardId] : [])))];
  const names = new Map(
    (
      await db
        .collection<{ id: string; name: string }>("cards")
        .find({ id: { $in: ids }, gameId: new ObjectId(gameId) }, { projection: { _id: 0, id: 1, name: 1 } })
        .toArray()
    ).map((card) => [card.id, card.name])
  );

  const cursorOf = (doc: RulingDoc) => encodeCursor({ value: doc.errataDate, id: doc._id.toHexString() });
  const first = page[0];
  const last = page[page.length - 1];
  return {
    items: page.map((doc) => ({
      id: doc._id.toHexString(),
      details: doc.details,
      originalLang: doc.originalLang,
      source: doc.source,
      errataDate: doc.errataDate,
      cardNames: [...new Set((doc.cardIds ?? []).map((id) => names.get(id)).filter((name): name is string => !!name))],
    })),
    next: last && (backwards || more) ? cursorOf(last) : null,
    prev: first && (backwards ? more : Boolean(cursor)) ? cursorOf(first) : null,
    total,
  };
}

export async function getRuling(errataId: string): Promise<(RulingToConvert & { cardIds: string[] }) | null> {
  if (!ObjectId.isValid(errataId)) return null;
  const doc = await db.collection<RulingDoc>("erratas").findOne({ _id: new ObjectId(errataId) });
  if (!doc) return null;
  const cardIds = doc.cardIds ?? (doc.cardId ? [doc.cardId] : []);
  const cards = await db
    .collection<{ id: string; name: string }>("cards")
    .find({ id: { $in: cardIds } }, { projection: { _id: 0, id: 1, name: 1 } })
    .toArray();
  return {
    id: doc._id.toHexString(),
    details: doc.details,
    originalLang: doc.originalLang,
    source: doc.source,
    errataDate: doc.errataDate,
    cardNames: [...new Set(cards.map((card) => card.name))],
    cardIds,
  };
}

/** Le ruling porte-t-il sur au moins une carte de ce jeu ? */
export async function rulingConcernsGame(cardIds: string[], gameId: string): Promise<boolean> {
  if (!cardIds.length || !ObjectId.isValid(gameId)) return false;
  const card = await db.collection("cards").findOne({ id: { $in: cardIds }, gameId: new ObjectId(gameId) }, { projection: { _id: 1 } });
  return card !== null;
}

import 'server-only';
import db from "@/lib/mongodb";
import {Booster, BoosterCard, BoosterCardDb, BoosterDb, BoosterValue} from "@/lib/types/booster";
import {CARD_ATTRIBUTE_KEYS, CardAttributes, CardPrinting} from "@/lib/types/card";
import {changePrinting, editionPrinting} from "@/lib/cards/printings";
import {boosterTypeStoredValues, normalizeBoosterType, OTHER_BOOSTER_TYPE} from "@/lib/constants/booster-types";
import {boosterTypeCountsPipeline, sampleBoostersPipeline} from "@/lib/db/booster-sampling";
import {ObjectId} from "bson";
import {removeSellListItemsByCollectionEntryIds} from "@/lib/db/sell-lists";
import {getCardsByIds} from "@/lib/db/cards";
import {toCollectionLanguage} from "@/lib/constants/card-languages";
import {getCopyMarketPrices} from "@/lib/db/card-prices";
import {copyPriceKey} from "@/lib/prices/copies";
import {DEFAULT_MARKET_CURRENCY, sumCardPrices} from "@/lib/prices/display";
import { queueAchievementCheck } from "@/lib/achievements/queue";

type CardAttributesDoc = CardAttributes & { id?: string; setCode?: string; collectorNumber?: string; printings?: CardPrinting[] };

/** Propriétés relues du catalogue : les attributs de jeu et les variantes d'impression. */
type CatalogDetails = CardAttributes & { printings?: CardPrinting[] };

const CARD_ATTRIBUTES_PROJECTION: Record<string, 0 | 1> = {
  _id: 0,
  id: 1,
  setCode: 1,
  collectorNumber: 1,
  printings: 1,
  ...Object.fromEntries(CARD_ATTRIBUTE_KEYS.map((key) => [key, 1])),
};

const printKey = (setCode?: string, collectorNumber?: string) => `${setCode ?? ''}#${collectorNumber ?? ''}`;

function pickCardAttributes(doc: CardAttributesDoc): CatalogDetails {
  const attributes: Record<string, unknown> = {};
  for (const key of CARD_ATTRIBUTE_KEYS) {
    const value = doc[key];
    if (value !== undefined && value !== null) {
      attributes[key] = value;
    }
  }
  // Les variantes servent au changement de variante en masse : l'écran ne
  // propose que celles qui existent pour au moins une carte du booster.
  if (Array.isArray(doc.printings) && doc.printings.length > 0) {
    attributes.printings = doc.printings;
  }
  return attributes as CatalogDetails;
}

/**
 * Les entrées de `booster-cards` ne stockent que l'identité d'une carte : les
 * propriétés de jeu (type, domaine, rareté…) et son prix de marché sont relus
 * depuis le catalogue à l'affichage. Cela couvre aussi les boosters saisis
 * avant l'ajout de ces propriétés, sans migration. Les cartes sans
 * correspondance sont renvoyées telles quelles.
 */
async function withCardAttributes(gameId: ObjectId, cards: BoosterCard[]): Promise<BoosterCard[]> {
  if (cards.length === 0) {
    return cards;
  }

  const cardIds = [...new Set(cards.map((card) => card.cardId).filter((id): id is string => Boolean(id)))];
  const prints = [
    ...new Map(
      cards
        .filter((card) => !card.cardId)
        .map((card) => [printKey(card.setCode, card.collectorNumber), {setCode: card.setCode, collectorNumber: card.collectorNumber}]),
    ).values(),
  ];

  const or: Record<string, unknown>[] = [];
  if (cardIds.length > 0) {
    or.push({id: {$in: cardIds}});
  }
  or.push(...prints);
  if (or.length === 0) {
    return cards;
  }

  const docs = await db
    .collection<CardAttributesDoc & { gameId: ObjectId }>('cards')
    .find({gameId, $or: or}, {projection: CARD_ATTRIBUTES_PROJECTION})
    .toArray();

  const byId = new Map<string, CatalogDetails>();
  const byPrint = new Map<string, CatalogDetails>();
  // Une entrée saisie avant que les cartes ne portent leur identifiant n'a que
  // son extension et son numéro : c'est le catalogue qui lui rend l'identifiant
  // sous lequel son prix est relevé.
  const catalogIdByPrint = new Map<string, string>();
  for (const doc of docs) {
    const attributes = pickCardAttributes(doc);
    if (doc.id && !byId.has(doc.id)) {
      byId.set(doc.id, attributes);
    }
    const key = printKey(doc.setCode, doc.collectorNumber);
    if (!byPrint.has(key)) {
      byPrint.set(key, attributes);
      if (doc.id) {
        catalogIdByPrint.set(key, doc.id);
      }
    }
  }

  const catalogId = (card: BoosterCard) => card.cardId ?? catalogIdByPrint.get(printKey(card.setCode, card.collectorNumber));
  // Chaque exemplaire vaut le prix de sa variante quand elle est cotée à part
  // (le tirage Beta d'une carte Cyberpunk), sinon celui de sa carte.
  const prices = await getCopyMarketPrices(gameId, cards.flatMap((card) => {
    const id = catalogId(card);
    return id ? [{cardId: id, printingId: card.printingId}] : [];
  }));

  return cards.map((card) => {
    const attributes = (card.cardId ? byId.get(card.cardId) : undefined) ?? byPrint.get(printKey(card.setCode, card.collectorNumber));
    const id = catalogId(card);
    const marketPrice = id ? prices.get(copyPriceKey(id, card.printingId)) : undefined;
    // `cards` fait foi : les propriétés relues écrasent celles éventuellement
    // stockées sur l'entrée `booster-cards` (boosters saisis avant migration).
    return {...card, ...attributes, ...(marketPrice ? {marketPrice} : {})};
  });
}

function toBoosterValue(value: BoosterDb['estimatedValue']): BoosterValue | undefined {
  return value ? {...value, computedAt: value.computedAt.toISOString()} : undefined;
}

export async function createBooster(booster: Omit<Booster, 'id' | 'createdAt'>): Promise<Booster> {
  const result = await db.collection<BoosterDb>('boosters').insertOne({
    gameId: new ObjectId(booster.gameId),
    userId: new ObjectId(booster.userId),
    setCode: booster.setCode,
    lang: booster.lang,
    type: booster.type,
    ...(booster.note ? {note: booster.note} : {}),
    price: booster.value,
    archived: booster.archived,
    createdAt: new Date(),
  });
  queueAchievementCheck(booster.userId, "boosters");

  return {
    ...booster,
    id: result.insertedId.toString(),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Modification des détails d'un booster. Seuls les champs fournis sont touchés :
 * une note à `null` est effacée du document plutôt que stockée vide, pour que
 * les boosters sans note restent tous équivalents.
 */
export async function updateBooster(boosterId: string, details: { type?: string; note?: string | null }): Promise<void> {
  const set: Record<string, unknown> = {};
  const unset: Record<string, ''> = {};

  if (details.type !== undefined) {
    set.type = details.type;
  }
  if (details.note !== undefined) {
    if (details.note === null) {
      unset.note = '';
    } else {
      set.note = details.note;
    }
  }

  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
    return;
  }

  await db.collection<BoosterDb>('boosters').updateOne(
    {_id: new ObjectId(boosterId)},
    {
      ...(Object.keys(set).length > 0 ? {$set: set} : {}),
      ...(Object.keys(unset).length > 0 ? {$unset: unset} : {}),
    },
  );
}

/**
 * Carte recherchée dans le contenu des boosters. L'impression (extension +
 * numéro) accompagne l'identifiant car les entrées `booster-cards` saisies
 * avant l'ajout de `cardId` n'en portent pas : sans elle, ces boosters
 * resteraient introuvables.
 */
export type BoosterCardFilter = {
  cardId: string;
  setCode?: string;
  collectorNumber?: string;
};

export type BoosterFilters = {
  userId?: string;
  gameId?: string;
  /** Type affiché (`other` couvre aussi le `custom` historique). */
  type?: string;
  /** Cartes que le booster doit **toutes** contenir. */
  cards?: BoosterCardFilter[];
};

export type BoosterSort = 'newest' | 'oldest';

/**
 * Identifiants des boosters contenant toutes les cartes demandées. Une requête
 * par carte puis intersection : `$all` ne s'applique pas ici, les cartes vivant
 * dans une collection séparée et non dans un tableau du booster.
 */
async function boosterIdsContainingCards(userId: string | undefined, cards: BoosterCardFilter[]): Promise<ObjectId[]> {
  const boosterIdsPerCard = await Promise.all(cards.map(async (card) => {
    const or: Record<string, unknown>[] = [{cardId: card.cardId}];
    if (card.setCode && card.collectorNumber) {
      or.push({setCode: card.setCode, collectorNumber: card.collectorNumber});
    }

    const match: Record<string, unknown> = {$or: or};
    if (userId) {
      match.userId = new ObjectId(userId);
    }

    // `distinct` n'est pas typé : on valide la forme des valeurs plutôt que de
    // l'affirmer, sinon un `boosterId` inattendu ferait échouer `new ObjectId`.
    const ids = await db.collection<BoosterCardDb>('booster-cards').distinct('boosterId', match);
    return new Set(ids.map((id) => (id ? String(id) : '')).filter((id) => ObjectId.isValid(id)));
  }));

  const [first, ...rest] = boosterIdsPerCard;
  const common = [...first].filter((id) => rest.every((ids) => ids.has(id)));

  return common.map((id) => new ObjectId(id));
}

async function boostersQuery({userId, gameId, type, cards}: BoosterFilters): Promise<Record<string, unknown>> {
  const query: Record<string, unknown> = {};
  if (gameId) {
    query['gameId'] = new ObjectId(gameId);
  }
  if (userId) {
    query['userId'] = new ObjectId(userId);
  }
  if (type) {
    const values = boosterTypeStoredValues(type);
    // Un booster sans type est un « Autre » qui s'ignore : il doit sortir avec eux.
    query['$or'] = type === OTHER_BOOSTER_TYPE
      ? [{type: {$in: values}}, {type: {$exists: false}}]
      : [{type: {$in: values}}];
  }
  if (cards && cards.length > 0) {
    query['_id'] = {$in: await boosterIdsContainingCards(userId, cards)};
  }

  return query;
}

/** Carte du filtre, telle qu'affichée au-dessus des résultats. */
export type BoosterFilterCard = {
  id: string;
  name: string;
  image: string;
  setCode: string;
  collectorNumber: string;
};

/**
 * Cartes correspondant aux identifiants demandés, dans l'ordre reçu. Un
 * identifiant absent de `cards` (carte supprimée depuis, URL bricolée) reste un
 * filtre à part entière, faute de quoi il disparaîtrait en silence et la liste
 * s'afficherait sans filtre du tout ; seul son libellé retombe sur l'identifiant
 * brut.
 */
export async function getBoosterFilterCards(gameId: string, cardIds: string[]): Promise<BoosterFilterCard[]> {
  if (cardIds.length === 0) {
    return [];
  }

  const cards = await getCardsByIds(new ObjectId(gameId), cardIds);
  const byId = new Map(cards.map((card) => [card.id, card]));

  return cardIds.map((id) => {
    const card = byId.get(id);
    return {
      id,
      name: card?.name ?? id,
      image: card?.image ?? '',
      setCode: card?.setCode ?? '',
      collectorNumber: card?.collectorNumber ?? '',
    };
  });
}

export function toBoosterCardFilters(cards: BoosterFilterCard[]): BoosterCardFilter[] {
  return cards.map((card) => ({cardId: card.id, setCode: card.setCode, collectorNumber: card.collectorNumber}));
}

export async function countBoosters(filters: BoosterFilters): Promise<number> {
  return await db.collection<BoosterDb>('boosters').countDocuments(await boostersQuery(filters));
}

/** Types de boosters présents chez l'utilisateur pour un jeu, pour ne proposer que des filtres qui donnent des résultats. */
export async function getBoosterTypesInUse({userId, gameId}: BoosterFilters): Promise<string[]> {
  // `$group` plutôt que `distinct` : ce dernier ignore les documents sans champ
  // `type`, alors que ces boosters comptent comme des « Autre ».
  const rows = await db.collection<BoosterDb>('boosters').aggregate<{_id: unknown}>([
    {$match: await boostersQuery({userId, gameId})},
    {$group: {_id: '$type'}},
  ]).toArray();

  const types = new Set(rows.map((row) => normalizeBoosterType(typeof row._id === 'string' ? row._id : undefined)));

  return [...types].sort();
}

export async function getBoosters({userId, gameId, type, cards, page = 0, limit = 20, offset = 0, sort = 'newest'}: BoosterFilters & {
  page?: number;
  limit?: number;
  offset?: number;
  sort?: BoosterSort;
}): Promise<Booster[]> {
  const query = await boostersQuery({userId, gameId, type, cards});

  const skip = page * limit + offset;

  const boosters = await db.collection<BoosterDb>('boosters').aggregate([
    {$match: query},
    {$sort: {createdAt: sort === 'oldest' ? 1 : -1}},
    {$skip: skip},
    {$limit: limit},
    {
      $lookup: {
        from: 'booster-cards',
        localField: '_id',
        foreignField: 'boosterId',
        as: 'cards',
        pipeline: [
          {
            $addFields: {
              id: {$toString: '$id'}
            }
          },
          {$project: {_id: 0, boosterId: 0}}
        ],
      },
    },
  ]).toArray();

  return boosters.map((booster) => ({
    gameId: booster.gameId.toString(),
    userId: booster.userId.toString(),
    setCode: booster.setCode,
    lang: booster.lang,
    type: booster.type,
    cards: booster.cards,
    note: booster.note,
    value: booster.price,
    estimatedValue: toBoosterValue(booster.estimatedValue),
    archived: booster.archived,
    addedToCollection: booster.addedToCollection ?? false,
    createdAt: booster.createdAt.toISOString(),
    id: booster._id.toString(),
    _id: undefined,
  }));
}

/** Un booster tiré au hasard, avec le détail minimal de ses cartes. */
export type SampledBooster = {
  id: string;
  setCode: string;
  cards: { cardId?: string; setCode: string; collectorNumber: string; foil?: boolean }[];
};

/**
 * Un tirage au hasard (`$sample`) de boosters de l'utilisateur, avec leurs cartes
 * réduites à l'identité (identifiant ou impression, et brillant) : c'est tout ce
 * qu'il faut pour ouvrir un booster dans une partie.
 */
export async function sampleBoosters({ userId, gameId, type, count }: BoosterFilters & { count: number }): Promise<SampledBooster[]> {
  const query = await boostersQuery({ userId, gameId, type });
  const rows = await db
    .collection<BoosterDb>('boosters')
    .aggregate(sampleBoostersPipeline(query, count))
    .toArray();

  return rows.map((row) => ({
    id: row._id.toString(),
    setCode: row.setCode,
    cards: row.cards as SampledBooster['cards'],
  }));
}

/** Un type de boosters de l'utilisateur, avec le nombre d'exemplaires et le détail par extension. */
export type BoosterTypeCount = { type: string; count: number; sets: Record<string, number> };

/**
 * Les types de boosters d'un utilisateur pour un jeu, en un aller-retour :
 * un `$group` par (type, extension), replié ici. Un booster sans type compte
 * comme « Autre ».
 */
export async function getBoosterTypeCounts({ userId, gameId }: BoosterFilters): Promise<BoosterTypeCount[]> {
  const rows = await db
    .collection<BoosterDb>('boosters')
    .aggregate<{ _id: { type?: unknown; set?: unknown }; count: number }>(boosterTypeCountsPipeline(await boostersQuery({ userId, gameId })))
    .toArray();

  const byType = new Map<string, BoosterTypeCount>();
  for (const row of rows) {
    const type = normalizeBoosterType(typeof row._id.type === 'string' ? row._id.type : undefined);
    const set = typeof row._id.set === 'string' && row._id.set ? row._id.set : '?';
    const entry = byType.get(type) ?? { type, count: 0, sets: {} };
    entry.count += row.count;
    entry.sets[set] = (entry.sets[set] ?? 0) + row.count;
    byType.set(type, entry);
  }
  return [...byType.values()].sort((a, b) => a.type.localeCompare(b.type));
}

export async function getBooster(boosterId: string): Promise<Booster | null> {
  if (!ObjectId.isValid(boosterId)) {
    return null;
  }
  const booster = await db.collection<BoosterDb>('boosters').findOne({
    _id: new ObjectId(boosterId),
  });

  if (!booster) {
    return null;
  }

  const cards = await db.collection<BoosterCardDb>('booster-cards').find({
    boosterId: new ObjectId(boosterId),
  }).toArray();

  const game = await db.collection('games').findOne({_id: booster.gameId}, {projection: {slug: 1}});

  const boosterCards = await withCardAttributes(booster.gameId, cards.map((card) => ({
    ...card,
    id: card._id.toString(),
    boosterId: undefined,
    _id: undefined,
    userId: undefined,
  })) as BoosterCard[]);

  return {
    gameId: booster.gameId.toString(),
    game: game ? {
      id: booster.gameId.toString(),
      slug: game?.slug,
    } : undefined,
    userId: booster.userId.toString(),
    setCode: booster.setCode,
    lang: booster.lang,
    type: booster.type,
    cards: boosterCards,
    note: booster.note,
    value: booster.price,
    estimatedValue: toBoosterValue(booster.estimatedValue),
    archived: booster.archived,
    addedToCollection: booster.addedToCollection ?? false,
    createdAt: booster.createdAt.toISOString(),
    id: booster._id.toString(),
  };
}

/**
 * Recalcule la valeur d'un booster : la somme des prix de ses cartes, telle
 * qu'elle est au moment du clic.
 *
 * Le résultat est écrit sur le booster plutôt que recalculé à chaque
 * affichage — c'est ce qui en fait un relevé daté, comparable d'un booster à
 * l'autre, et non un chiffre qui bouge sous les yeux au gré des imports de
 * prix. Les cartes sans prix ne sont pas estimées : elles sont comptées à
 * part, pour que le total dise sur quoi il repose.
 */
export async function computeBoosterValue(boosterId: string): Promise<BoosterValue | null> {
  const booster = await getBooster(boosterId);

  if (!booster) {
    return null;
  }

  const sum = sumCardPrices(booster.cards.map((card) => card.marketPrice));
  const computedAt = new Date();

  const value: BoosterValue = {
    amount: sum?.amount ?? 0,
    currency: sum?.currency ?? DEFAULT_MARKET_CURRENCY,
    cardCount: booster.cards.length,
    pricedCards: sum?.priced ?? 0,
    computedAt: computedAt.toISOString(),
  };

  await db.collection<BoosterDb>('boosters').updateOne(
    {_id: new ObjectId(boosterId)},
    {$set: {estimatedValue: {...value, computedAt}}},
  );

  return value;
}

export async function userOwnsBooster(userId: string, boosterId: string): Promise<boolean> {
  if (!ObjectId.isValid(boosterId)) {
    return false;
  }
  const booster = await db.collection<BoosterDb>('boosters').findOne({
    _id: new ObjectId(boosterId),
    userId: new ObjectId(userId),
  }, {projection: {_id: 1}});
  return booster !== null;
}

export async function deleteBooster(boosterId: string): Promise<void> {
  const _id = new ObjectId(boosterId);
  await db.collection<BoosterCardDb>('booster-cards').deleteMany({boosterId: _id});
  await db.collection<BoosterDb>('boosters').deleteOne({_id});
}

/**
 * Ajoute une carte au booster et renvoie sa nouvelle valeur : le contenu
 * change, le total qui en découle aussi. Le recalcul est fait ici plutôt que
 * dans la route pour que la valeur suive le contenu quel que soit l'appelant.
 */
/**
 * Ajoute une carte au booster. Renvoie l'identifiant de l'exemplaire — ce qui
 * permet d'annuler l'ajout sans relire le booster — et la nouvelle valeur.
 */
export async function addCardToBooster(
  boosterId: string,
  card: Omit<BoosterCard, 'id'>,
): Promise<{ entryId: string; value: BoosterValue | null }> {
  const booster = await db.collection<BoosterDb>('boosters').findOne({
    _id: new ObjectId(boosterId),
  }, {projection: {_id: 1, userId: 1}});
  if (!booster) {
    throw new Error('Booster not found');
  }

  const { insertedId } = await db.collection<BoosterCardDb>('booster-cards').insertOne({
    ...card,
    boosterId: booster._id,
    userId: booster.userId,
  });

  return { entryId: insertedId.toString(), value: await computeBoosterValue(boosterId) };
}

/**
 * Ajoute plusieurs cartes d'un coup (outils MCP) : une seule écriture, et la
 * valeur n'est recalculée qu'une fois, au lieu d'une fois par carte comme le
 * ferait une suite d'appels à `addCardToBooster`.
 */
export async function addCardsToBooster(
  boosterId: string,
  cards: Omit<BoosterCard, 'id'>[],
): Promise<{ entryIds: string[]; value: BoosterValue | null }> {
  const booster = await db.collection<BoosterDb>('boosters').findOne({
    _id: new ObjectId(boosterId),
  }, {projection: {_id: 1, userId: 1}});
  if (!booster) {
    throw new Error('Booster not found');
  }
  if (cards.length === 0) {
    return {entryIds: [], value: await computeBoosterValue(boosterId)};
  }

  const {insertedIds} = await db.collection<BoosterCardDb>('booster-cards').insertMany(cards.map((card) => ({
    ...card,
    boosterId: booster._id,
    userId: booster.userId,
  })));

  return {
    entryIds: Object.values(insertedIds).map((id) => id.toString()),
    value: await computeBoosterValue(boosterId),
  };
}

/** Retire plusieurs exemplaires du booster ; renvoie combien l'ont été et la nouvelle valeur. */
export async function removeCardsFromBooster(
  boosterId: string,
  entryIds: string[],
): Promise<{ removed: number; value: BoosterValue | null }> {
  const ids = entryIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const {deletedCount} = ids.length === 0 ? {deletedCount: 0} : await db.collection<BoosterCardDb>('booster-cards').deleteMany({
    boosterId: new ObjectId(boosterId),
    _id: {$in: ids},
  });
  return {removed: deletedCount, value: await computeBoosterValue(boosterId)};
}

export async function addBoosterToCollection(userId: string, boosterId: string): Promise<number> {
  const _id = new ObjectId(boosterId);
  const uid = new ObjectId(userId);

  const cards = await db.collection<BoosterCardDb>('booster-cards').find({boosterId: _id}).toArray();
  if (cards.length > 0) {
    // Les cartes d'un booster sont dans sa langue : c'est la seule chose qui la
    // dit, le catalogue n'ayant souvent que la version anglaise des cartes.
    const booster = await db.collection<BoosterDb>('boosters').findOne({_id}, {projection: {lang: 1}});
    const language = toCollectionLanguage(booster?.lang);
    await db.collection('collection-cards').insertMany(cards.map((c) => ({
      userId: uid,
      cardId: c.cardId,
      setCode: c.setCode,
      collectorNumber: c.collectorNumber,
      name: c.name,
      image: c.image,
      ...(c.foil ? {foil: true} : {}),
      ...(c.printingId ? {printingId: c.printingId} : {}),
      ...(c.printingId && c.printingName ? {printingName: c.printingName} : {}),
      ...(language ? {language} : {}),
      fromBoosterId: _id,
    })));
    queueAchievementCheck(userId, "cards");
  }

  await db.collection<BoosterDb>('boosters').updateOne({_id}, {$set: {addedToCollection: true}});
  return cards.length;
}

export async function removeBoosterFromCollection(userId: string, boosterId: string): Promise<void> {
  const _id = new ObjectId(boosterId);
  const filter = {
    userId: new ObjectId(userId),
    fromBoosterId: _id,
  };

  const removedEntries = await db
    .collection<BoosterCardDb>('collection-cards')
    .find(filter, {projection: {_id: 1}})
    .toArray();

  await db.collection<BoosterCardDb>('collection-cards').deleteMany(filter);
  await removeSellListItemsByCollectionEntryIds(removedEntries.map((entry) => entry._id));
  await db.collection<BoosterDb>('boosters').updateOne({_id}, {$set: {addedToCollection: false}});
}

/** Bilan d'un changement de variante en masse. */
export type BoosterPrintingChange = {
  /** Exemplaires modifiés (ceux déjà dans la variante demandée ne comptent pas). */
  updated: number;
  /** Exemplaires dont la carte n'a pas été tirée dans cette édition, laissés tels quels. */
  unavailable: number;
  /** Valeur du booster après le changement, recalculée s'il a modifié une carte. */
  value: BoosterValue | null;
};

/**
 * Passe toutes les cartes du booster dans une édition (`edition` absent =
 * version de base) : chacune prend **sa propre** variante dans cette édition,
 * avec son numéro (cf. `printingEdition`, `editionPrinting`) — le tirage Beta
 * de Chrome Fang pour Chrome Fang, celui de Reboot Optics pour Reboot Optics.
 * Une carte qui n'y a pas été tirée reste telle quelle. L'illustration et le
 * foil suivent la variante (cf. `changePrinting`).
 *
 * La valeur du booster est recalculée : une variante cotée à part (le tirage
 * Beta d'une carte Cyberpunk) n'a pas le prix de sa carte (cf.
 * docs/CARD_PRICES.md).
 */
export async function setBoosterCardsPrinting(boosterId: string, edition?: string, entryIds?: string[]): Promise<BoosterPrintingChange> {
  const fullBooster = await getBooster(boosterId);
  if (!fullBooster) {
    throw new Error('Booster not found');
  }
  // `entryIds` restreint le changement à quelques exemplaires (outil MCP sur
  // une seule carte) ; sans lui, tout le booster change d'édition.
  const only = entryIds ? new Set(entryIds) : undefined;
  const booster = only ? {...fullBooster, cards: fullBooster.cards.filter((card) => only.has(card.id))} : fullBooster;

  // `getBooster` a déjà relu les variantes du catalogue sur chaque carte ; il ne
  // manque que son illustration et son foil de base, relus ici.
  const gameId = new ObjectId(booster.gameId);
  const cardIds = [...new Set(booster.cards.map((card) => card.cardId).filter((id): id is string => Boolean(id)))];
  const prints = booster.cards
    .filter((card) => !card.cardId)
    .map((card) => ({setCode: card.setCode, collectorNumber: card.collectorNumber}));
  const or: Record<string, unknown>[] = [...(cardIds.length > 0 ? [{id: {$in: cardIds}}] : []), ...prints];
  const docs = or.length === 0 ? [] : await db
    .collection<{ id?: string; setCode?: string; collectorNumber?: string; image?: string; foil?: boolean; gameId: ObjectId }>('cards')
    .find({gameId, $or: or}, {projection: {_id: 0, id: 1, setCode: 1, collectorNumber: 1, image: 1, foil: 1}})
    .toArray();
  const byId = new Map(docs.filter((doc) => doc.id).map((doc) => [doc.id as string, doc]));
  const byPrint = new Map(docs.map((doc) => [printKey(doc.setCode, doc.collectorNumber), doc]));

  const operations = [];
  let unavailable = 0;
  for (const card of booster.cards) {
    const printingId = edition ? editionPrinting(card, edition)?.id : undefined;
    if (edition && !printingId) {
      unavailable += 1;
      continue;
    }

    const catalog = (card.cardId ? byId.get(card.cardId) : undefined) ?? byPrint.get(printKey(card.setCode, card.collectorNumber));
    const change = changePrinting(
      {printings: card.printings, foil: catalog?.foil, image: catalog?.image ?? card.image},
      {printingId: card.printingId, foil: card.foil},
      printingId,
    );
    if (!change) {
      unavailable += 1;
      continue;
    }
    // Une carte déjà dans l'état visé n'est ni réécrite ni comptée comme modifiée.
    if (
      (card.printingId ?? undefined) === change.printingId
      && (card.printingName ?? undefined) === change.printingName
      && (card.foil === true) === change.foil
      && (!change.image || card.image === change.image)
    ) {
      continue;
    }

    const set: Record<string, unknown> = {};
    const unset: Record<string, ''> = {};
    if (change.printingId) {
      set.printingId = change.printingId;
      if (change.printingName) {
        set.printingName = change.printingName;
      } else {
        unset.printingName = '';
      }
    } else {
      unset.printingId = '';
      unset.printingName = '';
    }
    if (change.foil) {
      set.foil = true;
    } else {
      unset.foil = '';
    }
    if (change.image) {
      set.image = change.image;
    }

    operations.push({
      updateOne: {
        filter: {_id: new ObjectId(card.id), boosterId: new ObjectId(boosterId)},
        update: {
          ...(Object.keys(set).length > 0 ? {$set: set} : {}),
          ...(Object.keys(unset).length > 0 ? {$unset: unset} : {}),
        },
      },
    });
  }

  if (operations.length === 0) {
    return {updated: 0, unavailable, value: booster.estimatedValue ?? null};
  }

  await db.collection<BoosterCardDb>('booster-cards').bulkWrite(operations);

  return {updated: operations.length, unavailable, value: await computeBoosterValue(boosterId)};
}

export async function setBoosterCardFoil(boosterId: string, entryId: string, foil: boolean): Promise<void> {
  await db.collection<BoosterCardDb>('booster-cards').updateOne(
    {_id: new ObjectId(entryId), boosterId: new ObjectId(boosterId)},
    foil ? {$set: {foil: true}} : {$unset: {foil: ""}},
  );
}

/** Retire une carte du booster et renvoie sa nouvelle valeur (cf. `addCardToBooster`). */
export async function removeCardFromBooster(boosterId: string, cardId: string): Promise<BoosterValue | null> {
  console.log('Removing card', cardId, 'from booster', boosterId);
  const booster = await db.collection<BoosterDb>('boosters').findOne({
    _id: new ObjectId(boosterId),
  }, {projection: {_id: 1}});
  if (!booster) {
    throw new Error('Booster not found');
  }

  await db.collection<BoosterCardDb>('booster-cards').deleteOne({
    boosterId: booster._id,
    _id: new ObjectId(cardId),
  });

  return computeBoosterValue(boosterId);
}

export type GroupedCard = {
  name: string;
  setCode: string;
  collectorNumber: string;
  image: string;
  quantity: number;
};

export async function getUserCards({
                                     userId,
                                     page = 0,
                                     limit = 50,
                                     gameId,
                                     setCode,
                                     cardType,
                                   }: {
  userId: string;
  page?: number;
  limit?: number;
  gameId?: string;
  setCode?: string;
  cardType?: string;
}): Promise<{ cards: GroupedCard[]; total: number }> {
  const skip = page * limit;

  const initialMatch: { setCode?: string; userId: ObjectId } = {
    userId: new ObjectId(userId),
  };
  if (setCode) {
    initialMatch.setCode = setCode;
  }

  // Agrégation pour grouper les cartes par setCode et collectorNumber
  const pipeline: Record<string, unknown>[] = [
    {
      $match: initialMatch,
    },
  ];

  const cardMatch: { "card.gameId"?: ObjectId; "card.type"?: string } = {};
  if (gameId) {
    cardMatch["card.gameId"] = new ObjectId(gameId);
  }
  if (cardType) {
    cardMatch["card.type"] = cardType;
  }
  if (gameId || cardType) {
    pipeline.push({
        $lookup: {
          from: 'cards',
          localField: "cardId",
          foreignField: "id",
          as: 'card',
        }
      },
      {
        $unwind: {
          path: "$card",
          preserveNullAndEmptyArrays: true,
        }
      },
      {
        $match: cardMatch,
      },
    )
  }

  pipeline.push({
      $group: {
        _id: {
          setCode: '$setCode',
          collectorNumber: '$collectorNumber',
        },
        name: {$first: '$name'},
        setCode: {$first: '$setCode'},
        collectorNumber: {$first: '$collectorNumber'},
        image: {$first: '$image'},
        card: { '$first': '$card' },
        quantity: {$sum: 1},
      },
    },
    {
      $sort: {
        setCode: 1,
        collectorNumber: 1,
      },
    }
  );

  // Compter le total
  const countResult = await db
    .collection<BoosterCardDb>('collection-cards')
    .aggregate([...pipeline, {$count: 'total'}])
    .toArray();

  const total = countResult.length > 0 ? countResult[0].total : 0;

  // Récupérer les cartes paginées
  const cards = await db
    .collection<BoosterCardDb>('collection-cards')
    .aggregate([
      ...pipeline,
      {$skip: skip},
      {$limit: limit},
      {
        $project: {
          _id: 0,
          name: 1,
          setCode: 1,
          collectorNumber: 1,
          image: 1,
          quantity: 1,
          card: 1,
        },
      },
    ], {
      collation: {
        locale: "en_US",
        numericOrdering: true
      }
    })
    .toArray();

  return {
    cards: cards as GroupedCard[],
    total,
  };
}


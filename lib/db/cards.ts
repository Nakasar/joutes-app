import 'server-only';

import db from "@/lib/mongodb";
import { ObjectId, type AnyBulkWriteOperation, type Document, type UpdateFilter } from "mongodb";
import { isReservedCardKey, RESERVED_CARD_KEYS, type CardSource } from "@/lib/constants/cards";
import type { CardOrientation, CardPrinting } from "@/lib/types/card";
import type { CardFilterFacet } from "@/lib/cards/search-filters";
import { planPrintingAddition, type BulkPrinting } from "@/lib/cards/bulk-printings";
import { getGameLanguages } from "@/lib/constants/card-languages";
import type { Game } from "@/lib/types/Game";
import { readCardTranslations, type CardTranslations } from "@/lib/cards/translations";
import { escapeRegex } from "@/lib/utils/regex";
import { otherPrintingsFilter, sortPrintings, type OtherPrinting, type PrintedCardKey } from "@/lib/cards/other-printings";
import { changedFields, MANUAL_FIELDS_KEY, manualFieldsToAdd } from "@/lib/cards/import-guard";

export type CardNameMatch = {
  id: string;
  name: string;
  image: string;
  setCode: string;
  collectorNumber: string;
  type?: string;
  /** Sens d'impression de la carte : une carte paysage s'affiche pivotée. */
  orientation?: CardOrientation;
  text?: string;
};

export type CardAttributeFieldType = "string" | "number" | "boolean" | "list";

export type CardAttributeField = {
  key: string;
  type: CardAttributeFieldType;
  /** Valeurs déjà utilisées, proposées en autocomplétion quand elles sont peu nombreuses. */
  suggestions?: string[];
};

/** `$type` Mongo -> type de champ du formulaire, le plus permissif l'emportant. */
function attributeFieldType(mongoTypes: string[]): CardAttributeFieldType | null {
  const types = mongoTypes.filter((type) => type !== "null" && type !== "missing");
  if (types.length === 0 || types.every((type) => type === "object")) {
    return null;
  }
  if (types.includes("array")) return "list";
  if (types.every((type) => type === "bool")) return "boolean";
  if (types.every((type) => ["int", "long", "double", "decimal"].includes(type))) return "number";
  return "string";
}

/**
 * Attributs réellement portés par les cartes d'un jeu : chaque jeu a les siens
 * (domaine et énergie sur Riftbound, arènes et coût sur Star Wars Unlimited…)
 * et rien ne les décrit en base, on les déduit donc d'un échantillon de cartes
 * plutôt que de figer une liste par jeu dans le code. Les champs communs
 * (nom, image, texte…) sont exclus : ils ont leur propre saisie.
 */
export async function getGameCardAttributeFields(gameId: ObjectId, sampleSize = 500): Promise<CardAttributeField[]> {
  const rows = await db
    .collection("cards")
    .aggregate<{ _id: string; types: string[]; count: number; values: unknown[] }>([
      { $match: { gameId } },
      { $limit: sampleSize },
      { $project: { fields: { $objectToArray: "$$ROOT" } } },
      { $unwind: "$fields" },
      { $match: { "fields.k": { $nin: [...RESERVED_CARD_KEYS] } } },
      {
        $group: {
          _id: "$fields.k",
          types: { $addToSet: { $type: "$fields.v" } },
          count: { $sum: 1 },
          values: { $addToSet: "$fields.v" },
        },
      },
      { $sort: { count: -1, _id: 1 } },
    ])
    .toArray();

  return rows.flatMap((row) => {
    const type = attributeFieldType(row.types);
    if (!type) {
      return [];
    }

    const suggestions = [
      ...new Set(
        row.values
          .flatMap((value) => (Array.isArray(value) ? value : [value]))
          .filter((value): value is string => typeof value === "string" && value.length > 0 && value.length <= 40)
      ),
    ].sort();

    return [{
      key: row._id,
      type,
      // Au-delà, il ne s'agit plus d'une liste de valeurs possibles (illustrateurs,
      // textes courts…) et l'autocomplétion n'aiderait pas.
      suggestions: suggestions.length > 0 && suggestions.length <= 40 ? suggestions : undefined,
    }];
  });
}

/**
 * Facettes de filtrage d'un jeu, tirées des attributs que portent réellement
 * ses cartes : plage pour un attribut numérique, liste de valeurs pour les
 * autres. `type` en est exclu — il a déjà son propre filtre.
 *
 * Les valeurs sont relevées sur un échantillon (comme les champs du formulaire
 * d'administration), mais les bornes numériques sont calculées sur tout le
 * catalogue : une plage qui n'irait pas jusqu'aux extrêmes rendrait des cartes
 * impossibles à atteindre.
 */
export async function getGameCardFilterFacets(gameId: ObjectId): Promise<CardFilterFacet[]> {
  const fields = (await getGameCardAttributeFields(gameId)).filter((field) => field.key !== "type");

  const numericKeys = fields.filter((field) => field.type === "number").map((field) => field.key);
  const bounds = new Map<string, { min: number; max: number }>();

  if (numericKeys.length > 0) {
    const [row] = await db
      .collection("cards")
      .aggregate<Record<string, unknown>>([
        { $match: { gameId } },
        {
          $group: {
            _id: null,
            ...Object.fromEntries(
              numericKeys.flatMap((key) => [
                [`min_${key}`, { $min: `$${key}` }],
                [`max_${key}`, { $max: `$${key}` }],
              ])
            ),
          },
        },
      ])
      .toArray();

    for (const key of numericKeys) {
      const min = row?.[`min_${key}`];
      const max = row?.[`max_${key}`];
      if (typeof min === "number" && typeof max === "number") {
        bounds.set(key, { min, max });
      }
    }
  }

  return fields.flatMap((field): CardFilterFacet[] => {
    if (field.type === "number") {
      const bound = bounds.get(field.key);
      // Sans borne exploitable, la plage n'aurait pas de curseurs : l'attribut
      // est laissé de côté plutôt que proposé vide.
      return bound && bound.min !== bound.max ? [{ key: field.key, type: "number", ...bound }] : [];
    }

    if (field.type === "boolean") {
      return [];
    }

    // `suggestions` n'est renseigné que si les valeurs sont assez peu nombreuses
    // pour faire une liste de cases à cocher.
    return field.suggestions?.length ? [{ key: field.key, type: "value", values: field.suggestions }] : [];
  });
}

export type CardAttributeValue = string | number | boolean | string[];

export type NewCard = {
  id: string;
  name: string;
  setCode: string;
  collectorNumber: string;
  lang: string;
  image?: string;
  text?: string;
  /** Carte qui n'existe qu'en foil. */
  foil?: boolean;
  printings?: CardPrinting[];
  attributes?: Record<string, CardAttributeValue>;
};

/** Une carte est identifiée par son `id` au sein d'un jeu (`SFD125`, `SOR-001`…). */
export async function cardIdExists(gameId: ObjectId, id: string): Promise<boolean> {
  const card = await db.collection("cards").findOne({ gameId, id }, { projection: { _id: 1 } });
  return card !== null;
}

/** Les champs vides ne sont pas écrits : le pilote Mongo les stockerait en `null`. */
function definedEntries(core: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(core).filter(([, value]) => value !== undefined));
}

export async function createCard(gameId: ObjectId, card: NewCard, createdBy: string): Promise<void> {
  const { attributes, ...core } = card;
  // Les champs communs priment : un attribut ne peut pas redéfinir l'identité de la carte.
  await db.collection("cards").insertOne({
    ...attributes,
    ...definedEntries(core),
    gameId,
    source: "manual" satisfies CardSource,
    createdBy,
    createdAt: new Date(),
  });
}

/**
 * Modification manuelle d'une carte : les champs communs et les attributs
 * fournis sont écrits, les attributs vidés dans le formulaire sont retirés du
 * document, et la carte est marquée comme retouchée à la main (les scripts
 * d'import écrasent les champs qu'ils connaissent mais laissent ces marqueurs).
 */
export async function updateCard(
  gameId: ObjectId,
  currentId: string,
  card: NewCard,
  { removedAttributes, editedBy }: { removedAttributes: string[]; editedBy: string }
): Promise<void> {
  const { attributes, ...core } = card;

  // Un champ commun vidé (image, texte) est retiré du document, comme un
  // attribut vidé — plutôt que stocké en `null`.
  const clearedCoreKeys = Object.entries(core)
    .filter(([, value]) => value === undefined)
    .map(([key]) => key);
  const unset = Object.fromEntries(
    [...removedAttributes.filter((key) => !isReservedCardKey(key)), ...clearedCoreKeys].map((key) => [key, ""])
  );

  // Les champs qui changent vraiment sont retenus dans `manualFields` : les
  // imports les laissent ensuite en place (lib/cards/import-guard.ts).
  const stored = await db.collection("cards").findOne({ gameId, id: currentId });
  const written = { ...attributes, ...definedEntries(core) };
  const edited = manualFieldsToAdd(stored, changedFields(stored, written, Object.keys(unset)));

  await db.collection("cards").updateOne(
    { gameId, id: currentId },
    {
      $set: {
        ...written,
        manuallyEditedAt: new Date(),
        manuallyEditedBy: editedBy,
      },
      ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
      ...(edited.length > 0 ? { $addToSet: { [MANUAL_FIELDS_KEY]: { $each: edited } } } : {}),
    }
  );
}

/**
 * Retouche d'une carte par une contribution : seuls le nom, le texte et des
 * attributs déjà présents changent ; le reste du document (variantes,
 * traductions, image) n'est pas réécrit. `null` retire le champ.
 */
export async function patchCard(
  gameId: ObjectId,
  id: string,
  patch: { name?: string; text?: string | null; attributes?: Record<string, CardAttributeValue | null> },
  editedBy: string,
  { revert = false }: { revert?: boolean } = {}
): Promise<boolean> {
  const set: Record<string, unknown> = { manuallyEditedAt: new Date(), manuallyEditedBy: editedBy };
  const unset: Record<string, ""> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.text !== undefined) {
    if (patch.text === null) unset.text = "";
    else set.text = patch.text;
  }
  for (const [key, value] of Object.entries(patch.attributes ?? {})) {
    if (isReservedCardKey(key)) continue;
    if (value === null) unset[key] = "";
    else set[key] = value;
  }
  // Les champs qui changent vraiment sont retenus pour que les imports ne
  // reviennent pas dessus (lib/cards/import-guard.ts). Une annulation remet
  // les valeurs d'avant : ses champs sont rendus à l'import plutôt que
  // verrouillés.
  const stored = await db.collection("cards").findOne({ gameId, id });
  if (!stored) return false;
  const changed = changedFields(stored, set, Object.keys(unset));
  const trackedRevert = revert && Array.isArray(stored[MANUAL_FIELDS_KEY]);
  const manualFieldsUpdate: Document =
    changed.length === 0
      ? {}
      : trackedRevert
        ? { $pull: { [MANUAL_FIELDS_KEY]: { $in: changed } } }
        : revert
          ? {} // Retouchée avant le suivi : tout reste gardé, on ne sait pas mieux.
          : { $addToSet: { [MANUAL_FIELDS_KEY]: { $each: manualFieldsToAdd(stored, changed) } } };

  const result = await db.collection("cards").updateOne(
    { gameId, id },
    {
      $set: set,
      ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
      ...manualFieldsUpdate,
    } as UpdateFilter<Document>
  );
  return result.matchedCount > 0;
}

export type GameCardSummary = {
  id: string;
  name: string;
  setCode?: string;
  collectorNumber?: string;
  lang?: string;
  image?: string;
  /** Sens d'impression de la carte : une carte paysage s'affiche pivotée. */
  orientation?: CardOrientation;
  source?: CardSource;
  manuallyEditedAt?: string;
};

export type GameCardDetail = GameCardSummary & {
  text?: string;
  foil?: boolean;
  printings?: CardPrinting[];
  translations?: CardTranslations;
  attributes: Record<string, CardAttributeValue>;
};

const CARD_SUMMARY_PROJECTION = {
  _id: 0,
  id: 1,
  name: 1,
  setCode: 1,
  collectorNumber: 1,
  lang: 1,
  image: 1,
  orientation: 1,
  source: 1,
  manuallyEditedAt: 1,
} as const;

type CardSummaryDoc = Omit<GameCardSummary, "manuallyEditedAt"> & { manuallyEditedAt?: Date };

function toSummary(doc: CardSummaryDoc): GameCardSummary {
  return { ...doc, manuallyEditedAt: doc.manuallyEditedAt?.toISOString() };
}

/** Dernières cartes ajoutées à un jeu (ordre d'insertion), pour l'écran d'administration. */
export async function getRecentGameCards(gameId: ObjectId, limit = 10): Promise<GameCardSummary[]> {
  const docs = await db
    .collection<CardSummaryDoc & { gameId: ObjectId }>("cards")
    .find({ gameId }, { projection: CARD_SUMMARY_PROJECTION })
    .sort({ _id: -1 })
    .limit(limit)
    .toArray();

  return docs.map(toSummary);
}

/** Recherche d'une carte à modifier : par identifiant, nom ou numéro de collection. */
export async function searchGameCards(gameId: ObjectId, query: string, limit = 20): Promise<GameCardSummary[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const pattern = new RegExp(escapeRegex(trimmed), "i");
  const docs = await db
    .collection<CardSummaryDoc & { gameId: ObjectId }>("cards")
    .find(
      { gameId, $or: [{ id: pattern }, { name: pattern }, { collectorNumber: trimmed }] },
      { projection: CARD_SUMMARY_PROJECTION }
    )
    .sort({ id: 1 })
    .limit(limit)
    .toArray();

  return docs.map(toSummary);
}

/**
 * Attributs de jeu portés par un document de carte : tout ce qui n'est pas un
 * champ commun. Les formes non éditables dans le formulaire (objets, tableaux
 * hétérogènes) sont ignorées et laissées telles quelles en base.
 */
function extractCardAttributes(doc: Record<string, unknown>): Record<string, CardAttributeValue> {
  const attributes: Record<string, CardAttributeValue> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (isReservedCardKey(key)) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      attributes[key] = value;
    } else if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      attributes[key] = value as string[];
    }
  }
  return attributes;
}

/** Champs communs d'un document de carte, séparés de ses attributs de jeu. */
function toCoreCard(doc: Record<string, unknown>) {
  return {
    id: doc.id as string,
    name: doc.name as string,
    setCode: doc.setCode as string | undefined,
    collectorNumber: doc.collectorNumber as string | undefined,
    lang: doc.lang as string | undefined,
    image: doc.image as string | undefined,
    text: doc.text as string | undefined,
    foil: doc.foil === true ? true : undefined,
    printings: Array.isArray(doc.printings) ? (doc.printings as CardPrinting[]) : undefined,
    translations: readCardTranslations(doc.translations),
  };
}

/** Carte complète pour l'édition : champs communs d'un côté, attributs de jeu de l'autre. */
export async function getGameCard(gameId: ObjectId, id: string): Promise<GameCardDetail | null> {
  const doc = await db.collection("cards").findOne({ gameId, id });
  if (!doc) {
    return null;
  }

  return {
    ...toCoreCard(doc),
    source: doc.source,
    manuallyEditedAt: doc.manuallyEditedAt instanceof Date ? doc.manuallyEditedAt.toISOString() : undefined,
    attributes: extractCardAttributes(doc),
  };
}

/** Nombre de cartes d'un jeu, affiché dans l'administration. */
export async function countGameCards(gameId: ObjectId): Promise<number> {
  return db.collection("cards").countDocuments({ gameId });
}

/** Carte telle qu'elle est poussée dans l'index de recherche. */
export type IndexableCard = ReturnType<typeof toCoreCard> & {
  attributes: Record<string, CardAttributeValue>;
};

/**
 * Parcourt les cartes d'un jeu par lots, pour réindexer un catalogue entier
 * sans le charger d'un bloc en mémoire. Un document sans identifiant est
 * ignoré : il n'a pas de clé primaire côté recherche, et le pousser ferait
 * échouer tout son lot.
 */
export async function* iterateGameCardsForIndexing(
  gameId: ObjectId,
  batchSize = 500
): AsyncGenerator<IndexableCard[]> {
  const cursor = db.collection("cards").find({ gameId });

  let batch: IndexableCard[] = [];
  for await (const doc of cursor) {
    if (typeof doc.id !== "string" || !doc.id) {
      continue;
    }
    batch.push({ ...toCoreCard(doc), attributes: extractCardAttributes(doc) });
    if (batch.length >= batchSize) {
      yield batch;
      batch = [];
    }
  }

  if (batch.length > 0) {
    yield batch;
  }
}

/**
 * Cartes désignées par leur identifiant, dans la forme attendue par l'index de
 * recherche. Sert à réindexer les seules cartes touchées par une modification
 * en masse, plutôt que de repousser tout le catalogue.
 */
export async function getGameCardsForIndexing(gameId: ObjectId, ids: string[]): Promise<IndexableCard[]> {
  if (ids.length === 0) {
    return [];
  }

  const docs = await db
    .collection("cards")
    .find({ gameId, id: { $in: ids } })
    .toArray();

  return docs
    .filter((doc) => typeof doc.id === "string" && doc.id)
    .map((doc) => ({ ...toCoreCard(doc), attributes: extractCardAttributes(doc) }));
}

/** Ce qu'il est advenu de chaque carte d'une modification en masse de variantes. */
export type BulkPrintingOutcome = {
  added: string[];
  replaced: string[];
  skipped: string[];
  /** La carte porte déjà le maximum de variantes. */
  limitReached: string[];
  /** Identifiants sans carte correspondante dans ce jeu. */
  notFound: string[];
};

/**
 * Ajoute une même variante d'impression à une liste de cartes.
 *
 * Chaque carte est décidée séparément par `planPrintingAddition`, puis les
 * seules cartes qui changent sont écrites en un `bulkWrite`. Les identifiants
 * introuvables sont renvoyés plutôt qu'ignorés : coller deux cents
 * identifiants dont trente sont fautifs et lire « c'est fait » serait pire que
 * l'erreur elle-même.
 */
export async function addPrintingToCards(
  gameId: ObjectId,
  ids: string[],
  printing: BulkPrinting,
  { replaceExisting, editedBy }: { replaceExisting: boolean; editedBy: string }
): Promise<BulkPrintingOutcome> {
  const outcome: BulkPrintingOutcome = {
    added: [],
    replaced: [],
    skipped: [],
    limitReached: [],
    notFound: [],
  };

  if (ids.length === 0) {
    return outcome;
  }

  const docs = await db
    .collection("cards")
    .find({ gameId, id: { $in: ids } }, { projection: { _id: 0, id: 1, printings: 1, manuallyEditedAt: 1, [MANUAL_FIELDS_KEY]: 1 } })
    .toArray();

  const byId = new Map(docs.filter((doc) => typeof doc.id === "string").map((doc) => [doc.id as string, doc]));
  const writes: AnyBulkWriteOperation[] = [];

  for (const id of ids) {
    const doc = byId.get(id);
    if (!doc) {
      outcome.notFound.push(id);
      continue;
    }

    const existing = Array.isArray(doc.printings) ? (doc.printings as CardPrinting[]) : undefined;
    const plan = planPrintingAddition(existing, printing, { replaceExisting });

    if (plan.action === "skip") {
      outcome.skipped.push(id);
      continue;
    }
    if (plan.action === "limit") {
      outcome.limitReached.push(id);
      continue;
    }

    (plan.action === "add" ? outcome.added : outcome.replaced).push(id);
    writes.push({
      updateOne: {
        filter: { gameId, id },
        // Marquée comme retouchée à la main, comme une modification par le
        // formulaire : les scripts d'import respectent ce marqueur.
        update: {
          $set: { printings: plan.printings, manuallyEditedAt: new Date(), manuallyEditedBy: editedBy },
          $addToSet: { [MANUAL_FIELDS_KEY]: { $each: manualFieldsToAdd(doc, ["printings"]) } },
        },
      },
    });
  }

  if (writes.length > 0) {
    await db.collection("cards").bulkWrite(writes, { ordered: false });
  }

  return outcome;
}

export async function getCardsByNames(gameId: ObjectId, names: string[]): Promise<CardNameMatch[]> {
  if (names.length === 0) return [];

  return db
    .collection<CardNameMatch & { gameId: ObjectId }>("cards")
    .find(
      { gameId, name: { $in: names } },
      { projection: { _id: 0, id: 1, name: 1, image: 1, setCode: 1, collectorNumber: 1, type: 1, orientation: 1, text: 1 } }
    )
    .collation({ locale: "en", strength: 2 })
    .toArray();
}

/**
 * Les autres impressions d'une carte publiées comme des cartes à part (cf.
 * lib/cards/other-printings.ts) : même nom, même type, même langue. Servi par
 * l'index `gameId_1_name_1`.
 */
export async function getOtherPrintings(gameId: ObjectId, card: PrintedCardKey): Promise<OtherPrinting[]> {
  const printings = await db
    .collection<OtherPrinting & { gameId: ObjectId }>("cards")
    .find(
      { gameId, ...otherPrintingsFilter(card) },
      {
        projection: { _id: 0, id: 1, name: 1, image: 1, setCode: 1, collectorNumber: 1, rarity: 1, variant: 1, foil: 1, orientation: 1 },
        limit: 60,
      }
    )
    .toArray();
  // Un identifiant ne compte qu'une fois, même si la base en porte deux copies.
  const unique = [...new Map(printings.map((printing) => [printing.id, printing])).values()];
  return sortPrintings(unique);
}

export async function getCardsByIds(gameId: ObjectId, ids: string[]): Promise<CardNameMatch[]> {
  if (ids.length === 0) return [];

  return db
    .collection<CardNameMatch & { gameId: ObjectId }>("cards")
    .find(
      { gameId, id: { $in: ids } },
      { projection: { _id: 0, id: 1, name: 1, image: 1, setCode: 1, collectorNumber: 1, type: 1, orientation: 1, text: 1 } }
    )
    .toArray();
}

/**
 * One representative {id, name} per distinct card name for a game (reprints
 * collapse to a single arbitrary printing) — used by the Loupe feature to
 * build a single regex matching every known card name against free text.
 */
export async function getAllCardNamesById(gameId: ObjectId): Promise<{ id: string; name: string }[]> {
  return db
    .collection("cards")
    .aggregate<{ id: string; name: string }>([
      { $match: { gameId } },
      { $group: { _id: { $toLower: "$name" }, id: { $first: "$id" }, name: { $first: "$name" } } },
      { $project: { _id: 0, id: 1, name: 1 } },
    ])
    .toArray();
}

/**
 * One representative {id, name} per distinct card name within a single set
 * (optionally narrowed to one language) — small enough to ship to the client
 * for an in-memory fuzzy index, unlike the full game card list.
 */
export async function getCardNamesBySet(
  gameId: ObjectId,
  setCode: string,
  lang?: string
): Promise<{ id: string; name: string }[]> {
  const match: { gameId: ObjectId; setCode: string; lang?: string } = { gameId, setCode };
  if (lang) {
    match.lang = lang;
  }

  return db
    .collection("cards")
    .aggregate<{ id: string; name: string }>([
      { $match: match },
      { $group: { _id: { $toLower: "$name" }, id: { $first: "$id" }, name: { $first: "$name" } } },
      { $project: { _id: 0, id: 1, name: 1 } },
    ])
    .toArray();
}

/** Carte d'une extension telle que le scanner d'un booster l'ajoute. */
export type ScannerSetCard = {
  id: string;
  name: string;
  setCode: string;
  collectorNumber: string;
  image: string;
  lang?: string;
  printings?: CardPrinting[];
  type?: string;
  rarity?: string;
  domain?: string[];
  orientation?: CardOrientation;
  /** Carte toujours imprimée en foil (épiques, rares et showcases de Riftbound). */
  foil?: boolean;
};

/**
 * Toutes les cartes d'une extension, une par numéro de collection, pour le
 * scanner d'un booster : il départage les variantes d'une même carte par leur
 * numéro, il lui faut donc chacune. La langue du booster passe avant
 * l'anglais, que le catalogue de bien des jeux est seul à avoir.
 */
export async function getScannerCardsBySet(gameId: ObjectId, setCode: string, lang?: string): Promise<ScannerSetCard[]> {
  const langs = [...new Set([lang, "en"].filter((l): l is string => Boolean(l)))];
  const docs = await db
    .collection("cards")
    .find(
      { gameId, setCode, lang: { $in: langs } },
      {
        projection: {
          _id: 0, id: 1, name: 1, setCode: 1, collectorNumber: 1, image: 1, lang: 1,
          printings: 1, type: 1, rarity: 1, domain: 1, orientation: 1, foil: 1,
        },
      }
    )
    .toArray();

  const byNumber = new Map<string, ScannerSetCard>();
  for (const doc of docs as unknown as ScannerSetCard[]) {
    const key = String(doc.collectorNumber ?? doc.id);
    const kept = byNumber.get(key);
    if (!kept || (kept.lang !== lang && doc.lang === lang)) {
      byNumber.set(key, { ...doc, collectorNumber: String(doc.collectorNumber ?? ""), image: doc.image ?? "" });
    }
  }
  return [...byNumber.values()];
}

/**
 * Looks up a card from an AI vision identification, most precise tier
 * first: a set + collector number alone pins down a single printing
 * regardless of how well the name itself was read, so it's tried before
 * falling back to an exact (case-insensitive) name match. The set code and
 * collector number are the fields the model gets wrong most often, so each
 * tier that used them is followed by a retry without them rather than
 * giving up outright.
 */
export async function findCardByAiIdentification(
  gameId: ObjectId,
  identification: {
    name?: string | null;
    setCode?: string | null;
    collectorNumber?: string | null;
    /** Langue lue sur la carte : sa fiche passe avant celles des autres langues acceptées. */
    lang?: string | null;
    /** Valeurs de `lang` acceptées (cf. `catalogLanguagesForSearch`) ; `null` pour toutes. */
    languages?: string[] | null;
  }
): Promise<{ id: string; name: string } | null> {
  const { name, setCode, collectorNumber, lang, languages } = identification;

  const collection = db.collection<{ id: string; name: string }>("cards");
  const findOptions = { projection: { _id: 0, id: 1, name: 1 }, collation: { locale: "en", strength: 2 } };

  // Une même carte peut exister en plusieurs langues au catalogue : à chaque
  // palier, la fiche dans la langue lue l'emporte sur les autres.
  const preferred = lang && (!languages || languages.includes(lang)) ? lang : null;
  const findInLanguages = async (filter: Record<string, unknown>) => {
    if (preferred) {
      const card = await collection.findOne({ ...filter, gameId, lang: preferred }, findOptions);
      if (card) return card;
    }
    const langFilter = languages ? { lang: { $in: languages } } : {};
    return collection.findOne({ ...filter, gameId, ...langFilter }, findOptions);
  };

  if (setCode && collectorNumber) {
    const card = await findInLanguages({ setCode, collectorNumber });
    if (card) return card;
  }

  if (name && setCode) {
    const card = await findInLanguages({ name, setCode });
    if (card) return card;
  }

  if (name) {
    const card = await findInLanguages({ name });
    if (card) return card;
  }

  return null;
}

/**
 * Langues proposées pour un jeu : celles réglées dans l'administration, sinon
 * celles de son catalogue (cf. `getGameLanguages`). Le catalogue n'est lu que
 * si le jeu ne déclare pas sa liste.
 */
export async function getLanguagesForGame(game: Pick<Game, "id" | "languages">): Promise<string[]> {
  if (game.languages !== undefined) {
    return getGameLanguages(game);
  }
  return getGameLanguages(game, await getCatalogLanguages(game.id));
}

/** Langues des cartes présentes au catalogue d'un jeu, triées. */
export async function getCatalogLanguages(gameId: string): Promise<string[]> {
  const values = await db.collection("cards").distinct("lang", { gameId: new ObjectId(gameId) });
  return values.filter((value): value is string => typeof value === "string" && value.length > 0).sort();
}

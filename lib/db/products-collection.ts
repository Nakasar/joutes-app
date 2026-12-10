import 'server-only';

import db from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { ownerMatch, type CollectionOwner } from "@/lib/db/collection";
import { getActiveLoansForEntries, setEntryBorrowedText } from "@/lib/db/loans";
import type { Loan } from "@/lib/types/Loan";
import { flattenContents } from "@/lib/products/contents";
import {
  contentCompletion,
  type ContentCompletion,
  type ProductCopies,
} from "@/lib/collection/product-ownership";
import { DEFAULT_PAINT_STATE, isPainted, type PaintStateKey } from "@/lib/constants/paint-states";
import type { ProductKindKey } from "@/lib/constants/product-kinds";
import { DEFAULT_BOOK_FORMAT, hasPrint, type BookConditionKey, type BookFormatKey } from "@/lib/constants/book-copies";
import { RPG_ATTRIBUTES, RPG_CATEGORIES } from "@/lib/constants/rpg-products";
import { bookCompletion, type BookCompletion } from "@/lib/collection/book-completion";
import { productProfileOf, type ProductProfile } from "@/lib/products/profile";
import { entryPatchError } from "@/lib/products/entry-fields";
import type { CollectionProductDb, CollectionProductEntry, ProductContent } from "@/lib/types/product";
import type { CollectionCurrency } from "@/lib/schemas/collection.schema";
import { productSearchFilter } from "@/lib/collection/search";
import { getGameProductEditions, getGameProductFacets, getGameProductSetCodes } from "@/lib/db/products";
import {
  CURRENT_EDITION_SCOPE,
  PRODUCT_EDITION_FIELD,
  editionFilter,
  editionInScope,
  editionOf,
  scopeOfEdition,
  type EditionScope,
} from "@/lib/constants/product-editions";
import type { CardSearchCriteria } from "@/lib/cards/search-filters";
import { parseProductQuery, productFacetMatch, type ProductFacet } from "@/lib/products/search";
import { getForSaleInfoForEntries, removeSellListItemsByCollectionEntryIds, type ForSaleInfo } from "@/lib/db/sell-lists";
import { getCommunityStats, getTracking, getUserTrackings } from "@/lib/db/product-tracking";
import {
  isAdventure,
  playLog,
  trackingKey,
  type CommunityStats,
  type PlayLog,
  type Tracking,
  type TrackingFilter,
  type TrackingStatus,
} from "@/lib/products/tracking";
import { readRange, type AnnouncedRange } from "@/lib/products/editor-info";
import { queueAchievementCheck } from "@/lib/achievements/queue";

/**
 * Collection de produits — le pendant de `lib/db/collection.ts` pour les jeux de
 * figurines.
 *
 * Deux différences de fond avec le modèle des cartes, toutes deux voulues :
 *
 *  - un exemplaire porte son `gameId`, il n'est pas retrouvé par jointure. Sans
 *    lui, un jeu sans cartes resterait invisible dans la vue d'ensemble.
 *  - la complétion ne se compte pas en « master set » / « game set » mais en
 *    références du catalogue et en figurines : les boîtes sont un moyen, la
 *    gamme de figurines est la fin.
 */

const PRODUCTS = "products";
const ENTRIES = "collection-products";

export type ProductSetCompletion = {
  setCode: string;
  productsOwned: number;
  productsTotal: number;
  unitsOwned: number;
  unitsTotal: number;
};

export type ProductCollectionStats = {
  gameId: string;
  name: string;
  slug?: string;
  icon?: string;
  color?: string;
  type: string;
  /**
   * Édition sur laquelle portent ces nombres. Absente = tout le catalogue.
   * L'écran l'affiche : une complétion qui ne compte qu'une partie du catalogue
   * doit dire laquelle.
   */
  edition?: string;
  /** Exemplaires possédés, tous produits confondus. */
  copies: number;
  productsOwned: number;
  productsTotal: number;
  /** Produits sans contenu : les figurines, ce que le joueur collectionne vraiment. */
  unitsOwned: number;
  unitsTotal: number;
  paintedCopies: number;
  /** Exemplaires susceptibles d'être peints (les feuilles), dénominateur de la peinture. */
  paintableCopies: number;
  sets: ProductSetCompletion[];
  /** Ce qu'on collectionne dans ce jeu : figurines ou livres, selon son type. */
  profile: ProductProfile;
  /**
   * Complétion en **titres** d'une gamme de jeu de rôle — la VF et la VO d'un
   * livre comptent une fois. Présente seulement pour le profil `books`.
   */
  books?: BookCompletion;
  /**
   * Carnet de jeu d'une gamme de jeu de rôle (issue #460) : aventures jouées,
   * faites jouer, temps de jeu. Seulement pour une personne, pas un groupe.
   */
  playLog?: PlayLog;
};

/** Un produit du catalogue, annoté de ce que le propriétaire en possède. */
export type ProductCollectionItem = {
  id: string;
  name: string;
  kind: ProductKindKey;
  setCode?: string;
  /** Édition du jeu à laquelle le produit appartient, quand la gamme en a. */
  edition?: string;
  /** Langue de l'impression, pour les gammes de jeu de rôle (`FR`, `EN`). */
  lang?: string;
  /** Variante d'un ouvrage (« Collector ») ; absente pour l'impression standard. */
  variant?: string;
  image?: string;
  contents: ProductContent[];
  quantity: number;
  /** Complétude du contenu, toutes provenances confondues. */
  content: ContentCompletion;
  /** Durée et joueurs annoncés par l'éditeur (#457), pour la ligne sous le titre. */
  announced?: { sessions?: AnnouncedRange; hours?: AnnouncedRange; players?: AnnouncedRange };
  /** Mon suivi du titre (#460) : la pastille de la tuile. */
  tracking?: { status: TrackingStatus; adventure: boolean; partsDone?: number; partsTotal?: number };
  /** « Sur Joutes » : membres, avis, durée constatée. */
  community?: Pick<CommunityStats, "members" | "rating" | "minutes" | "sessions">;
};

export type ProductCollectionResult = {
  items: ProductCollectionItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  setCodes: string[];
  /** Éditions du catalogue, pour peupler le filtre. Vide = ce jeu n'en a pas. */
  editions: string[];
  /** Attributs filtrables du jeu, pour la colonne de gauche et la syntaxe de la saisie. */
  facets: ProductFacet[];
  /** Absentes pour un catalogue consulté sans compte : il n'y a rien à compléter. */
  stats: ProductCollectionStats | null;
  /** Figurines ou livres : décide du gabarit des tuiles et des champs d'un exemplaire. */
  profile: ProductProfile;
};

type EntryDoc = CollectionProductDb & { _id: ObjectId };

function toEntry(doc: EntryDoc): CollectionProductEntry {
  return {
    id: doc._id.toString(),
    productId: doc.productId,
    name: doc.name,
    image: doc.image,
    kind: doc.kind,
    setCode: doc.setCode,
    paintState: doc.paintState,
    format: doc.format,
    condition: doc.condition,
    sealed: doc.sealed,
    obtainedAt: doc.obtainedAt,
    acquisitionPrice: doc.acquisitionPrice,
    acquisitionCurrency: doc.acquisitionCurrency,
    note: doc.note,
    borrowedBy: doc.borrowedBy,
    fromProductEntryId: doc.fromProductEntryId?.toString(),
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : new Date().toISOString(),
  };
}

/** Exemplaires possédés par identifiant de produit, pour un jeu. */
export async function getProductCopies(owner: CollectionOwner, gameId: ObjectId): Promise<ProductCopies> {
  const rows = await db
    .collection(ENTRIES)
    .aggregate<{ _id: string; count: number }>([
      { $match: { ...ownerMatch(owner), gameId } },
      { $group: { _id: "$productId", count: { $sum: 1 } } },
    ])
    .toArray();

  return Object.fromEntries(rows.map((row) => [row._id, row.count]));
}

/**
 * Statistiques de complétion par jeu. Contrairement à `getGamesStats`, aucun
 * `$lookup` : le `gameId` est porté par l'exemplaire.
 *
 * **Les nombres ne portent que sur une édition** — celle en cours du jeu, sauf
 * demande contraire. Une gamme qui change d'édition ne se collectionne pas en
 * repartant de zéro : compter la première édition avec la seconde ferait tomber
 * la complétion d'un joueur à jour sans qu'il ait rien perdu, et le catalogue
 * d'un jeu qui en compte trois ne serait plus complétable par personne. Un
 * écran qui veut le catalogue entier le demande, avec le périmètre `all`.
 */
export async function getProductGamesStats(
  owner: CollectionOwner,
  gameIds: ObjectId[],
  { scope = CURRENT_EDITION_SCOPE }: { scope?: EditionScope } = {}
): Promise<ProductCollectionStats[]> {
  if (gameIds.length === 0) {
    return [];
  }

  // --- Métadonnées de jeu ---
  // Lues d'abord : l'édition en cours de chaque jeu décide de ce que le
  // catalogue compte, elle ne peut pas arriver après lui.
  const gameDocs = await db
    .collection("games")
    .find(
      { _id: { $in: gameIds } },
      { projection: { name: 1, slug: 1, icon: 1, color: 1, type: 1, images: 1, currentProductEdition: 1 } }
    )
    .toArray();

  const gameMeta = new Map(
    gameDocs.map((doc) => [
      doc._id.toString(),
      {
        name: doc.name as string,
        slug: doc.slug as string | undefined,
        icon: (doc.icon ?? doc.images?.icon) as string | undefined,
        color: doc.color as string | undefined,
        type: (doc.type as string) ?? "Other",
        edition: editionInScope(scope, doc.currentProductEdition as string | undefined),
      },
    ])
  );

  const editionOfGame = (gameId: ObjectId) => gameMeta.get(gameId.toString())?.edition;
  const bookGameIds = gameIds.filter(
    (gameId) => productProfileOf(gameMeta.get(gameId.toString())?.type) === "books"
  );

  // --- Le catalogue : les dénominateurs ---
  const catalog = await db
    .collection(PRODUCTS)
    .aggregate<{
      _id: { gameId: ObjectId; setCode: string | null };
      productsTotal: number;
      unitsTotal: number;
      ids: string[];
      unitIds: string[];
    }>([
      // Un filtre par jeu plutôt qu'un `$in` global : chaque jeu a son édition
      // en cours, et la vue d'ensemble les compte tous d'une seule requête.
      { $match: { $or: gameIds.map((gameId) => ({ gameId, ...editionFilter(editionOfGame(gameId)) })) } },
      {
        $addFields: {
          isUnit: { $eq: [{ $size: { $ifNull: ["$contents", []] } }, 0] },
        },
      },
      {
        $group: {
          _id: { gameId: "$gameId", setCode: { $ifNull: ["$setCode", null] } },
          productsTotal: { $sum: 1 },
          unitsTotal: { $sum: { $cond: ["$isUnit", 1, 0] } },
          ids: { $addToSet: "$id" },
          unitIds: { $addToSet: { $cond: ["$isUnit", "$id", "$$REMOVE"] } },
        },
      },
    ])
    .toArray();

  if (catalog.length === 0) {
    return [];
  }

  // --- Ce que le propriétaire possède ---
  const owned = await db
    .collection(ENTRIES)
    .aggregate<{
      _id: { gameId: ObjectId; productId: string };
      copies: number;
      paintedCopies: number;
    }>([
      { $match: { ...ownerMatch(owner), gameId: { $in: gameIds } } },
      {
        $group: {
          _id: { gameId: "$gameId", productId: "$productId" },
          copies: { $sum: 1 },
          paintedCopies: {
            $sum: { $cond: [{ $in: ["$paintState", ["painted", "based"]] }, 1, 0] },
          },
        },
      },
    ])
    .toArray();

  // Les gammes de jeu de rôle se comptent en titres : il faut, pour chaque
  // produit, le titre qu'il imprime et sa catégorie. Leurs catalogues sont
  // petits (quelques centaines de livres), une lecture à plat suffit.
  const bookCatalog =
    bookGameIds.length > 0
      ? await db
          .collection(PRODUCTS)
          .find(
            { $or: bookGameIds.map((gameId) => ({ gameId, ...editionFilter(editionOfGame(gameId)) })) },
            {
              projection: {
                _id: 0,
                gameId: 1,
                id: 1,
                setCode: 1,
                [`attributes.${RPG_ATTRIBUTES.work}`]: 1,
                [`attributes.${RPG_ATTRIBUTES.category}`]: 1,
              },
            }
          )
          .toArray()
      : [];

  const ownedByGame = new Map<string, Map<string, { copies: number; paintedCopies: number }>>();
  for (const row of owned) {
    const gid = row._id.gameId.toString();
    const byProduct = ownedByGame.get(gid) ?? new Map();
    byProduct.set(row._id.productId, { copies: row.copies, paintedCopies: row.paintedCopies });
    ownedByGame.set(gid, byProduct);
  }

  const catalogByGame = new Map<string, typeof catalog>();
  for (const row of catalog) {
    const gid = row._id.gameId.toString();
    catalogByGame.set(gid, [...(catalogByGame.get(gid) ?? []), row]);
  }

  const results: ProductCollectionStats[] = [];

  for (const [gid, rows] of catalogByGame) {
    const ownedProducts = ownedByGame.get(gid) ?? new Map();
    const meta = gameMeta.get(gid);

    const sets: ProductSetCompletion[] = [];
    let productsOwned = 0;
    let productsTotal = 0;
    let unitsOwned = 0;
    let unitsTotal = 0;
    let copies = 0;
    let paintedCopies = 0;
    let paintableCopies = 0;

    for (const row of rows) {
      const setOwned = row.ids.filter((id) => (ownedProducts.get(id)?.copies ?? 0) > 0).length;
      const setUnitsOwned = row.unitIds.filter((id) => (ownedProducts.get(id)?.copies ?? 0) > 0).length;

      productsOwned += setOwned;
      productsTotal += row.productsTotal;
      unitsOwned += setUnitsOwned;
      unitsTotal += row.unitsTotal;

      for (const id of row.ids) {
        copies += ownedProducts.get(id)?.copies ?? 0;
      }
      // Seules les figurines se peignent : une boîte dans le dénominateur
      // plafonnerait le taux de peinture sous les 100 %, pour toujours.
      for (const id of row.unitIds) {
        const entry = ownedProducts.get(id);
        paintableCopies += entry?.copies ?? 0;
        paintedCopies += entry?.paintedCopies ?? 0;
      }

      if (row._id.setCode) {
        sets.push({
          setCode: row._id.setCode,
          productsOwned: setOwned,
          productsTotal: row.productsTotal,
          unitsOwned: setUnitsOwned,
          unitsTotal: row.unitsTotal,
        });
      }
    }

    const profile = productProfileOf(meta?.type);
    const books =
      profile === "books"
        ? bookCompletion(
            bookCatalog
              .filter((doc) => (doc.gameId as ObjectId).toString() === gid)
              .map((doc) => ({
                id: doc.id as string,
                setCode: doc.setCode as string | undefined,
                work: stringAttribute(doc.attributes, RPG_ATTRIBUTES.work),
                category: stringAttribute(doc.attributes, RPG_ATTRIBUTES.category),
              })),
            Object.fromEntries([...ownedProducts].map(([id, entry]) => [id, entry.copies]))
          )
        : undefined;

    results.push({
      gameId: gid,
      name: meta?.name ?? gid,
      slug: meta?.slug,
      icon: meta?.icon,
      color: meta?.color,
      type: meta?.type ?? "Other",
      ...(meta?.edition ? { edition: meta.edition } : {}),
      copies,
      productsOwned,
      productsTotal,
      unitsOwned,
      unitsTotal,
      paintedCopies,
      paintableCopies,
      sets: sets.sort((a, b) => a.setCode.localeCompare(b.setCode)),
      profile,
      ...(books ? { books } : {}),
    });
  }

  return results;
}

function stringAttribute(attributes: unknown, key: string): string | undefined {
  const value = (attributes as Record<string, unknown> | undefined)?.[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Profil d'un jeu, lu de son type. */
async function profileOfGame(gameId: ObjectId): Promise<ProductProfile> {
  const game = await db.collection("games").findOne({ _id: gameId }, { projection: { type: 1 } });
  return productProfileOf(game?.type as string | undefined);
}

/** Les jeux dans lesquels le propriétaire possède au moins un produit. */
export async function getOwnedProductGameIds(owner: CollectionOwner): Promise<ObjectId[]> {
  return (await db.collection(ENTRIES).distinct("gameId", ownerMatch(owner))) as ObjectId[];
}

/**
 * Catalogue paginé d'un jeu, chaque produit annoté de ce que le propriétaire en
 * possède et de la complétude de son contenu.
 *
 * La complétude est calculée sur **tout** le catalogue possédé du jeu, pas sur
 * la page : une boîte de la page 1 peut être complétée par une figurine de la
 * page 3.
 */
export async function getProductCollection({
  owner,
  gameId,
  setCode,
  kind,
  edition,
  search,
  criteria,
  facets,
  owned,
  containers,
  tracking,
  withPlayLog = false,
  page = 1,
  limit = 48,
}: {
  /** `null` pour le catalogue public : il n'y a alors ni possession ni statistiques. */
  owner: CollectionOwner | null;
  gameId: string;
  setCode?: string;
  kind?: string;
  /** Édition à montrer, déjà résolue par l'appelant (`resolveEdition`). */
  edition?: string;
  /** Saisie complète, tokens compris (`faction:Rebelles points<=8 commando`). */
  search?: string;
  /** Filtres d'attributs de la barre latérale ; ceux de la saisie s'y ajoutent. */
  criteria?: CardSearchCriteria;
  /** Facettes déjà relevées par l'appelant, qui en a eu besoin pour lire ses paramètres. */
  facets?: ProductFacet[];
  /** true = possédés seulement, false = non possédés seulement, undefined = tous */
  owned?: boolean;
  /** true = conteneurs seulement, false = figurines seulement, undefined = tous */
  containers?: boolean;
  /** Filtre « Mon suivi » (#460) : un statut, ou les titres sans suivi. Ignoré sans personne connectée. */
  tracking?: TrackingFilter;
  /**
   * Joindre le carnet de jeu aux statistiques. Il ne dépend d'aucun filtre :
   * la page de collection le demande au premier rendu et après un changement
   * de suivi, pas à chaque page ou recherche.
   */
  withPlayLog?: boolean;
  page?: number;
  limit?: number;
}): Promise<ProductCollectionResult> {
  const gameObjId = new ObjectId(gameId);

  // Le suivi est personnel : un groupe de jeu n'en a pas.
  const trackingUser = owner?.type === "user" ? owner.id : null;

  const [copies, setCodes, editionCensus, gameFacets, stats, profile, trackings] = await Promise.all([
    owner ? getProductCopies(owner, gameObjId) : Promise.resolve({} as ProductCopies),
    getGameProductSetCodes(gameObjId),
    getGameProductEditions(gameObjId),
    facets ? Promise.resolve(facets) : getGameProductFacets(gameObjId),
    // Les statistiques suivent l'édition affichée : les barres de complétion et
    // la grille qu'elles surplombent doivent compter la même chose.
    owner
      ? getProductGamesStats(owner, [gameObjId], { scope: scopeOfEdition(edition) }).then((rows) => rows[0] ?? null)
      : Promise.resolve(null),
    profileOfGame(gameObjId),
    trackingUser ? getUserTrackings(trackingUser, gameObjId) : Promise.resolve([] as Tracking[]),
  ]);
  const trackingByKey = new Map(trackings.map((row) => [row.key, row]));

  // La saisie peut porter des tokens : ils sont lus ici, et non côté navigateur,
  // pour qu'un rendu serveur et un appel d'agent filtrent comme l'écran.
  const query = parseProductQuery({ search, setCode, kind, criteria, facets: gameFacets, setCodes });

  const match: Record<string, unknown> = {
    gameId: gameObjId,
    ...editionFilter(edition),
    ...productFacetMatch(query.criteria, gameFacets),
  };
  if (query.setCode && query.setCode !== "all") match.setCode = query.setCode;
  if (query.kind && query.kind !== "all") match.kind = query.kind;

  const searchFilter = productSearchFilter(query.search);
  if (searchFilter) Object.assign(match, searchFilter);

  if (containers === true) {
    match.contents = { $exists: true, $not: { $size: 0 } };
  } else if (containers === false) {
    match.$nor = [{ contents: { $exists: true, $not: { $size: 0 } } }];
  }

  if (owner && owned !== undefined) {
    const ownedIds = Object.entries(copies)
      .filter(([, count]) => count > 0)
      .map(([id]) => id);
    match.id = owned ? { $in: ownedIds } : { $nin: ownedIds };
  }

  // « Mon suivi » : un titre suivi est désigné par son `work`, ou par
  // l'identifiant du produit quand il n'en a pas. « Sans statut » écarte les
  // titres qui ont un statut, pas ceux qui n'ont que des parties ou des notes.
  if (trackingUser && profile === "books" && tracking) {
    const keys =
      tracking === "none"
        ? trackings.filter((row) => row.status !== undefined).map((row) => row.key)
        : trackings.filter((row) => row.status === tracking).map((row) => row.key);
    const tracked = {
      $or: [{ [`attributes.${RPG_ATTRIBUTES.work}`]: { $in: keys } }, { id: { $in: keys } }],
    };
    const condition = tracking === "none" ? { $nor: [tracked] } : tracked;
    match.$and = [...((match.$and as unknown[]) ?? []), condition];
  }

  const total = await db.collection(PRODUCTS).countDocuments(match);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const docs = await db
    .collection(PRODUCTS)
    .find(match, {
      // Seule l'édition est lue : ramener tous les attributs d'un produit
      // gonflerait chaque page sans que rien ne s'en serve.
      projection: {
        _id: 0,
        id: 1,
        name: 1,
        kind: 1,
        setCode: 1,
        image: 1,
        contents: 1,
        [PRODUCT_EDITION_FIELD]: 1,
        [`attributes.${RPG_ATTRIBUTES.lang}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.variant}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.work}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.category}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.scenarios}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.sessionsMin}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.sessionsMax}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.hoursMin}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.hoursMax}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.playersMin}`]: 1,
        [`attributes.${RPG_ATTRIBUTES.playersMax}`]: 1,
      },
    })
    .sort({ setCode: 1, name: 1 })
    .skip((safePage - 1) * limit)
    .limit(limit)
    .toArray();

  const books = profile === "books";
  const keyOf = (doc: Record<string, unknown>) =>
    trackingKey(doc.id as string, doc.attributes as Record<string, unknown> | undefined);
  // « Sur Joutes » se lit pour la page entière en une requête, sans compte
  // comme connecté : c'est une information du catalogue.
  const community = books ? await getCommunityStats(gameObjId, [...new Set(docs.map(keyOf))]) : new Map();

  const items: ProductCollectionItem[] = docs.map((doc) => {
    const contents = Array.isArray(doc.contents) ? (doc.contents as ProductContent[]) : [];
    const attributes = (doc.attributes as Record<string, unknown> | undefined) ?? {};
    const key = keyOf(doc);
    const mine = trackingByKey.get(key);
    const scenarios = Array.isArray(attributes[RPG_ATTRIBUTES.scenarios])
      ? (attributes[RPG_ATTRIBUTES.scenarios] as string[])
      : [];
    const others = community.get(key) as CommunityStats | undefined;
    const announced = {
      sessions: readRange(attributes, RPG_ATTRIBUTES.sessionsMin, RPG_ATTRIBUTES.sessionsMax),
      hours: readRange(attributes, RPG_ATTRIBUTES.hoursMin, RPG_ATTRIBUTES.hoursMax),
      players: readRange(attributes, RPG_ATTRIBUTES.playersMin, RPG_ATTRIBUTES.playersMax),
    };
    return {
      id: doc.id as string,
      name: doc.name as string,
      kind: doc.kind as ProductKindKey,
      setCode: doc.setCode as string | undefined,
      edition: editionOf(doc.attributes as Record<string, unknown> | undefined),
      lang: stringAttribute(doc.attributes, RPG_ATTRIBUTES.lang),
      variant: stringAttribute(doc.attributes, RPG_ATTRIBUTES.variant),
      image: doc.image as string | undefined,
      contents,
      quantity: copies[doc.id as string] ?? 0,
      content: contentCompletion(contents, copies),
      ...(books && (announced.sessions || announced.hours || announced.players) ? { announced } : {}),
      ...(mine?.status
        ? {
            tracking: {
              status: mine.status,
              adventure: isAdventure(attributes),
              ...(scenarios.length > 0
                ? { partsDone: mine.parts.filter((part) => scenarios.includes(part)).length, partsTotal: scenarios.length }
                : {}),
            },
          }
        : {}),
      ...(others && others.members > 0
        ? {
            community: {
              members: others.members,
              ...(others.rating !== undefined ? { rating: others.rating } : {}),
              ...(others.minutes !== undefined ? { minutes: others.minutes } : {}),
              ...(others.sessions !== undefined ? { sessions: others.sessions } : {}),
            },
          }
        : {}),
    };
  });

  const withLog =
    stats && trackingUser && books && withPlayLog ? { ...stats, playLog: await getPlayLog(gameObjId, trackings) } : stats;

  return {
    items,
    total,
    page: safePage,
    limit,
    totalPages,
    setCodes,
    editions: editionCensus.editions.map((row) => row.edition),
    facets: gameFacets,
    stats: withLog,
    profile,
  };
}

/**
 * Le carnet de jeu d'une gamme : un titre par `work`, aventure si l'une de
 * ses impressions l'est. Tout le catalogue compte, quelle que soit l'édition
 * affichée : un scénario joué l'a été, qu'il soit réédité ou non.
 */
async function getPlayLog(gameId: ObjectId, trackings: Tracking[]): Promise<PlayLog> {
  // Un titre par ligne, calculé par la base : la VF et la VO d'un même
  // `work` ne remontent qu'une fois.
  const works = await db
    .collection(PRODUCTS)
    .aggregate<{ _id: string; adventure: boolean }>([
      { $match: { gameId } },
      {
        $group: {
          // La même clé que `trackingKey` : le `work` s'il est renseigné, sinon l'identifiant.
          _id: {
            $cond: [
              {
                $and: [
                  { $eq: [{ $type: `$attributes.${RPG_ATTRIBUTES.work}` }, "string"] },
                  { $gt: [{ $strLenCP: { $ifNull: [`$attributes.${RPG_ATTRIBUTES.work}`, ""] } }, 0] },
                ],
              },
              `$attributes.${RPG_ATTRIBUTES.work}`,
              "$id",
            ],
          },
          adventure: { $max: { $eq: [`$attributes.${RPG_ATTRIBUTES.category}`, RPG_CATEGORIES.adventure] } },
        },
      },
    ])
    .toArray();
  return playLog(
    works.map((row) => ({ key: row._id, adventure: row.adventure })),
    trackings
  );
}

/** Les exemplaires possédés d'un produit, du plus ancien au plus récent. */
export async function getProductEntries(
  owner: CollectionOwner,
  gameId: string,
  productId: string
): Promise<CollectionProductEntry[]> {
  const docs = await db
    .collection<EntryDoc>(ENTRIES)
    .find({ ...ownerMatch(owner), gameId: new ObjectId(gameId), productId })
    .sort({ _id: 1 })
    .toArray();

  return docs.map(toEntry);
}

/**
 * Les exemplaires apportés par un exemplaire de conteneur, groupés par produit.
 * Sert la complétude « rien n'est sorti de cette boîte-là ».
 */
export async function getBroughtCopies(
  owner: CollectionOwner,
  entryIds: ObjectId[]
): Promise<Map<string, ProductCopies>> {
  if (entryIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .collection(ENTRIES)
    .aggregate<{ _id: { from: ObjectId; productId: string }; count: number }>([
      { $match: { ...ownerMatch(owner), fromProductEntryId: { $in: entryIds } } },
      { $group: { _id: { from: "$fromProductEntryId", productId: "$productId" }, count: { $sum: 1 } } },
    ])
    .toArray();

  const byEntry = new Map<string, ProductCopies>();
  for (const row of rows) {
    const key = row._id.from.toString();
    const copies = byEntry.get(key) ?? {};
    copies[row._id.productId] = row.count;
    byEntry.set(key, copies);
  }

  return byEntry;
}

/** Une ligne de contenu, résolue et annotée de ce qu'on en possède. */
export type ResolvedContent = {
  productId: string;
  quantity: number;
  name: string;
  image?: string;
  kind: ProductKindKey;
  /** Exemplaires possédés, toutes provenances confondues. */
  owned: number;
};

/** Un exemplaire possédé, avec l'état du contenu qu'il a apporté s'il est conteneur. */
export type ProductEntryDetail = CollectionProductEntry & {
  /** Le prêt en cours de l'exemplaire, s'il est prêté par ce module (sinon seulement `borrowedBy`). */
  loan?: Pick<Loan, "id" | "borrowerName" | "borrowerUserId" | "lentAt" | "dueAt" | "note">;
  /** Son annonce, s'il est en vente. */
  forSale?: ForSaleInfo;
  box?: ContentCompletion;
  /**
   * Exemplaires encore rattachés à celui-ci, donc ce que son retrait
   * emporterait. Vaut 0 pour une feuille comme pour un conteneur dont tout a
   * été détaché — c'est le nombre que l'avertissement de suppression annonce,
   * et sa nullité est ce qui permet de ne pas avertir du tout.
   */
  attachedCopies: number;
};

export type ProductDetail = {
  /** Figurines ou livres : décide des champs que l'écran propose pour un exemplaire. */
  profile: ProductProfile;
  /**
   * Les autres impressions du même titre (VF d'une VO, VO d'une VF), pour une
   * gamme de jeu de rôle. Vide ailleurs.
   */
  /**
   * Les autres impressions du même ouvrage (`work`) : traductions et variantes.
   * La fiche les range en « Autres versions » (même langue) et « Traductions ».
   */
  translations: { id: string; name: string; lang?: string; variant?: string; barcode?: string; owned: number }[];
  id: string;
  name: string;
  kind: ProductKindKey;
  setCode?: string;
  image?: string;
  attributes: Record<string, unknown>;
  contents: ResolvedContent[];
  content: ContentCompletion;
  quantity: number;
  entries: ProductEntryDetail[];
  /** Les produits dont le contenu cite celui-ci — utile pour décider d'un achat. */
  containers: { id: string; name: string; image?: string; kind: ProductKindKey; owned: number }[];
  /** Le titre suivi (#460) : le `work` du produit, sinon son identifiant. */
  trackingKey: string;
  /** Une aventure se « joue » ; un autre livre se « lit ». */
  adventure: boolean;
  /** Mon suivi ; `null` sans suivi, absent sans compte (ou pour un groupe). */
  tracking?: Tracking | null;
  /** « Sur Joutes » ; `null` quand personne ne l'a encore joué. Gammes de jeu de rôle seulement. */
  community: CommunityStats | null;
};

/**
 * Fiche complète d'un produit : son contenu annoté, les exemplaires possédés,
 * et les boîtes qui le contiennent.
 */
export async function getProductDetail(
  /** `null` pour la fiche publique : ni exemplaires, ni suivi, seulement le catalogue et « Sur Joutes ». */
  owner: CollectionOwner | null,
  gameId: string,
  productId: string
): Promise<ProductDetail | null> {
  const gameObjId = new ObjectId(gameId);

  const product = await db.collection(PRODUCTS).findOne({ gameId: gameObjId, id: productId });
  if (!product) {
    return null;
  }

  const contents = Array.isArray(product.contents) ? (product.contents as ProductContent[]) : [];
  const work = stringAttribute(product.attributes, RPG_ATTRIBUTES.work);

  const attributes = (product.attributes as Record<string, unknown>) ?? {};
  const key = trackingKey(productId, attributes);
  const trackingUser = owner?.type === "user" ? owner.id : null;

  const [copies, entries, containerDocs, contentDocs, profile, translationDocs] = await Promise.all([
    owner ? getProductCopies(owner, gameObjId) : Promise.resolve({} as ProductCopies),
    owner
      ? db
          .collection<EntryDoc>(ENTRIES)
          .find({ ...ownerMatch(owner), gameId: gameObjId, productId })
          .sort({ _id: 1 })
          .toArray()
      : Promise.resolve([] as EntryDoc[]),
    db
      .collection(PRODUCTS)
      .find(
        { gameId: gameObjId, "contents.productId": productId },
        { projection: { _id: 0, id: 1, name: 1, image: 1, kind: 1 } }
      )
      .sort({ name: 1 })
      .toArray(),
    contents.length > 0
      ? db
          .collection(PRODUCTS)
          .find(
            { gameId: gameObjId, id: { $in: contents.map((line) => line.productId) } },
            { projection: { _id: 0, id: 1, name: 1, image: 1, kind: 1 } }
          )
          .toArray()
      : Promise.resolve([]),
    profileOfGame(gameObjId),
    work
      ? db
          .collection(PRODUCTS)
          .find(
            { gameId: gameObjId, [`attributes.${RPG_ATTRIBUTES.work}`]: work, id: { $ne: productId } },
            {
              projection: {
                _id: 0,
                id: 1,
                name: 1,
                [`attributes.${RPG_ATTRIBUTES.lang}`]: 1,
                [`attributes.${RPG_ATTRIBUTES.variant}`]: 1,
                [`attributes.${RPG_ATTRIBUTES.ean}`]: 1,
                [`attributes.${RPG_ATTRIBUTES.isbn}`]: 1,
              },
            }
          )
          .sort({ name: 1 })
          .toArray()
      : Promise.resolve([]),
  ]);

  const contentById = new Map(contentDocs.map((doc) => [doc.id as string, doc]));
  const resolvedContents: ResolvedContent[] = contents.flatMap((line) => {
    const doc = contentById.get(line.productId);
    if (!doc) return [];
    return [{
      productId: line.productId,
      quantity: line.quantity,
      name: doc.name as string,
      image: doc.image as string | undefined,
      kind: doc.kind as ProductKindKey,
      owned: copies[line.productId] ?? 0,
    }];
  });

  // Complétude par exemplaire : ce qui est encore rattaché à cette boîte-là.
  const brought =
    owner && contents.length > 0 ? await getBroughtCopies(owner, entries.map((entry) => entry._id)) : new Map();

  const entryIds = entries.map((entry) => entry._id);
  const [loans, sales] = await Promise.all([getActiveLoansForEntries(entryIds), getForSaleInfoForEntries(entryIds)]);

  const books = profile === "books";
  const [tracking, community] = await Promise.all([
    books && trackingUser ? getTracking(trackingUser, gameObjId, key) : Promise.resolve(undefined),
    books ? getCommunityStats(gameObjId, [key]).then((stats) => stats.get(key) ?? null) : Promise.resolve(null),
  ]);

  return {
    profile,
    translations: translationDocs.map((doc) => ({
      id: doc.id as string,
      name: doc.name as string,
      lang: stringAttribute(doc.attributes, RPG_ATTRIBUTES.lang),
      variant: stringAttribute(doc.attributes, RPG_ATTRIBUTES.variant),
      barcode:
        stringAttribute(doc.attributes, RPG_ATTRIBUTES.isbn) ?? stringAttribute(doc.attributes, RPG_ATTRIBUTES.ean),
      owned: copies[doc.id as string] ?? 0,
    })),
    id: product.id as string,
    name: product.name as string,
    kind: product.kind as ProductKindKey,
    setCode: product.setCode as string | undefined,
    image: product.image as string | undefined,
    attributes,
    trackingKey: key,
    adventure: isAdventure(attributes),
    ...(tracking !== undefined ? { tracking } : {}),
    community,
    contents: resolvedContents,
    content: contentCompletion(contents, copies),
    quantity: copies[productId] ?? 0,
    entries: entries.map((entry) => {
      const broughtByEntry: ProductCopies = brought.get(entry._id.toString()) ?? {};
      const loan = loans.get(entry._id.toString());
      const sale = sales.get(entry._id.toString());
      return {
        ...toEntry(entry),
        ...(loan
          ? {
              loan: {
                id: loan.id,
                borrowerName: loan.borrowerName,
                ...(loan.borrowerUserId ? { borrowerUserId: loan.borrowerUserId } : {}),
                lentAt: loan.lentAt,
                ...(loan.dueAt ? { dueAt: loan.dueAt } : {}),
                ...(loan.note ? { note: loan.note } : {}),
              },
            }
          : {}),
        ...(sale ? { forSale: sale } : {}),
        // Somme du relevé déjà en mémoire : compter les exemplaires rattachés
        // ne coûte aucune requête de plus.
        attachedCopies: Object.values(broughtByEntry).reduce((sum, count) => sum + count, 0),
        ...(contents.length > 0 ? { box: contentCompletion(contents, broughtByEntry) } : {}),
      };
    }),
    containers: containerDocs.map((doc) => ({
      id: doc.id as string,
      name: doc.name as string,
      image: doc.image as string | undefined,
      kind: doc.kind as ProductKindKey,
      owned: copies[doc.id as string] ?? 0,
    })),
  };
}

export type AddProductInput = {
  productId: string;
  addContents?: boolean;
  /** Sous-ensemble du contenu à verser ; absent = tout le contenu. */
  contents?: string[];
  paintState?: PaintStateKey;
  format?: BookFormatKey;
  condition?: BookConditionKey;
  sealed?: boolean;
  obtainedAt?: string;
  acquisitionPrice?: number;
  acquisitionCurrency?: CollectionCurrency;
  note?: string;
};

export type AddProductResult = {
  entryId: string;
  addedContents: number;
  /** Références du contenu absentes du catalogue, ignorées mais rapportées. */
  missing: string[];
};

/**
 * Ajoute un exemplaire de produit et, s'il en a un, son contenu.
 *
 * Calque de `addBoosterToCollection` (`lib/db/boosters.ts`), avec deux
 * précisions qui lui sont propres :
 *
 *  - **le conteneur est inséré avant son contenu.** Aucune session Mongo n'est
 *    ouverte (le dépôt n'en utilise nulle part, et le replica set n'est pas
 *    garanti) : un incident entre les deux écritures laisse une boîte sans
 *    contenu, que l'interface sait montrer et réparer. L'ordre inverse laisserait
 *    des figurines orphelines, impossibles à rattacher.
 *  - **le prix d'acquisition ne s'hérite pas.** Recopier le prix de la boîte sur
 *    chacune de ses figurines doublerait la valeur de la collection. La date, elle,
 *    s'hérite : tout est entré dans la collection le même jour.
 */
export async function addProductToCollection(
  owner: CollectionOwner,
  gameId: string,
  input: AddProductInput,
  addedByUserId?: string
): Promise<AddProductResult | null> {
  const result = await insertProductEntry(owner, gameId, input, addedByUserId);
  // Les succès récompensent la collection personnelle, pas celle d'un groupe.
  if (result && owner.type === "user") queueAchievementCheck(owner.id, "products");
  return result;
}

async function insertProductEntry(
  owner: CollectionOwner,
  gameId: string,
  input: AddProductInput,
  addedByUserId?: string
): Promise<AddProductResult | null> {
  const gameObjId = new ObjectId(gameId);

  const [product, profile] = await Promise.all([
    db.collection(PRODUCTS).findOne({ gameId: gameObjId, id: input.productId }),
    profileOfGame(gameObjId),
  ]);
  if (!product) {
    return null;
  }

  // Un exemplaire porte les champs de son monde, jamais ceux de l'autre : une
  // figurine n'a pas de format, un livre ne se peint pas.
  const books = profile === "books";
  const format = books ? (input.format ?? DEFAULT_BOOK_FORMAT) : undefined;
  const bookFields = books
    ? {
        format,
        ...(input.condition !== undefined && hasPrint(format) ? { condition: input.condition } : {}),
      }
    : {};

  const ownerFields = {
    ...ownerMatch(owner),
    ...(owner.type === "playGroup" && addedByUserId ? { addedByUserId: new ObjectId(addedByUserId) } : {}),
  };

  const shared = {
    ...ownerFields,
    gameId: gameObjId,
    ...(input.obtainedAt !== undefined && { obtainedAt: input.obtainedAt }),
    ...(input.sealed ? { sealed: true } : {}),
  };

  const insert = await db.collection(ENTRIES).insertOne({
    ...shared,
    productId: product.id as string,
    name: product.name as string,
    ...(product.image ? { image: product.image as string } : {}),
    kind: product.kind as ProductKindKey,
    ...(product.setCode ? { setCode: product.setCode as string } : {}),
    ...(!books && input.paintState !== undefined && { paintState: input.paintState }),
    ...bookFields,
    ...(input.acquisitionPrice !== undefined && { acquisitionPrice: input.acquisitionPrice }),
    ...(input.acquisitionCurrency !== undefined && { acquisitionCurrency: input.acquisitionCurrency }),
    ...(input.note !== undefined && { note: input.note }),
    createdAt: new Date(),
  });

  const entryId = insert.insertedId;
  const catalogContents = Array.isArray(product.contents) ? (product.contents as ProductContent[]) : [];

  if (input.addContents === false || catalogContents.length === 0) {
    return { entryId: entryId.toString(), addedContents: 0, missing: [] };
  }

  // Une boîte d'occasion arrive souvent incomplète : l'utilisateur décoche ce
  // qui manque, et seul le reste est versé.
  const kept = input.contents
    ? catalogContents.filter((line) => input.contents?.includes(line.productId))
    : catalogContents;

  const units = flattenContents(kept);
  if (units.length === 0) {
    return { entryId: entryId.toString(), addedContents: 0, missing: [] };
  }

  const contained = await db
    .collection(PRODUCTS)
    .find({ gameId: gameObjId, id: { $in: [...new Set(units)] } })
    .toArray();

  const byId = new Map(contained.map((doc) => [doc.id as string, doc]));
  const missing = [...new Set(units.filter((id) => !byId.has(id)))];

  const documents = units.flatMap((productId) => {
    const doc = byId.get(productId);
    if (!doc) return [];

    return [{
      ...shared,
      productId,
      name: doc.name as string,
      ...(doc.image ? { image: doc.image as string } : {}),
      kind: doc.kind as ProductKindKey,
      ...(doc.setCode ? { setCode: doc.setCode as string } : {}),
      // Le contenu d'une boîte d'initiation sort avec elle : même format, même état.
      ...(books ? bookFields : { paintState: input.paintState ?? DEFAULT_PAINT_STATE }),
      fromProductEntryId: entryId,
      createdAt: new Date(),
    }];
  });

  if (documents.length > 0) {
    await db.collection(ENTRIES).insertMany(documents);
  }

  return { entryId: entryId.toString(), addedContents: documents.length, missing };
}

/**
 * Retire un exemplaire, et avec lui ce qu'il a apporté. Une figurine détachée
 * ne porte plus de `fromProductEntryId` : elle survit au retrait de sa boîte.
 */
export async function removeProductEntry(
  owner: CollectionOwner,
  entryId: string
): Promise<{ removed: number } | null> {
  if (!ObjectId.isValid(entryId)) {
    return null;
  }

  const _id = new ObjectId(entryId);
  const entry = await db.collection<EntryDoc>(ENTRIES).findOne({ _id, ...ownerMatch(owner) });
  if (!entry) {
    return null;
  }

  const brought = await db
    .collection(ENTRIES)
    .find({ ...ownerMatch(owner), fromProductEntryId: _id }, { projection: { _id: 1 } })
    .toArray();

  // Défensif : les produits ne sont pas encore vendables, mais l'appel est
  // indexé et sera juste le jour où ils le deviendront.
  await removeSellListItemsByCollectionEntryIds([_id, ...brought.map((doc) => doc._id)]);

  const result = await db.collection(ENTRIES).deleteMany({
    ...ownerMatch(owner),
    $or: [{ _id }, { fromProductEntryId: _id }],
  });

  return { removed: result.deletedCount };
}

export type UpdateProductEntryInput = {
  paintState?: PaintStateKey | null;
  format?: BookFormatKey | null;
  condition?: BookConditionKey | null;
  sealed?: boolean;
  obtainedAt?: string | null;
  acquisitionPrice?: number | null;
  acquisitionCurrency?: CollectionCurrency | null;
  note?: string | null;
  borrowedBy?: string | null;
  detach?: true;
};

/**
 * Modifie un exemplaire. Un champ à `null` est retiré du document plutôt que
 * stocké tel quel, comme partout ailleurs dans la collection.
 *
 * Deux effets de bord assumés :
 *
 *  - **desceller un conteneur descelle ce qu'il a apporté.** « J'ai ouvert la
 *    boîte » vaut pour tout ce qu'elle contenait ; laisser les figurines scellées
 *    demanderait de les descellier une à une.
 *  - **détacher est à sens unique.** Il n'existe pas de rattachement : la
 *    provenance décrit d'où une figurine est sortie, pas où elle est rangée.
 */
/** Une modification d'exemplaire qui mélange les champs des deux mondes : l'API répond 400. */
export class ProductEntryPatchError extends Error {}

export async function updateProductEntry(
  owner: CollectionOwner,
  entryId: string,
  input: UpdateProductEntryInput,
  /** Qui agit : le propriétaire, ou le membre d'un groupe. Sert au prêt écrit par `borrowedBy`. */
  actorUserId: string = owner.id
): Promise<boolean> {
  // Le « prêté à » passe par les prêts (`lib/db/loans.ts`) : un texte en crée un
  // à ce nom, `null` rend l'exemplaire. Le reste de la modification suit.
  const { borrowedBy, ...rest } = input;
  let lent = false;
  if (borrowedBy !== undefined) {
    lent = await setEntryBorrowedText(owner, "product", entryId, borrowedBy, actorUserId);
    if (!lent) return false;
  }
  if (Object.keys(rest).length === 0) return lent;
  const updated = await writeProductEntry(owner, entryId, rest);
  // Une figurine qui passe à « peinte » peut faire gagner le Pinceau.
  if (updated && owner.type === "user" && input.paintState !== undefined) queueAchievementCheck(owner.id, "products");
  return updated;
}

async function writeProductEntry(
  owner: CollectionOwner,
  entryId: string,
  input: UpdateProductEntryInput
): Promise<boolean> {
  if (!ObjectId.isValid(entryId)) {
    return false;
  }

  const _id = new ObjectId(entryId);
  const entry = await db
    .collection(ENTRIES)
    .findOne({ _id, ...ownerMatch(owner) }, { projection: { gameId: 1, format: 1 } });
  if (!entry) {
    return false;
  }

  const refusal = entryPatchError(await profileOfGame(entry.gameId as ObjectId), entry.format as BookFormatKey | undefined, input);
  if (refusal) {
    throw new ProductEntryPatchError(refusal);
  }

  const set: Record<string, unknown> = {};
  const unset: Record<string, string> = {};

  const assign = (key: string, value: unknown) => {
    if (value === undefined) return;
    if (value === null) unset[key] = "";
    else set[key] = value;
  };

  assign("paintState", input.paintState);
  assign("format", input.format);
  assign("condition", input.condition);
  // Un PDF n'a pas d'état : passer un exemplaire en PDF seul efface le sien.
  if (input.format === "pdf") {
    delete set.condition;
    unset.condition = "";
  }
  assign("obtainedAt", input.obtainedAt);
  assign("acquisitionPrice", input.acquisitionPrice);
  assign("acquisitionCurrency", input.acquisitionCurrency);
  assign("note", input.note);

  // `sealed` n'est écrit que lorsqu'il vaut `true`, comme le `foil` d'une carte.
  if (input.sealed === true) set.sealed = true;
  if (input.sealed === false) unset.sealed = "";
  if (input.detach) unset.fromProductEntryId = "";

  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
    return false;
  }

  const result = await db.collection(ENTRIES).updateOne(
    { _id, ...ownerMatch(owner) },
    {
      ...(Object.keys(set).length > 0 ? { $set: set } : {}),
      ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
    }
  );

  if (result.matchedCount === 0) {
    return false;
  }

  if (input.sealed === false) {
    await db.collection(ENTRIES).updateMany(
      { ...ownerMatch(owner), fromProductEntryId: _id, sealed: true },
      { $unset: { sealed: "" } }
    );
  }

  return true;
}

/** Réexporté pour les vues, qui comptent les figurines peintes sans relire la base. */
export { isPainted };

/**
 * Retire tous les exemplaires d'un produit d'une seule collection, à condition
 * que personne d'autre n'en possède : sert à défaire la création d'un produit
 * que son auteur avait mis dans sa collection à la publication. Rend `false`
 * si un autre propriétaire en a, sans rien retirer.
 */
export async function removeSoleOwnerProductEntries(
  owner: CollectionOwner,
  gameId: ObjectId,
  productId: string
): Promise<boolean> {
  const others = await db
    .collection(ENTRIES)
    .countDocuments({ gameId, productId, $nor: [ownerMatch(owner)] }, { limit: 1 });
  if (others > 0) return false;
  const entries = await db
    .collection(ENTRIES)
    .find({ ...ownerMatch(owner), gameId, productId }, { projection: { _id: 1 } })
    .toArray();
  if (entries.length === 0) return true;
  const ids = entries.map((entry) => entry._id as ObjectId);
  await removeSellListItemsByCollectionEntryIds(ids);
  await db.collection(ENTRIES).deleteMany({ ...ownerMatch(owner), $or: [{ _id: { $in: ids } }, { fromProductEntryId: { $in: ids } }] });
  return true;
}

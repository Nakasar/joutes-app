import db from "@/lib/mongodb";
import { escapeRegex } from "@/lib/utils/regex";
import { getUserById } from "@/lib/db/users";
import { purgeStreamTarget } from "@/lib/db/stream-links";
import {
  EventSource,
  Lair,
  LairEventsRefreshFrequency,
  LairEventsRefreshReport,
  LairEventsSourceRequest,
  LairProGrant,
} from "@/lib/types/Lair";
import { ObjectId, WithId, Document, Filter } from "mongodb";

const COLLECTION_NAME = "lairs";

// Type pour les options de recherche des lairs
export type SearchLairsOptions = {
  userId?: string;
  search?: string;
  gameIds?: string[];
  nearLocation?: {
    longitude: number;
    latitude: number;
    maxDistanceMeters?: number;
  };
  page?: number;
  limit?: number;
};

// Type pour le résultat de recherche paginé
export type PaginatedLairsResult = {
  lairs: Lair[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

// Type pour un lieu dans MongoDB (avec _id)
export type LairDocument = Omit<Lair, "id"> & { _id: ObjectId };

// Convertir un document MongoDB en Lair
function toLair(doc: WithId<Document>): Lair {
  return {
    id: doc._id.toString(),
    name: doc.name,
    banner: doc.banner,
    games: doc.games || [],
    owners: doc.owners || [],
    createdBy: doc.createdBy,
    eventsSourceUrls: doc.eventsSourceUrls || [],
    eventsRefreshFrequency: doc.eventsRefreshFrequency,
    eventsSourceInstructions: doc.eventsSourceInstructions,
    location: doc.location,
    address: doc.address,
    website: doc.website,
    isPrivate: doc.isPrivate || false,
    invitationCode: doc.invitationCode,
    // `proGrant` n'est volontairement pas repris : voir `LairProGrant`. Il sort
    // par `getLairProGrant`, et seulement là.
    options: doc.options,
  };
}

// Convertir un Lair en document MongoDB (sans id)
function toDocument(lair: Omit<Lair, "id">): Omit<LairDocument, "_id"> {
  return {
    name: lair.name,
    banner: lair.banner,
    games: lair.games,
    owners: lair.owners,
    createdBy: lair.createdBy,
    eventsSourceUrls: lair.eventsSourceUrls || [],
    eventsSourceInstructions: lair.eventsSourceInstructions,
    location: lair.location,
    address: lair.address,
    website: lair.website,
    isPrivate: lair.isPrivate || false,
    invitationCode: lair.invitationCode,
    // `options` absent plutôt que `null`. Le driver écrit `null` pour une
    // valeur `undefined` — `ignoreUndefined` vaut `false` par défaut —, et un
    // lieu naît sans personnalisation : tous portaient donc `options: null`.
    // Or Mongo refuse d'écrire sous un `null` : `$set` sur
    // « options.calendar.mode » échouait par « Cannot create field 'calendar'
    // in element {options: null} », et la vue du calendrier ne s'enregistrait
    // sur aucun lieu neuf. Le champ manquant, lui, se laisse creuser.
    ...(lair.options ? { options: lair.options } : {}),
  };
}

export async function getAllLairs(userId?: string): Promise<Lair[]> {
  
  let query: Record<string, unknown> = {};
  
  if (userId) {
    // Si un utilisateur est connecté, afficher les lairs publics + les lairs privés qu'il suit
    query = {
      $or: [
        { isPrivate: { $ne: true } },
        { isPrivate: true, owners: userId },
      ]
    };
  } else {
    // Si pas d'utilisateur, afficher uniquement les lairs publics
    query = { isPrivate: { $ne: true } };
  }
  
  const lairs = await db.collection(COLLECTION_NAME).find(query).toArray();
  return lairs.map(toLair);
}

/**
 * Les lieux qui ont quelque chose à moissonner : publics, avec au moins une
 * source. C'est ce que le cron parcourt — inutile de tenter, et de compter en
 * échec, les lieux qui n'ont aucune source.
 */
export async function getLairsWithEventSources(): Promise<Lair[]> {
  const lairs = await db
    .collection(COLLECTION_NAME)
    .find({ isPrivate: { $ne: true }, "eventsSourceUrls.0": { $exists: true } })
    .toArray();

  return lairs.map(toLair);
}

/**
 * Note ce que le dernier rafraîchissement a donné.
 *
 * Écriture ciblée : le rapport n'a pas à passer par `updateLair`, qui est la
 * surface des formulaires, et ne doit surtout pas en faire partie — un
 * enregistrement des sources l'aurait réécrit.
 */
export async function setLairEventsRefreshReport(id: string, report: LairEventsRefreshReport): Promise<void> {
  await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    { $set: { eventsRefresh: report } }
  );
}

/** Les sources d'un lieu, et rien d'autre : ce que la connexion par le gérant réécrit. */
export async function setLairEventSources(id: string, sources: EventSource[]): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    { $set: { eventsSourceUrls: sources } }
  );

  return result.matchedCount > 0;
}

export async function setLairEventsRefreshFrequency(
  id: string,
  frequency: LairEventsRefreshFrequency
): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    { $set: { eventsRefreshFrequency: frequency } }
  );

  return result.matchedCount > 0;
}

/**
 * La demande d'aide d'un gérant, hors de `toLair` comme le rapport : elle
 * porte un identifiant de compte et un texte libre, qui n'ont rien à faire
 * sur `GET /api/lairs`.
 */
export async function setLairEventsSourceRequest(
  id: string,
  request: LairEventsSourceRequest | null
): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    request ? { $set: { eventsSourceRequest: request } } : { $unset: { eventsSourceRequest: "" } }
  );

  return result.matchedCount > 0;
}

export async function getLairEventsSourceRequest(id: string): Promise<LairEventsSourceRequest | null> {
  const doc = await db
    .collection(COLLECTION_NAME)
    .findOne({ _id: new ObjectId(id) }, { projection: { eventsSourceRequest: 1 } });

  return (doc?.eventsSourceRequest as LairEventsSourceRequest | undefined) ?? null;
}

/**
 * Le compte rendu du dernier rafraîchissement d'un lieu.
 *
 * Hors de `toLair`, comme l'octroi Pro : ses messages d'erreur décrivent des
 * pannes de sites tiers et n'ont rien à faire sur `GET /api/lairs`.
 */
export async function getLairEventsRefreshReport(id: string): Promise<LairEventsRefreshReport | null> {
  const doc = await db
    .collection(COLLECTION_NAME)
    .findOne({ _id: new ObjectId(id) }, { projection: { eventsRefresh: 1 } });

  return (doc?.eventsRefresh as LairEventsRefreshReport | undefined) ?? null;
}

/** Ce que la liste des lieux de l'administration montre de l'import de chaque agenda. */
export type LairAdminHealth = {
  /** Le dernier compte rendu de rafraîchissement, s'il y en a eu un. */
  refresh: LairEventsRefreshReport | null;
  /** Une demande d'aide du gérant attend une réponse. */
  helpRequested: boolean;
};

/**
 * Une lecture d'un lieu « à surveiller » : une de ses sources a échoué au
 * dernier tour, ou son gérant a demandé de l'aide et attend encore.
 */
const NEEDS_ATTENTION_FILTER: Filter<Document> = {
  $or: [{ "eventsRefresh.sources.ok": false }, { "eventsSourceRequest.status": "pending" }],
};

/**
 * L'état de l'import d'agenda de tous les lieux, en une lecture.
 *
 * Même réserve que `getLairEventsRefreshReport` : ces comptes rendus restent
 * dans l'administration.
 */
export async function getLairsAdminHealth(): Promise<Map<string, LairAdminHealth>> {
  const docs = await db
    .collection(COLLECTION_NAME)
    .find({}, { projection: { eventsRefresh: 1, eventsSourceRequest: 1 } })
    .toArray();

  return new Map(
    docs.map((doc) => [
      doc._id.toString(),
      {
        refresh: (doc.eventsRefresh as LairEventsRefreshReport | undefined) ?? null,
        helpRequested: (doc.eventsSourceRequest as LairEventsSourceRequest | undefined)?.status === "pending",
      },
    ])
  );
}

/** Le nombre de lieux dont l'agenda demande une intervention (cf. `NEEDS_ATTENTION_FILTER`). */
export async function countLairsNeedingAttention(): Promise<number> {
  return db.collection(COLLECTION_NAME).countDocuments(NEEDS_ATTENTION_FILTER);
}

/** Les lieux dont l'agenda demande une intervention, pour l'accueil de l'administration. */
export async function getLairsNeedingAttention(limit = 5): Promise<{ id: string; name: string }[]> {
  const docs = await db
    .collection(COLLECTION_NAME)
    .find(NEEDS_ATTENTION_FILTER, { projection: { name: 1 } })
    .limit(limit)
    .toArray();

  return docs.map((doc) => ({ id: doc._id.toString(), name: String(doc.name ?? "") }));
}

/**
 * Les lieux dont le nom contient la saisie, privés compris : c'est la
 * recherche de l'administration, pas celle de l'annuaire.
 */
export async function searchLairsForAdmin(term: string, limit = 5): Promise<Lair[]> {
  const trimmed = term.trim();
  if (!trimmed) {
    return [];
  }

  const pattern = escapeRegex(trimmed);
  const docs = await db
    .collection(COLLECTION_NAME)
    .find({ name: { $regex: pattern, $options: "i" } })
    .limit(limit)
    .toArray();

  return docs.map(toLair);
}

export async function searchLairs(options: SearchLairsOptions): Promise<PaginatedLairsResult> {
  const {
    userId,
    search,
    gameIds,
    nearLocation,
    page = 1,
    limit = 10,
  } = options;

  // Build the base visibility query
  let visibilityQuery: Filter<Document>;
  if (userId) {
    visibilityQuery = {
      $or: [
        { isPrivate: { $ne: true } },
        { isPrivate: true, owners: userId },
      ]
    };
  } else {
    visibilityQuery = { isPrivate: { $ne: true } };
  }

  // Build additional filters
  const filters: Filter<Document>[] = [visibilityQuery];

  // Search by name
  if (search && search.trim()) {
    filters.push({
      name: { $regex: escapeRegex(search.trim()), $options: "i" }
    });
  }

  // Filter by games
  if (gameIds && gameIds.length > 0) {
    filters.push({
      games: { $in: gameIds }
    });
  }

  // Combine all filters
  const query: Filter<Document> = filters.length > 1 ? { $and: filters } : filters[0];

  // If nearLocation is specified, use geo query
  if (nearLocation) {
    await ensureGeospatialIndex();
    
    const geoQuery: Filter<Document> = {
      $and: [
        query,
        {
          location: {
            $near: {
              $geometry: {
                type: "Point",
                coordinates: [nearLocation.longitude, nearLocation.latitude]
              },
              $maxDistance: nearLocation.maxDistanceMeters || 50000
            }
          }
        }
      ]
    };

    // For geo queries, we can't use skip/limit directly with $near in the same way
    // So we need to handle it differently
    const allLairs = await db.collection(COLLECTION_NAME).find(geoQuery).project<LairDocument>({
      eventsSourceUrls: 0,
      eventsSourceInstructions: 0,
    }).toArray();
    const total = allLairs.length;
    const skip = (page - 1) * limit;
    const paginatedLairs = allLairs.slice(skip, skip + limit);

    return {
      lairs: paginatedLairs.map(toLair),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Standard query with pagination
  const skip = (page - 1) * limit;
  
  const [lairs, total] = await Promise.all([
    db.collection(COLLECTION_NAME).find(query).skip(skip).limit(limit).project<LairDocument>({
      eventsSourceUrls: 0,
      eventsSourceInstructions: 0,
    }).toArray(),
    db.collection(COLLECTION_NAME).countDocuments(query),
  ]);

  return {
    lairs: lairs.map(toLair),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getLairById(id: string): Promise<Lair | null> {
  // Une adresse forgée (`/lairs/abc`) n'est pas un lieu : introuvable, pas une
  // erreur 500 (`new ObjectId` lève sur un identifiant mal formé).
  if (!ObjectId.isValid(id)) return null;

  const lair = await db.collection(COLLECTION_NAME).findOne({ _id: new ObjectId(id) });
  return lair ? toLair(lair) : null;
}

export async function getLairsByIds(ids: string[]): Promise<Lair[]> {
  const objectIds = ids.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
  const lairs = await db.collection(COLLECTION_NAME).find({
    _id: { $in: objectIds }
  }).toArray();
  return lairs.map(toLair);
}

export async function createLair(lair: Omit<Lair, "id">): Promise<Lair> {
  
  const doc = toDocument(lair);
  const result = await db.collection(COLLECTION_NAME).insertOne(doc);
  
  return {
    id: result.insertedId.toString(),
    ...lair,
  };
}

export async function updateLair(id: string, lair: Partial<Omit<Lair, "id">>): Promise<Lair | null> {
  
  const result = await db.collection(COLLECTION_NAME).findOneAndUpdate(
    { _id: new ObjectId(id) },
    { $set: lair },
    { returnDocument: 'after' }
  );
  
  return result ? toLair(result) : null;
}

/**
 * Vue du calendrier d'un lieu.
 *
 * Écriture sur le seul `mode`, et c'est tout l'objet de cette fonction :
 * `updateLair({ options: { calendar: { mode } } })` remplace `options` **en
 * entier**, ce que fait `$set` d'un sous-document. Changer la vue du calendrier
 * effaçait donc au passage le thème du lieu, l'ordre de ses sections, ses
 * annonces, ses liens, ses horaires et sa page « À propos ».
 *
 * Le chemin pointé qui s'imposait ici — `$set` sur « options.calendar.mode » —
 * ne marchait pourtant sur aucun lieu neuf : `toDocument` les faisait naître
 * avec `options: null`, et Mongo refuse de creuser sous un `null` (« Cannot
 * create field 'calendar' in element {options: null} »). Ces lieux-là existent
 * toujours en base, et c'est pourquoi l'écriture passe par un pipeline qui
 * **fusionne** au lieu de pointer : `$ifNull` ramène un `options` — ou un
 * `options.calendar` — nul ou absent à un objet vide, que `$mergeObjects`
 * complète. Le lieu est réparé par l'écriture même qui le règle, sans
 * migration, et ses autres réglages restent intacts.
 */
export async function setLairCalendarMode(
  id: string,
  mode: 'CALENDAR' | 'AGENDA' | 'CONFERENCE'
): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne({ _id: new ObjectId(id) }, [
    {
      $set: {
        options: {
          $mergeObjects: [
            { $ifNull: ["$options", {}] },
            {
              calendar: {
                $mergeObjects: [{ $ifNull: ["$options.calendar", {}] }, { mode }],
              },
            },
          ],
        },
      },
    },
  ]);

  return result.matchedCount > 0;
}

/**
 * Offre l'accès Pro à un lieu, ou en réécrit le motif.
 *
 * Écriture ciblée sur `proGrant` seul : passer par `updateLair` aurait exigé de
 * relire puis renvoyer le lieu, avec la fenêtre de concurrence qui va avec.
 *
 * Un octroi déjà en place est **remplacé**, non refusé : corriger un motif mal
 * saisi doit rester possible sans avoir à retirer puis rendre l'accès, ce qui
 * ferait clignoter les droits du lieu entre les deux.
 */
export async function grantProToLair({
  lairId,
  grantedBy,
  reason,
}: {
  lairId: string;
  grantedBy: string;
  reason: string;
}): Promise<LairProGrant | null> {
  // Sur un octroi déjà en place, seul le motif change : réécrire `grantedAt` et
  // `grantedBy` ferait qu'une faute de frappe corrigée six mois plus tard
  // effacerait la date et l'auteur réels — c'est-à-dire précisément la trace
  // pour laquelle ces deux champs existent.
  const existing = await getLairProGrant(lairId);
  const grant: LairProGrant = existing
    ? { ...existing, reason }
    : { grantedAt: new Date(), grantedBy, reason };

  const result = await db.collection(COLLECTION_NAME).findOneAndUpdate(
    { _id: new ObjectId(lairId) },
    { $set: { proGrant: grant } },
    { returnDocument: "after" }
  );

  return result ? grant : null;
}

/**
 * L'octroi d'un lieu, en entier — motif et auteur compris.
 *
 * **Réservé à l'écran d'administration.** Partout ailleurs, `lairHasProGrant`
 * suffit et ne divulgue rien.
 */
export async function getLairProGrant(lairId: string): Promise<LairProGrant | null> {
  const doc = await db
    .collection(COLLECTION_NAME)
    .findOne({ _id: new ObjectId(lairId) }, { projection: { proGrant: 1 } });

  return (doc?.proGrant as LairProGrant | undefined) ?? null;
}

/**
 * Ce lieu tient-il un octroi ? Un booléen, sans le motif ni son auteur.
 *
 * C'est ce que `lairHasPro` appelle : la vérification a lieu à chaque rendu de
 * page de lieu, et n'a aucun besoin de la partie confidentielle.
 */
export async function lairHasProGrant(lairId: string): Promise<boolean> {
  const doc = await db
    .collection(COLLECTION_NAME)
    .findOne({ _id: new ObjectId(lairId), proGrant: { $ne: null } }, { projection: { _id: 1 } });

  return doc !== null;
}

/** Retire l'accès offert. Le lieu peut rester Pro par son parrainage. */
export async function revokeProFromLair(
  lairId: string
): Promise<"revoked" | "not-granted" | "not-found"> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(lairId), proGrant: { $ne: null } },
    { $unset: { proGrant: "" } }
  );

  if (result.modifiedCount > 0) {
    return "revoked";
  }

  // `modifiedCount` à zéro confond deux causes très différentes : le lieu
  // n'existe pas, ou il n'avait pas d'octroi. Les distinguer coûte une lecture
  // et évite d'annoncer « ce lieu n'a pas d'accès offert » à propos d'un lieu
  // supprimé entre-temps.
  const exists = await db
    .collection(COLLECTION_NAME)
    .findOne({ _id: new ObjectId(lairId) }, { projection: { _id: 1 } });

  return exists ? "not-granted" : "not-found";
}

/**
 * Parmi les lieux demandés, ceux qui tiennent un accès Pro offert.
 *
 * En une requête : `proLairIds` s'en sert pour l'index des lieux, où une
 * lecture par lieu ferait un N+1.
 */
export async function getLairIdsWithProGrant(lairIds: string[]): Promise<Set<string>> {
  if (lairIds.length === 0) {
    return new Set();
  }

  const docs = await db
    .collection(COLLECTION_NAME)
    .find(
      { _id: { $in: lairIds.map((id) => new ObjectId(id)) }, proGrant: { $ne: null } },
      { projection: { _id: 1 } }
    )
    .toArray();

  return new Set(docs.map((doc) => doc._id.toString()));
}

export async function deleteLair(id: string): Promise<boolean> {

  const result = await db.collection(COLLECTION_NAME).deleteOne({ _id: new ObjectId(id) });

  if (result.deletedCount === 0) {
    return false;
  }

  // Le lieu disparaît, les directs qui devaient s'y annoncer aussi : une
  // destination fantôme ferait échouer une annonce sur deux sans que son
  // propriétaire comprenne pourquoi (voir `docs/STREAM_LINKING.md`).
  //
  // Au mieux, et jamais au prix de la suppression : le lieu est **déjà** parti
  // quand on arrive ici, et jeter maintenant ferait rendre un échec pour une
  // opération réussie — voire retenter une suppression sans objet. Une
  // destination restée en place est inoffensive : l'annonce la saute faute de
  // droit, et l'écran de compte l'affiche comme supprimée pour qu'on l'ôte.
  try {
    await purgeStreamTarget({ kind: "lair", id });
  } catch (error) {
    console.error(`Purge des destinations de direct du lieu ${id} impossible:`, error);
  }

  return true;
}

export async function addOwnerToLair(lairId: string, userId: string): Promise<boolean> {
  
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(lairId) },
    { $addToSet: { owners: userId } }
  );
  
  return result.modifiedCount > 0 || result.matchedCount > 0;
}

export async function removeOwnerFromLair(lairId: string, userId: string): Promise<boolean> {
  
  const result = await db.collection<LairDocument>(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(lairId) },
    { $pull: { owners: userId } }
  );
  
  return result.modifiedCount > 0;
}

// Créer l'index géospatial sur le champ location
export async function ensureGeospatialIndex(): Promise<void> {
  
  await db.collection(COLLECTION_NAME).createIndex({ location: "2dsphere" });
}

// Obtenir les IDs des lairs à proximité d'une position
export async function getLairIdsNearLocation(
  longitude: number,
  latitude: number,
  maxDistanceMeters: number = 50000, // Par défaut 50km
  viewerId?: string,
): Promise<string[]> {
  
  
  // S'assurer que l'index géospatial existe
  await ensureGeospatialIndex();
  
  // Un lieu privé ne se trouve pas en cherchant autour d'un point : seuls ses
  // propriétaires et ceux qui le suivent l'y voient.
  const viewer = viewerId ? await getUserById(viewerId) : null;
  const followed = (viewer?.lairs ?? []).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));

  const lairs = await db.collection(COLLECTION_NAME).find({
    location: {
      $near: {
        $geometry: {
          type: "Point",
          coordinates: [longitude, latitude]
        },
        $maxDistance: maxDistanceMeters
      }
    },
    $or: [
      { isPrivate: { $ne: true } },
      ...(viewerId ? [{ owners: viewerId }, { _id: { $in: followed } }] : []),
    ],
  }, { projection: { _id: 1 } }).toArray();
  
  return lairs.map(lair => lair._id.toString());
}

/**
 * Get all lairs owned by a user
 * @param userId - The user's ID
 * @returns Array of lairs owned by the user
 */
export async function getLairsOwnedByUser(userId: string): Promise<Lair[]> {
  
  const lairs = await db.collection(COLLECTION_NAME).find({ owners: userId }).toArray();
  return lairs.map(toLair);
}

/**
 * Combien de lieux **publics** ce compte a-t-il ouverts ?
 *
 * Sert le plafond de création (`MAX_PUBLIC_LAIRS_PER_OWNER`) : un compte
 * n'ouvre pas l'annuaire à la chaîne.
 *
 * Le décompte porte sur `createdBy`, et non sur `owners`. La différence n'est
 * pas cosmétique : compter les lieux **possédés** ferait payer à un gérant les
 * fiches dont l'équipe lui a confié la gestion — trois boutiques reprises, et
 * il ne peut plus déclarer la sienne. Ce que le plafond veut borner, c'est
 * l'ouverture de fiches, pas la charge de travail de quelqu'un.
 *
 * Les lieux privés n'y entrent pas — ils ne paraissent nulle part et ne coûtent
 * rien à personne — et un décompte plutôt qu'une lecture des lieux évite de
 * rapatrier des vitrines entières pour n'en garder que la taille.
 */
export async function countPublicLairsCreatedBy(userId: string): Promise<number> {
  return db.collection(COLLECTION_NAME).countDocuments({
    createdBy: userId,
    isPrivate: { $ne: true },
  });
}

/**
 * Les lieux publics qui portent déjà ce nom, à la casse et aux accents près.
 *
 * La collation de force 1 fait le gros du travail côté base — « L'ANTRE » et
 * « l'antre » y sont le même mot —, `alternate: "shifted"` écarte en plus la
 * ponctuation et les espaces. Ce que la base rend est un **candidat**, pas un
 * verdict : `findDuplicateLair` tranche ensuite sur le nom réduit et sur la
 * distance, deux enseignes homonymes à 500 km n'étant pas un doublon.
 *
 * L'index par défaut de la collection n'a pas cette collation : la requête
 * balaie donc les lieux. C'est assumé — l'annuaire compte quelques centaines
 * d'entrées, et cette lecture n'a lieu qu'à la création d'un lieu public.
 */
export async function findPublicLairsByName(name: string): Promise<Lair[]> {
  const lairs = await db
    .collection(COLLECTION_NAME)
    .find(
      { name, isPrivate: { $ne: true } },
      { collation: { locale: "fr", strength: 1, alternate: "shifted" } }
    )
    .toArray();

  return lairs.map(toLair);
}

/**
 * Get a lair by its invitation code
 * @param invitationCode - The invitation code
 * @returns The lair or null if not found
 */
export async function getLairByInvitationCode(invitationCode: string): Promise<Lair | null> {
  
  const lair = await db.collection(COLLECTION_NAME).findOne({ 
    invitationCode,
    isPrivate: true 
  });
  return lair ? toLair(lair) : null;
}

/**
 * Regenerate the invitation code for a private lair
 * @param lairId - The lair's ID
 * @param newCode - The new invitation code
 * @returns The updated lair or null if not found
 */
export async function regenerateInvitationCode(lairId: string, newCode: string): Promise<Lair | null> {
  
  const result = await db.collection(COLLECTION_NAME).findOneAndUpdate(
    { _id: new ObjectId(lairId), isPrivate: true },
    { $set: { invitationCode: newCode } },
    { returnDocument: 'after' }
  );
  
  return result ? toLair(result) : null;
}

/**
 * Les propriétaires de plusieurs lieux, et rien d'autre. Un identifiant qui
 * n'est pas un ObjectId est ignoré : un `lairId` moissonné de travers ne doit
 * pas faire tomber la lecture de tout un calendrier.
 */
export async function getLairOwnersByIds(ids: string[]): Promise<Map<string, string[]>> {
  const objectIds = [...new Set(ids)].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (objectIds.length === 0) return new Map();

  const docs = await db
    .collection(COLLECTION_NAME)
    .find({ _id: { $in: objectIds } }, { projection: { owners: 1 } })
    .toArray();
  return new Map(docs.map((doc) => [doc._id.toString(), (doc.owners as string[] | undefined) ?? []]));
}

/**
 * Efface l'ancien « À la une » (`options.featuredEventId`). Les mises en avant
 * le remplacent : dès qu'un lieu s'en sert, l'ancien choix ne doit plus
 * revenir par la bande, ni rester sans moyen de le retirer.
 */
export async function clearLegacyFeaturedEvent(lairId: string): Promise<void> {
  if (!ObjectId.isValid(lairId)) return;
  await db
    .collection(COLLECTION_NAME)
    .updateOne({ _id: new ObjectId(lairId) }, { $unset: { "options.featuredEventId": "" } });
}

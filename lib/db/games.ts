import db from "@/lib/mongodb";
import { Game } from "@/lib/types/Game";
import { ObjectId, WithId, Document } from "mongodb";

const COLLECTION_NAME = "games";

// Type pour un jeu dans MongoDB (avec _id)
export type GameDocument = Omit<Game, "id"> & { _id: ObjectId };

// Convertir un document MongoDB en Game
function toGame(doc: WithId<Document>): Game {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    icon: doc.icon,
    banner: doc.banner,
    description: doc.description,
    type: doc.type,
    featuredLairs: doc.featuredLairs || [],
    gallery: doc.gallery || [],
    color: doc.color || '#FF6900',
    accentColor: typeof doc.accentColor === "string" && doc.accentColor.length > 0 ? doc.accentColor : undefined,
    portalConfig: doc.portalConfig ?? undefined,
    note: doc.note || {},
    longDescription: doc.longDescription || "",
    images: doc.images || {},
    links: doc.links || {},
    metadata: doc.metadata || {},
    formats: doc.formats || {},
    stats: doc.stats || {
      communityRating: 0,
      popularityScore: 0,
    },
    features: doc.features || {},
    tournamentDefaults: doc.tournamentDefaults,
    deckBuilder: doc.deckBuilder,
    metaSettings: doc.metaSettings,
    currentProductEdition: doc.currentProductEdition,
    boosterTypes: doc.boosterTypes,
    // `null` pour un jeu créé sans langues : le pilote écrit ainsi un champ vide.
    languages: doc.languages ?? undefined,
  };
}

// Convertir un Game en document MongoDB (sans id)
function toDocument(game: Omit<Game, "id">): Omit<GameDocument, "_id"> {
  return {
    name: game.name,
    slug: game.slug,
    icon: game.icon,
    banner: game.banner,
    description: game.description,
    longDescription: game.longDescription,
    type: game.type,
    featuredLairs: game.featuredLairs || [],
    images: game.images,
    gallery: game.gallery,
    color: game.color,
    accentColor: game.accentColor,
    portalConfig: game.portalConfig,
    note: game.note,
    links: game.links,
    metadata: game.metadata,
    formats: game.formats,
    stats: game.stats,
    features: game.features,
    tournamentDefaults: game.tournamentDefaults,
    deckBuilder: game.deckBuilder,
    metaSettings: game.metaSettings,
    currentProductEdition: game.currentProductEdition,
    boosterTypes: game.boosterTypes,
    ...(game.languages ? { languages: game.languages } : {}),
  };
}

export async function getAllGames(): Promise<Game[]> {
  
  const games = await db.collection(COLLECTION_NAME).find({}).toArray();
  return games.map(toGame);
}

export async function getGameById(id: string): Promise<Game | null> {
  
  const game = await db.collection(COLLECTION_NAME).findOne({ _id: new ObjectId(id) });
  return game ? toGame(game) : null;
}

/**
 * De quoi nommer un jeu, y mener, et savoir ce qu'il ouvre — rien de plus.
 *
 * `features` est là parce que le menu de navigation en dépend : quand il ne
 * reste qu'un jeu à proposer, il montre ses outils, et un outil ne s'affiche
 * que si le jeu l'active (`lib/games/nav-menu.ts`). C'est une poignée de
 * booléens, cela ne trahit pas l'étroitesse du type.
 */
export type GameSummary = {
  id: string;
  name: string;
  slug: string | null;
  icon?: string;
  accentColor?: string;
  features?: Game["features"];
};

/**
 * Identité des jeux correspondant à une liste d'identifiants, rendus dans
 * l'ordre demandé.
 *
 * L'ordre compte : celui de `User.games` est celui dans lequel le joueur a
 * suivi ses jeux, quand Mongo rendrait les documents dans le sien. Les
 * identifiants inconnus ou mal formés sont ignorés plutôt que de faire échouer
 * la lecture — un jeu supprimé peut rester inscrit dans la liste d'un
 * utilisateur.
 *
 * Volontairement étroit : les appelants sont des menus et des listes, et un
 * `Game` entier traîne descriptions, galerie et métadonnées derrière lui. Pour
 * le jeu complet, voir `getGameById`.
 */
export async function getGameSummariesByIds(ids: string[]): Promise<GameSummary[]> {
  // `ObjectId.isValid` accepte aussi bien l'hexadécimal en majuscules que les
  // chaînes de douze caractères, dont la forme canonique ne ressemble pas à la
  // saisie. Comparer la saisie à ce que rend Mongo laisserait donc échapper des
  // jeux bel et bien trouvés : la correspondance se fait des deux côtés sur
  // l'`ObjectId`.
  const objectIds = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (objectIds.length === 0) return [];

  const found = await db
    .collection(COLLECTION_NAME)
    .find({ _id: { $in: objectIds } }, { projection: { name: 1, slug: 1, icon: 1, accentColor: 1, features: 1 } })
    .toArray();

  const byId = new Map<string, GameSummary>(
    found.map((doc) => [
      doc._id.toString(),
      {
        id: doc._id.toString(),
        name: doc.name,
        slug: doc.slug ?? null,
        ...(doc.icon ? { icon: doc.icon } : {}),
        ...(doc.accentColor ? { accentColor: doc.accentColor } : {}),
        ...(doc.features ? { features: doc.features } : {}),
      },
    ])
  );

  return objectIds
    .map((objectId) => byId.get(objectId.toString()))
    .filter((game): game is GameSummary => game !== undefined);
}

export async function getGameBySlugOrId(slugOrId: string): Promise<Game | null> {
  // Try to find by slug first
  let game = await db.collection(COLLECTION_NAME).findOne({ slug: slugOrId });

  // If not found and slugOrId is a valid ObjectId, try by ID
  if (!game && ObjectId.isValid(slugOrId)) {
    game = await db.collection(COLLECTION_NAME).findOne({ _id: new ObjectId(slugOrId) });
  }

  return game ? toGame(game) : null;
}

export async function createGame(game: Omit<Game, "id">): Promise<Game> {
  
  const doc = toDocument(game);
  const result = await db.collection(COLLECTION_NAME).insertOne(doc);
  
  return {
    id: result.insertedId.toString(),
    ...game,
  };
}

export async function updateGame(id: string, game: Partial<Omit<Game, "id">>): Promise<boolean> {
  
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    { $set: game }
  );
  
  return result.modifiedCount > 0;
}

/**
 * Réglages de tournoi d'un jeu. `null` retire le champ du document plutôt que
 * d'y laisser un objet vide : « aucun réglage » et « des réglages tous égaux au
 * format livré » sont le même état, et le jeu se dirait réglé sans l'être —
 * sans plus aucun moyen de revenir en arrière depuis le formulaire.
 *
 * Rend vrai dès que le jeu existe : réenregistrer les mêmes valeurs ne modifie
 * aucun document, et ce n'est pas un échec.
 */
export async function setGameTournamentDefaults(
  id: string,
  defaults: Game["tournamentDefaults"] | null
): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    defaults === null
      ? { $unset: { tournamentDefaults: "" } }
      : { $set: { tournamentDefaults: defaults } }
  );

  return result.matchedCount > 0;
}

/**
 * Réglages du deck builder d'un jeu. Même contrat que les réglages de tournoi
 * au-dessus, et pour la même raison : `null` retire le champ plutôt que d'y
 * laisser une liste de zones vide, qui se lirait « ce jeu n'a aucune zone » là
 * où l'on veut dire « ce jeu suit les zones livrées ».
 *
 * Rend vrai dès que le jeu existe : réenregistrer les mêmes valeurs ne modifie
 * aucun document, et ce n'est pas un échec.
 */
export async function setGameDeckBuilder(
  id: string,
  deckBuilder: Game["deckBuilder"] | null
): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    deckBuilder === null
      ? { $unset: { deckBuilder: "" } }
      : { $set: { deckBuilder } }
  );

  return result.matchedCount > 0;
}

/**
 * Réglages des statistiques de la méta d'un jeu (`lib/meta/settings.ts`).
 * `null` retire le champ : le jeu revient aux valeurs par défaut.
 */
export async function setGameMetaSettings(
  id: string,
  metaSettings: Game["metaSettings"] | null
): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    metaSettings === null ? { $unset: { metaSettings: "" } } : { $set: { metaSettings } }
  );

  return result.matchedCount > 0;
}

/**
 * Types de boosters d'un jeu.
 *
 * `null` retire le champ : le jeu revient alors à la liste livrée avec la
 * plateforme. Une liste vide, elle, est gardée — elle veut dire « seulement
 * Autre », ce qui n'est pas la même chose.
 */
export async function setGameBoosterTypes(
  id: string,
  boosterTypes: Game["boosterTypes"] | null
): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    boosterTypes === null
      ? { $unset: { boosterTypes: "" } }
      : { $set: { boosterTypes } }
  );

  return result.matchedCount > 0;
}

/**
 * Langues d'un jeu ; `null` le rend aux langues de son catalogue.
 */
export async function setGameLanguages(id: string, languages: Game["languages"] | null): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    languages === null ? { $unset: { languages: "" } } : { $set: { languages } }
  );

  return result.matchedCount > 0;
}

/**
 * Édition en cours d'un jeu — celle que les catalogues montrent par défaut.
 *
 * `null` retire le champ plutôt que d'écrire une chaîne vide : « aucune édition
 * en cours » veut dire « ce jeu n'a pas d'éditions », et les filtres le lisent
 * par vérité. Rend vrai dès que le jeu existe : réenregistrer la même valeur ne
 * modifie aucun document, et ce n'est pas un échec.
 */
export async function setCurrentProductEdition(id: string, edition: string | null): Promise<boolean> {
  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    edition === null
      ? { $unset: { currentProductEdition: "" } }
      : { $set: { currentProductEdition: edition } }
  );

  return result.matchedCount > 0;
}

/**
 * Le site de l'éditeur et ses réseaux.
 *
 * Une **fusion**, pas un remplacement : les clés absentes du formulaire — un
 * réseau posé à la main en base, un champ ajouté depuis — ne sont pas
 * effacées, et une clé reçue à `undefined` est retirée du document plutôt que
 * d'y laisser une chaîne vide. Sans ce dernier point, `readGameLinks` verrait
 * un lien là où l'administration vient d'en retirer un.
 *
 * Rend vrai dès que le jeu existe : réenregistrer les mêmes valeurs ne modifie
 * aucun document, et ce n'est pas un échec.
 */
export async function setGameLinks(
  id: string,
  links: Record<string, string | undefined>
): Promise<boolean> {
  const set: Record<string, string> = {};
  const unset: Record<string, ""> = {};

  for (const [key, value] of Object.entries(links)) {
    if (value === undefined) {
      unset[`links.${key}`] = "";
    } else {
      set[`links.${key}`] = value;
    }
  }

  // Mongo refuse une mise à jour vide. Le cas se présente pour un formulaire
  // qui n'envoie aucune clé ; il vaut « rien à changer », pas une erreur.
  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
    const game = await db.collection(COLLECTION_NAME).findOne({ _id: new ObjectId(id) });
    return game !== null;
  }

  const result = await db.collection(COLLECTION_NAME).updateOne(
    { _id: new ObjectId(id) },
    {
      ...(Object.keys(set).length > 0 ? { $set: set } : {}),
      ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
    }
  );

  return result.matchedCount > 0;
}

export async function deleteGame(id: string): Promise<boolean> {
  
  const result = await db.collection(COLLECTION_NAME).deleteOne({ _id: new ObjectId(id) });
  return result.deletedCount > 0;
}

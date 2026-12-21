import type { IndexDefinition } from "./ensure";

/**
 * Les index dont le code dépend, longtemps créés par les modules eux-mêmes à
 * leur chargement : une dizaine d'ordres envoyés à la base à chaque démarrage
 * d'une fonction, pour des index qui existent déjà.
 *
 * Beaucoup sont uniques, et ce n'est pas un détail : c'est leur refus (E11000)
 * qui départage deux écritures simultanées. Sur une base neuve, `npm run
 * indexes` passe donc avant la mise en service.
 *
 * Quelques écritures rares vérifient encore elles-mêmes le leur, et refusent
 * d'écrire sans lui (`game-exports`, `reports`, `collection-values`,
 * `card-price-imports`).
 */
export const GUARANTEE_INDEXES: IndexDefinition[] = [
  {
    collection: "settings",
    keys: { key: 1 },
    options: { unique: true },
    why: "Un réglage par clé : deux enregistrements concurrents ne laissent pas deux documents (`lib/db/app-settings.ts`)",
  },
  {
    collection: "subscriptions",
    keys: { userId: 1 },
    options: { unique: true },
    why: "Un abonnement par compte, lu à chaque calcul de droits",
  },
  {
    collection: "subscriptions",
    keys: { providerUserId: 1 },
    options: { unique: true, partialFilterExpression: { providerUserId: { $type: "string" } } },
    why: "Un compte Patreon ne se rattache qu'à un seul compte Joutes",
  },
  {
    collection: "subscriptions",
    keys: { "seats.lairId": 1 },
    options: { unique: true, partialFilterExpression: { "seats.lairId": { $exists: true } } },
    why: "Un lieu n'est parrainé que par un seul abonnement",
  },
  {
    collection: "subscription_events",
    keys: { provider: 1, payloadHash: 1 },
    options: { unique: true },
    why: "Une livraison Patreon n'est traitée qu'une fois",
  },
  {
    collection: "subscription_events",
    keys: { providerUserId: 1, receivedAt: -1 },
    why: "Le journal d'un abonné, du plus récent au plus ancien",
  },
  {
    collection: "subscription_events",
    keys: { receivedAt: 1 },
    options: { expireAfterSeconds: 90 * 24 * 60 * 60 },
    why: "Le journal se purge seul : il sert à enquêter sur des faits récents",
  },
  {
    collection: "trades",
    keys: { code: 1 },
    options: { unique: true },
    why: "Un code d'échange ne désigne qu'un échange",
  },
  {
    collection: "trades",
    keys: { "sides.userId": 1, updatedAt: -1 },
    why: "Mes échanges, le dernier touché en tête",
  },
  {
    collection: "posters",
    keys: { userId: 1, name: 1 },
    options: { unique: true },
    why: "Un nom d'affiche par compte : c'est par lui qu'on retrouve la sienne",
  },
  {
    collection: "posters",
    keys: { userId: 1, updatedAt: -1 },
    why: "Mes affiches, la dernière touchée en tête",
  },
  {
    collection: "quiz-scores",
    keys: { userId: 1, quizId: 1, blockId: 1 },
    options: { unique: true },
    why: "Un score par section de quiz et par joueur ; l'upsert retombe sur le document existant",
  },
  {
    collection: "wishlists",
    keys: { ownerType: 1, ownerId: 1, name: 1 },
    options: { unique: true },
    why: "Un nom de liste par propriétaire ; sert aussi « mes listes »",
  },
  {
    collection: "wishlists",
    keys: { ownerType: 1, ownerId: 1 },
    options: { unique: true, partialFilterExpression: { isDefault: true } },
    why: "Au plus une liste par défaut par propriétaire",
  },
  {
    collection: "wishlist-items",
    keys: { wishlistId: 1, gameId: 1 },
    why: "Les cartes d'une liste pour un jeu",
  },
  {
    collection: "reports",
    keys: { contentType: 1, contentId: 1, reportedBy: 1 },
    options: { unique: true },
    why: "Une personne ne signale un contenu qu'une fois",
  },
  {
    collection: "reports",
    keys: { status: 1, createdAt: -1 },
    why: "La file de modération",
  },
  {
    collection: "collection-values",
    keys: { userId: 1, gameId: 1 },
    options: { unique: true, partialFilterExpression: { userId: { $exists: true } }, name: "userId_gameId_unique" },
    why: "Une valeur de collection par joueur et par jeu",
  },
  {
    collection: "collection-values",
    keys: { playGroupId: 1, gameId: 1 },
    options: { unique: true, partialFilterExpression: { playGroupId: { $exists: true } }, name: "playGroupId_gameId_unique" },
    why: "Une valeur de collection par groupe et par jeu",
  },
  {
    collection: "card-price-imports",
    keys: { gameId: 1, source: 1 },
    options: { unique: true, name: "gameId_source_unique" },
    why: "Un seul bilan d'import par jeu et place de marché",
  },
  {
    collection: "game-export-locks",
    keys: { gameId: 1 },
    options: { unique: true },
    why: "Rend atomique la prise du verrou d'export d'un jeu",
  },
  {
    collection: "tournament-rounds",
    keys: { phaseId: 1, number: 1 },
    options: { unique: true },
    why: "Deux créations de ronde concurrentes ne donnent pas deux fois le même numéro (`createNextRound`)",
  },
  {
    collection: "tournament-puzzle-results",
    keys: { phaseId: 1, playerId: 1 },
    options: { unique: true },
    why: "Un temps de puzzle par joueur et par phase",
  },
  {
    collection: "tournament-puzzle-seats",
    keys: { phaseId: 1, playerId: 1 },
    options: { unique: true },
    why: "Un joueur n'a qu'une table",
  },
  {
    collection: "tournament-puzzle-seats",
    keys: { phaseId: 1, tableNumber: 1 },
    options: { unique: true },
    why: "Une table n'a qu'un joueur, même sur deux demandes concurrentes",
  },
  {
    collection: "tournaments",
    keys: { joinCode: 1 },
    options: {
      unique: true,
      partialFilterExpression: { joinCode: { $exists: true }, status: { $in: ["draft", "in-progress"] } },
    },
    why: "Un code de participation ne sert qu'à un tournoi non terminé",
  },
  {
    collection: "tournaments",
    keys: { liveCode: 1 },
    options: {
      unique: true,
      partialFilterExpression: { liveCode: { $exists: true }, status: { $in: ["draft", "in-progress"] } },
    },
    why: "Un code d'écran de salle ne sert qu'à un tournoi non terminé",
  },
];

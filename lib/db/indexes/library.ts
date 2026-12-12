import type { IndexDefinition } from "./ensure";

/**
 * La librairie de ressources partagées (`lib/db/library-*.ts`).
 *
 * Les index uniques le sont dès la création : ces collections naissent vides
 * avec eux, aucun doublon ne peut les faire refuser.
 */
export const LIBRARY_INDEXES: IndexDefinition[] = [
  {
    collection: "library-resources",
    keys: { visibility: 1, status: 1, "stats.favorites": -1, publishedAt: -1, _id: -1 },
    why: "La librairie publique, triée par popularité (clés exactes du tri de searchResources)",
  },
  {
    collection: "library-resources",
    keys: { visibility: 1, status: 1, publishedAt: -1, _id: -1 },
    why: "La librairie publique, triée par date",
  },
  {
    collection: "library-resources",
    keys: { visibility: 1, status: 1, "stats.score": -1, "stats.reviewCount": -1, _id: -1 },
    why: "La librairie publique, triée par note",
  },
  {
    collection: "library-resources",
    keys: { gameId: 1, visibility: 1, status: 1, kind: 1 },
    why: "La librairie filtrée par jeu et par type",
  },
  {
    collection: "library-resources",
    keys: { productIds: 1 },
    why: "Les ressources d'un produit du catalogue (fiche produit)",
  },
  {
    collection: "library-resources",
    keys: { works: 1 },
    why: "Les ressources d'un titre, VF et VO confondues",
  },
  {
    collection: "library-resources",
    keys: { legacyContentId: 1 },
    options: { unique: true, sparse: true },
    why: "Les anciens articles du profil devenus Guides : leur adresse y mène encore",
  },
  {
    collection: "library-resources",
    keys: { authorId: 1, updatedAt: -1 },
    why: "Mes ressources, et l'espace occupé par un compte",
  },
  {
    collection: "library-resources",
    keys: { playGroupId: 1, status: 1 },
    options: { partialFilterExpression: { visibility: "group" } },
    why: "Les ressources réservées aux groupes d'une personne",
  },
  {
    collection: "library-resources",
    keys: { status: 1, updatedAt: 1 },
    options: { partialFilterExpression: { status: "pending" } },
    why: "La file de relecture des modérateurs",
  },
  {
    collection: "library-favorites",
    keys: { resourceId: 1, userId: 1 },
    options: { unique: true },
    why: "Un favori par membre et par ressource",
  },
  {
    collection: "library-favorites",
    keys: { userId: 1, createdAt: -1 },
    why: "Mes favoris",
  },
  {
    collection: "library-reviews",
    keys: { resourceId: 1, userId: 1 },
    options: { unique: true },
    why: "Un avis par membre et par ressource",
  },
  {
    collection: "library-reviews",
    keys: { resourceId: 1, updatedAt: -1 },
    why: "Les avis d'une ressource, les plus récents d'abord",
  },
  {
    collection: "library-downloads",
    keys: { resourceId: 1, userId: 1 },
    options: { unique: true },
    why: "Un téléchargement compté par membre et par ressource",
  },
  {
    collection: "library-collections",
    keys: { ownerId: 1, updatedAt: -1 },
    why: "Mes collections",
  },
  {
    collection: "library-collections",
    keys: { visibility: 1, gameId: 1, followers: -1 },
    why: "Les collections publiques, par jeu et par nombre d'abonnés",
  },
  {
    collection: "library-collections",
    keys: { "items.id": 1 },
    why: "Retirer une ressource supprimée de toutes les collections",
  },
  {
    collection: "library-collection-follows",
    keys: { collectionId: 1, userId: 1 },
    options: { unique: true },
    why: "Un abonnement par membre et par collection",
  },
  {
    collection: "library-collection-follows",
    keys: { userId: 1, createdAt: -1 },
    why: "Les collections que je suis",
  },
];

import type { IndexDefinition } from "./ensure";

/**
 * Les propositions de contribution, leurs avis et le journal des contributeurs
 * (`lib/db/contribution-proposals.ts`). Les listes se lisent par curseur sur
 * (date de dépôt, identifiant) : c'est la fin de chaque index de liste.
 */
export const CONTRIBUTION_INDEXES: IndexDefinition[] = [
  {
    collection: "contributionProposals",
    keys: { authorId: 1, createdAt: -1, _id: -1 },
    why: "Mes contributions : les propositions d'un joueur, plus récentes d'abord, et leurs comptes par statut",
  },
  {
    collection: "contributionProposals",
    keys: { status: 1, createdAt: 1, _id: 1 },
    why: "La file de relecture et l'onglet admin : les propositions d'un statut, par date de dépôt",
  },
  {
    collection: "contributionProposals",
    keys: { status: 1, gameId: 1, createdAt: 1, _id: 1 },
    why: "Les mêmes files filtrées par jeu, et leurs compteurs",
  },
  {
    collection: "contributionProposals",
    keys: { gameId: 1, "target.productId": 1, status: 1 },
    why: "Les propositions ouvertes sur une fiche (un champ à la fois) et la retouche rapprochée à 0 point",
  },
  {
    collection: "contributionProposals",
    keys: { gameId: 1, "target.cardId": 1, status: 1 },
    why: "Les propositions ouvertes sur une carte (correction, traduction) et la retouche rapprochée à 0 point",
  },
  {
    collection: "contributionProposals",
    keys: { authorId: 1, status: 1, decidedAt: -1 },
    why: "La confiance : les 20 dernières décisions d'un auteur et ses refus des 30 derniers jours",
  },
  {
    collection: "contributionProposals",
    keys: { status: 1, "decision.dueAt": 1 },
    why: "Les demandes de modifications dont le délai est passé, refusées d'elles-mêmes",
  },
  {
    collection: "contributionProposals",
    keys: { status: 1, publishedAt: -1 },
    why: "Les publications récentes, annulables (admin et Hérauts)",
  },
  {
    collection: "contributionReviews",
    keys: { proposalId: 1, round: 1, createdAt: 1 },
    why: "Les avis d'une version de proposition, pour le décompte et l'affichage",
  },
  {
    collection: "contributionReviews",
    keys: { reviewerId: 1, createdAt: -1 },
    why: "Les avis donnés par un relecteur",
  },
  {
    collection: "contributorLog",
    keys: { userId: 1, at: -1 },
    why: "Le journal d'un contributeur dans le panneau admin",
  },
  {
    collection: "contributorLog",
    keys: { userId: 1, type: 1, at: -1 },
    why: "Le plafond de 10 récompenses de relecture par jour",
  },
  {
    collection: "user",
    keys: { "contributor.reputation": -1 },
    options: { sparse: true },
    why: "Les meilleurs contributeurs (onglet admin, classement public) et la place d'un joueur",
  },
];

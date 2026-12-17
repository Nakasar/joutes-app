import type { IndexDefinition } from "./ensure";

/** Fiches de personnages, modèles de fiche et campagnes de jeu de rôle. */
export const CHARACTER_INDEXES: IndexDefinition[] = [
  {
    collection: "characters",
    keys: { ownerId: 1, archived: 1, updatedAt: -1 },
    why: "Mes personnages, en jeu ou archivés, les plus récents d'abord",
  },
  {
    collection: "characters",
    keys: { campaignId: 1, name: 1 },
    why: "La tablée d'une campagne (vue du MJ)",
  },
  {
    collection: "characters",
    keys: { playGroupId: 1, updatedAt: -1 },
    why: "Les personnages d'un groupe de jeu",
  },
  {
    collection: "characters",
    keys: { pregen: 1, visibility: 1, gameId: 1, updatedAt: -1 },
    why: "Les pré-tirés publics d'un jeu",
  },
  {
    collection: "character-versions",
    keys: { characterId: 1, createdAt: -1 },
    why: "L'historique d'une fiche",
  },
  {
    collection: "sheet-templates",
    keys: { ownerId: 1, updatedAt: -1 },
    why: "Mes modèles de fiche",
  },
  {
    collection: "sheet-templates",
    keys: { visibility: 1, gameId: 1, usageCount: -1 },
    why: "Les modèles publics d'un jeu, les plus utilisés d'abord",
  },
  {
    collection: "sheet-template-versions",
    keys: { templateId: 1, version: 1 },
    why: "Une version précise d'un modèle (chaque fiche en lit une)",
  },
  {
    collection: "campaigns",
    keys: { playGroupId: 1, status: 1, updatedAt: -1 },
    why: "Les campagnes d'un groupe de jeu",
  },
  {
    collection: "campaigns",
    keys: { "members.userId": 1, status: 1, updatedAt: -1 },
    why: "Mes campagnes entre amis (hors de tout groupe)",
  },
  {
    collection: "campaigns",
    keys: { gmUserId: 1, status: 1 },
    why: "Les campagnes de groupe que je mène, pour l'agenda des séances",
  },
  {
    collection: "campaigns",
    keys: { "inviteLink.token": 1 },
    why: "Rejoindre une campagne par son lien d'invitation",
    options: { sparse: true },
  },
  {
    collection: "campaign-invitations",
    keys: { campaignId: 1, invitedUserId: 1 },
    why: "Une seule invitation en attente par joueur et par campagne",
    options: { unique: true, partialFilterExpression: { status: "pending" } },
  },
  {
    collection: "campaign-invitations",
    keys: { campaignId: 1, status: 1, createdAt: -1 },
    why: "Les invitations d'une campagne (liste, places prises, suppression)",
  },
  {
    collection: "campaign-invitations",
    keys: { invitedUserId: 1, status: 1, createdAt: -1 },
    why: "Mes invitations à des campagnes",
  },
  {
    collection: "journal-notes",
    keys: { characterId: 1, campaignId: 1, createdAt: -1 },
    why: "Le carnet d'un personnage (ses notes hors de tout journal)",
  },
  {
    collection: "journal-notes",
    keys: { campaignId: 1, session: -1, createdAt: -1 },
    why: "Le journal d'une campagne, séance par séance",
  },
];

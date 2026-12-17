import type { ExtraField, SheetOverrides, SheetValues } from "@/lib/sheets/compute";
import type { FormerValue, TemplateChange } from "@/lib/sheets/migrate";
import type { TemplateBody } from "@/lib/sheets/template";

/**
 * Personnages de jeu de rôle, modèles de fiche et campagnes.
 *
 * Un personnage pointe vers **une version** d'un modèle : un modèle officiel
 * (`official:dnd-2024`, écrit dans le code, `lib/sheets/templates`) ou un
 * modèle de joueur (en base, une version figée à chaque publication). Il ne
 * garde que ses valeurs ; tout ce qui se calcule est recalculé.
 */

export type CharacterVisibility = "private" | "group" | "link" | "public";
export const CHARACTER_VISIBILITIES: CharacterVisibility[] = ["private", "group", "link", "public"];

export type TemplateRef = {
  id: string;
  version: number;
  /** Langue d'un modèle officiel (ses libellés existent en VF et en VO). */
  locale?: "fr" | "en";
};

export type Character = {
  id: string;
  ownerId: string;
  ownerName?: string;
  gameId?: string;
  gameSlug?: string;
  gameName?: string;
  template: TemplateRef;
  /** Recopiés des valeurs à chaque écriture, pour les listes et la recherche. */
  name: string;
  subtitle?: string;
  portrait?: string;
  values: SheetValues;
  overrides: SheetOverrides;
  extraFields: ExtraField[];
  /** Les valeurs que la version actuelle du modèle ne range plus. */
  former: Record<string, FormerValue>;
  visibility: CharacterVisibility;
  /** Jeton du lien de partage ; présent seulement pour le propriétaire. */
  linkToken?: string;
  /** Le groupe qui voit la fiche (visibilité `group`). */
  playGroupId?: string;
  playGroupName?: string;
  campaignId?: string;
  campaignName?: string;
  /** Le MJ de la campagne peut modifier les champs qui le permettent. */
  gmCanEdit: boolean;
  /** Un pré-tiré : les autres en font une copie. */
  pregen: boolean;
  copiedFrom?: { characterId: string; rev: number; name?: string };
  archived: boolean;
  /** Révision : monte à chaque écriture, sert de verrou optimiste. */
  rev: number;
  createdAt: string;
  updatedAt: string;
};

/** Ce que voit le lecteur d'une fiche, en plus d'elle. */
export type CharacterAccess = {
  isOwner: boolean;
  /** MJ de la campagne, autorisé à modifier les champs `gmEdit`. */
  isGm: boolean;
  canCopy: boolean;
};

export type CharacterSummary = Pick<
  Character,
  | "id"
  | "ownerId"
  | "ownerName"
  | "name"
  | "subtitle"
  | "portrait"
  | "gameId"
  | "gameSlug"
  | "gameName"
  | "template"
  | "visibility"
  | "playGroupId"
  | "playGroupName"
  | "campaignId"
  | "campaignName"
  | "pregen"
  | "archived"
  | "updatedAt"
> & {
  templateName: string;
  /** La première jauge montrée sur la tablée (PV, blessures, santé mentale). */
  gauge?: { label: string; current: number; max: number | null; inverted?: boolean; color?: string };
};

export type CharacterVersionKind = "auto" | "milestone" | "session" | "restore" | "template";

/**
 * Le titre d'une version écrite par l'app (création, copie, mise à jour du
 * modèle, séance) : traduit à l'affichage, jamais stocké en toutes lettres.
 */
export type CharacterVersionTitle =
  | { key: "created" }
  | { key: "copy"; name?: string }
  | { key: "template"; version: number }
  | { key: "session"; session: number };

export type CharacterVersion = {
  id: string;
  characterId: string;
  rev: number;
  kind: CharacterVersionKind;
  /** Saisi par une personne (jalon, séance nommée). */
  label?: string;
  title?: CharacterVersionTitle;
  /** Ce qui a changé depuis la version précédente, en une phrase. */
  summary?: string;
  createdAt: string;
  createdById?: string;
  createdByName?: string;
};

export type TemplateVisibility = "private" | "link" | "public";

/** Un modèle, officiel ou de joueur, tel qu'on le choisit. */
export type SheetTemplateInfo = {
  id: string;
  official: boolean;
  name: string;
  description?: string;
  ownerId?: string;
  ownerName?: string;
  gameId?: string;
  gameSlug?: string;
  gameName?: string;
  /** Dernière version publiée (0 : jamais publié). */
  version: number;
  visibility: TemplateVisibility;
  usageCount: number;
  forkedFrom?: { templateId: string; version: number; name?: string };
  updatedAt?: string;
};

/** Un modèle de joueur, avec son brouillon : ce que l'éditeur ouvre. */
export type SheetTemplateDraft = SheetTemplateInfo & {
  draft: TemplateBody;
  /** Le brouillon diffère de la dernière version publiée. */
  dirty: boolean;
};

export type SheetTemplateVersion = {
  templateId: string;
  version: number;
  body: TemplateBody;
  changes: TemplateChange[];
  publishedAt: string;
};

export type CampaignStatus = "active" | "ended";

/** Un joueur d'une campagne entre amis (le MJ compris). */
export type CampaignMember = {
  userId: string;
  name: string;
  tag?: string;
  avatar?: string;
  isGm: boolean;
  joinedAt: string;
};

/**
 * Une campagne vit dans un groupe de jeu (`playGroupId`, ses membres la
 * voient) ou entre amis (`friends`, sans groupe : sa propre liste `members`).
 */
export type Campaign = {
  id: string;
  playGroupId?: string;
  friends: boolean;
  name: string;
  gameId?: string;
  gameSlug?: string;
  gameName?: string;
  gmUserId: string;
  gmName?: string;
  /** Le livre ou le scénario joué (fiche produit du catalogue). */
  product?: { gameSlug: string; productId: string; name: string };
  status: CampaignStatus;
  sessionCount: number;
  /** Entre amis seulement : les joueurs, MJ compris. */
  members?: CampaignMember[];
  /** Entre amis : les joueurs peuvent inviter, pas seulement le MJ. */
  invitesByPlayers?: boolean;
  /** La prochaine séance, si le MJ l'a fixée ; « Clore la séance » l'efface. */
  nextSession?: CampaignNextSession;
  createdAt: string;
  updatedAt: string;
};

/** La date de la prochaine séance d'une campagne (instants ISO, en UTC). */
export type CampaignNextSession = {
  startsAt: string;
  endsAt: string;
  /** Un lieu en texte libre (« Chez Nero, Grenoble »). */
  place?: string;
};

/**
 * Une séance de campagne telle que l'agenda la montre : à l'accueil
 * (« Ce qui m'attend »), dans le calendrier et sur le mobile. Elle n'entre que
 * dans l'agenda de ses joueurs (`campaignAttendeeIds`).
 */
export type CampaignSessionItem = CampaignNextSession & {
  campaignId: string;
  campaignName: string;
  /** Le numéro de cette séance : celles déjà closes, plus un. */
  session: number;
  isGm: boolean;
  friends: boolean;
  playGroupId?: string;
  playGroupName?: string;
  gameId?: string;
  gameName?: string;
  gameSlug?: string;
  gameIcon?: string;
  /** La page de la campagne, pour ce joueur. */
  href: string;
};

/** Ce que peut un joueur dans une campagne (`campaignRole`). */
export type CampaignRole = {
  member: boolean;
  isGm: boolean;
  /** Modifier, terminer, supprimer : le MJ (ou un administrateur du groupe). */
  canManage: boolean;
  /** Inviter : entre amis, le MJ, ou tout joueur si la campagne le permet. */
  canInvite: boolean;
  playGroupName?: string;
};

/** Une invitation en attente à une campagne entre amis. */
export type CampaignInvitation = {
  id: string;
  campaignId: string;
  userId: string;
  name: string;
  tag?: string;
  avatar?: string;
  invitedById: string;
  invitedByName: string;
  message?: string;
  createdAt: string;
};

/** Une invitation que j'ai reçue, avec de quoi décider. */
export type MyCampaignInvitation = CampaignInvitation & {
  campaign: {
    id: string;
    name: string;
    gameId?: string;
    gameName?: string;
    gameSlug?: string;
    gmName: string;
    sessionCount: number;
    players: { name: string; avatar?: string }[];
  };
};

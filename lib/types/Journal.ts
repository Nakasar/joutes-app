/**
 * Le carnet d'un personnage et le journal d'une campagne.
 *
 * Une note vit à l'un de ces deux endroits : dans le carnet de son personnage
 * (`characterId` sans `campaignId`), ou dans une séance du journal d'une
 * campagne (`campaignId` + `session`). Une note du carnet peut être mise plus
 * tard dans un journal ; elle garde alors le personnage qui l'a écrite.
 */
export const JOURNAL_KINDS = ["note", "npc", "place", "clue", "loot", "recap"] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

/** Une note est à son auteur seul par défaut ; « table » la partage avec le groupe de la campagne. */
export const JOURNAL_VISIBILITIES = ["private", "table"] as const;
export type JournalVisibility = (typeof JOURNAL_VISIBILITIES)[number];

export type JournalNote = {
  id: string;
  authorId: string;
  authorName?: string;
  characterId?: string;
  characterName?: string;
  campaignId?: string;
  /** Le numéro de séance, dans un journal de campagne. */
  session?: number;
  kind: JournalKind;
  text: string;
  visibility: JournalVisibility;
  createdAt: string;
  updatedAt: string;
};

/** Ce que l'on peut ouvrir à côté d'une fiche. */
export type JournalSource = { type: "character"; id: string } | { type: "campaign"; id: string };

export type JournalCampaignInfo = {
  id: string;
  name: string;
  /** Absent pour une campagne entre amis. */
  playGroupId?: string;
  playGroupName?: string;
  gmUserId: string;
  gmName?: string;
  /** La séance en cours : celles déjà closes, plus un. */
  currentSession: number;
  isGm: boolean;
};

export type JournalPage = {
  /** Celui qui lit : il ne reprend que ses notes. */
  viewerId: string;
  notes: JournalNote[];
  campaign?: JournalCampaignInfo;
  character?: { id: string; name: string };
  /** Vrai quand les plus anciennes notes n'ont pas été chargées. */
  truncated?: boolean;
};

/** Ce qu'un personnage peut ouvrir à côté de sa fiche : son carnet, et les journaux des campagnes de mes groupes. */
export type JournalChoices = {
  character?: { id: string; name: string; campaignId?: string };
  campaigns: { id: string; name: string; playGroupName: string; linked: boolean }[];
};

import { z } from "zod";
import { CHARACTER_VISIBILITIES } from "@/lib/types/Character";
import { JOURNAL_KINDS, JOURNAL_VISIBILITIES } from "@/lib/types/Journal";
import { sheetOpsSchema } from "@/lib/sheets/ops";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Identifiant invalide");

export const createCharacterSchema = z.object({
  templateId: z.string().min(1).max(80),
  gameId: objectId.optional(),
  name: z.string().trim().max(120).optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  campaignId: objectId.optional(),
  playGroupId: z.string().min(1).max(80).optional(),
  visibility: z.enum(CHARACTER_VISIBILITIES as [string, ...string[]]).optional(),
});

export const characterOpsSchema = z.object({
  ops: sheetOpsSchema,
  /** La révision que le client a sous les yeux (indicatif : les opérations se rejouent sur la dernière). */
  rev: z.number().int().optional(),
});

export const characterSettingsSchema = z.object({
  visibility: z.enum(CHARACTER_VISIBILITIES as [string, ...string[]]).optional(),
  playGroupId: z.string().min(1).max(80).nullable().optional(),
  campaignId: objectId.nullable().optional(),
  gmCanEdit: z.boolean().optional(),
  pregen: z.boolean().optional(),
  archived: z.boolean().optional(),
  extraFields: z.array(z.unknown()).max(60).optional(),
  regenerateLink: z.boolean().optional(),
});

export const copyCharacterSchema = z.object({
  token: z.string().max(60).optional(),
  campaignId: objectId.optional(),
});

export const milestoneSchema = z.object({ label: z.string().trim().min(1).max(80) });

export const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  gameId: objectId.optional(),
  from: z.object({ id: z.string().min(1).max(80), version: z.number().int().min(1).optional() }).optional(),
});

export const saveTemplateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  gameId: objectId.nullable().optional(),
  visibility: z.enum(["private", "link", "public"]).optional(),
  draft: z.unknown().optional(),
});

export const campaignSchema = z.object({
  name: z.string().trim().min(1).max(80),
  gameId: objectId.nullable().optional(),
  product: z.object({ gameSlug: z.string().max(80), productId: objectId, name: z.string().max(160) }).nullable().optional(),
  gmUserId: z.string().min(1).max(80).optional(),
  status: z.enum(["active", "ended"]).optional(),
});

/** Un joueur à inviter : son identifiant, ou pseudo#1234. */
const invitee = z.string().trim().min(1).max(80);

/** Une campagne entre amis, sans groupe : on y invite dès la création. */
export const friendsCampaignSchema = z.object({
  name: z.string().trim().min(1).max(80),
  gameId: objectId.nullable().optional(),
  product: z.object({ gameSlug: z.string().max(80), productId: objectId, name: z.string().max(160) }).nullable().optional(),
  invitesByPlayers: z.boolean().optional(),
  invitees: z.array(invitee).max(20).optional(),
  message: z.string().trim().max(300).optional(),
  link: z.boolean().optional(),
});

export const friendsCampaignUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  gameId: objectId.nullable().optional(),
  product: z.object({ gameSlug: z.string().max(80), productId: objectId, name: z.string().max(160) }).nullable().optional(),
  gmUserId: z.string().min(1).max(80).optional(),
  status: z.enum(["active", "ended"]).optional(),
  invitesByPlayers: z.boolean().optional(),
});

export const campaignInviteSchema = z.object({
  invitees: z.array(invitee).min(1).max(20),
  message: z.string().trim().max(300).optional(),
});

/** Rejoindre par un lien ; on peut y poser sa fiche. */
export const campaignJoinSchema = z.object({
  characterId: objectId.optional(),
});

/** Répondre à une invitation : `accept` est exigé, un oubli ne vaut pas refus. */
export const campaignRespondSchema = z.object({
  accept: z.boolean(),
  characterId: objectId.optional(),
});

export const closeSessionSchema = z.object({
  xp: z.number().int().min(0).max(1_000_000).optional(),
  label: z.string().trim().max(80).optional(),
});

/** La date de la prochaine séance : début, fin (obligatoire), lieu libre. */
export const nextSessionSchema = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  place: z.string().trim().max(120).optional(),
  /** Prévenir les joueurs (coché par défaut). */
  notify: z.boolean().optional(),
});

export const journalNoteSchema = z.object({
  characterId: objectId.optional(),
  campaignId: objectId.optional(),
  session: z.number().int().min(1).max(10_000).optional(),
  kind: z.enum(JOURNAL_KINDS).optional(),
  text: z.string().max(4000),
  visibility: z.enum(JOURNAL_VISIBILITIES).optional(),
});

export const journalNoteUpdateSchema = z.object({
  text: z.string().max(4000).optional(),
  kind: z.enum(JOURNAL_KINDS).optional(),
  visibility: z.enum(JOURNAL_VISIBILITIES).optional(),
  campaignId: objectId.optional(),
  session: z.number().int().min(1).max(10_000).optional(),
});

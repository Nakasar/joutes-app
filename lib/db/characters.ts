import 'server-only';

import { randomBytes } from "node:crypto";
import { ObjectId, type Document, type WithId } from "mongodb";
import db from "@/lib/mongodb";
import { getUsersByIds } from "@/lib/db/users";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";
import { isGroupMember } from "@/lib/db/social-circle";
import { countCampaignSession, getCampaign, isCampaignMember, memberCampaign } from "@/lib/db/campaigns";
import { countTemplateUse, getLatestTemplateVersion, getTemplateBody, getTemplateInfo, isOfficialTemplateId, templateNames } from "@/lib/db/sheet-templates";
import { computeSheet, defaultValues, fieldsShownIn, type ExtraField, type SheetOverrides, type SheetValues, type FileValue } from "@/lib/sheets/compute";
import { applySheetOps, cleanFieldValue, publicOverrides, publicValues, SheetOpError, type SheetOp, type SheetWriter } from "@/lib/sheets/ops";
import { diffTemplates, migrateValues, type FormerValue, type TemplateChange } from "@/lib/sheets/migrate";
import { fieldSchema, isFieldKey, templateFields, type SheetField, type TemplateBody } from "@/lib/sheets/template";
import { officialLocale } from "@/lib/sheets/templates";
import type {
  Campaign,
  Character,
  CharacterAccess,
  CharacterSummary,
  CharacterVersion,
  CharacterVersionKind,
  CharacterVersionTitle,
  CharacterVisibility,
  TemplateRef,
} from "@/lib/types/Character";

const CHARACTERS = "characters";
const VERSIONS = "character-versions";

/** Au-delà, une nouvelle écriture garde d'abord l'état précédent dans l'historique. */
const AUTO_VERSION_GAP_MS = 30 * 60 * 1000;
const MAX_CHARACTERS_PER_USER = 300;
const MAX_VERSIONS = 200;

export class CharacterError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "CharacterError";
    this.status = status;
  }
}

type Doc = WithId<Document>;

function newToken(): string {
  return randomBytes(18).toString("base64url");
}

/** Ce que les listes montrent, recopié des valeurs à chaque écriture. */
function digest(body: TemplateBody, allValues: SheetValues, overrides: SheetOverrides, extra: ExtraField[]): { name: string; subtitle?: string; portrait?: string } {
  // Le nom, le sous-titre et le portrait sont lus par tout le groupe : un champ réservé au joueur n'y entre pas.
  const values = publicValues(body, allValues, extra);
  const name = typeof values[body.nameField] === "string" && (values[body.nameField] as string).trim() ? (values[body.nameField] as string).trim().slice(0, 120) : "";
  const computed = computeSheet(body, values, overrides, extra);
  const parts = (body.subtitleFields ?? [])
    .map((fieldKey) => {
      const field = computed.fields.get(fieldKey);
      if (!field || field.private) return "";
      const value = computed.value(fieldKey);
      if (value === null || value === "" || (Array.isArray(value) && !value.length)) return "";
      return field.type === "number" ? `${field.label} ${value}` : String(value);
    })
    .filter(Boolean);
  const portrait = body.portraitField && typeof values[body.portraitField] === "string" ? (values[body.portraitField] as string) : undefined;
  return { name, ...(parts.length ? { subtitle: parts.join(" · ").slice(0, 200) } : {}), ...(portrait ? { portrait } : {}) };
}

/** Un champ qui calcule quelque chose (nombre, modificateur, maximum, total, dés). */
function hasFormula(field: SheetField): boolean {
  switch (field.type) {
    case "number":
    case "dice":
    case "text":
      return Boolean(field.formula);
    case "stat":
      return Boolean(field.mod);
    case "gauge":
      return typeof field.max === "string";
    case "dots":
      return typeof field.count === "string";
    case "skills":
      return Boolean(field.total);
    default:
      return false;
  }
}

/** Le modèle augmenté des champs ajoutés à la fiche, dans un onglet à part (pour la migration). */
function withExtraFields(body: TemplateBody, extra: ExtraField[]): TemplateBody {
  if (!extra.length) return body;
  return { ...body, tabs: [...body.tabs, { key: "x_extra", title: "+", sections: [{ key: "x_extra", title: "", fields: extra.map((item) => item.field) }] }] };
}

async function hydrate(docs: Doc[], viewerId: string | null): Promise<Character[]> {
  const ownerIds = [...new Set(docs.map((doc) => doc.ownerId.toString()))];
  const users = await getUsersByIds(ownerIds);
  const owners = new Map(users.map((user) => [user.id, user.displayName || user.username || ""]));
  const gameIds = [...new Set(docs.map((doc) => doc.gameId?.toString()).filter(Boolean))].map((id) => new ObjectId(id));
  const games = gameIds.length ? await db.collection("games").find({ _id: { $in: gameIds } }, { projection: { slug: 1, name: 1 } }).toArray() : [];
  const gameMap = new Map(games.map((game) => [game._id.toString(), game]));
  const groupIds = [...new Set(docs.map((doc) => doc.playGroupId).filter(Boolean))];
  const groups = groupIds.length ? await db.collection("playGroups").find({ id: { $in: groupIds } }, { projection: { id: 1, name: 1 } }).toArray() : [];
  const groupNames = new Map(groups.map((group) => [group.id as string, group.name as string]));
  const campaignIds = [...new Set(docs.map((doc) => doc.campaignId?.toString()).filter(Boolean))].map((id) => new ObjectId(id));
  const campaigns = campaignIds.length ? await db.collection("campaigns").find({ _id: { $in: campaignIds } }, { projection: { name: 1 } }).toArray() : [];
  const campaignNames = new Map(campaigns.map((campaign) => [campaign._id.toString(), campaign.name as string]));

  return docs.map((doc) => {
    const ownerId = doc.ownerId.toString();
    const game = doc.gameId ? gameMap.get(doc.gameId.toString()) : undefined;
    const isOwner = viewerId === ownerId;
    return {
      id: doc._id.toString(),
      ownerId,
      ...(owners.get(ownerId) ? { ownerName: owners.get(ownerId) } : {}),
      ...(game ? { gameId: game._id.toString(), gameSlug: game.slug, gameName: game.name } : {}),
      template: doc.template,
      name: doc.name || "",
      ...(doc.subtitle ? { subtitle: doc.subtitle } : {}),
      ...(doc.portrait ? { portrait: doc.portrait } : {}),
      values: doc.values ?? {},
      overrides: doc.overrides ?? {},
      extraFields: doc.extraFields ?? [],
      former: doc.former ?? {},
      visibility: doc.visibility ?? "private",
      ...(isOwner && doc.linkToken ? { linkToken: doc.linkToken } : {}),
      ...(doc.playGroupId ? { playGroupId: doc.playGroupId, playGroupName: groupNames.get(doc.playGroupId) } : {}),
      ...(doc.campaignId ? { campaignId: doc.campaignId.toString(), campaignName: campaignNames.get(doc.campaignId.toString()) } : {}),
      gmCanEdit: doc.gmCanEdit === true,
      pregen: doc.pregen === true,
      ...(doc.copiedFrom ? { copiedFrom: { characterId: doc.copiedFrom.characterId.toString(), rev: doc.copiedFrom.rev, ...(doc.copiedFrom.name ? { name: doc.copiedFrom.name } : {}) } } : {}),
      archived: doc.archived === true,
      rev: doc.rev ?? 0,
      createdAt: (doc.createdAt as Date).toISOString(),
      updatedAt: (doc.updatedAt as Date).toISOString(),
    };
  });
}

async function findDoc(id: string): Promise<Doc | null> {
  if (!ObjectId.isValid(id)) return null;
  return db.collection(CHARACTERS).findOne({ _id: new ObjectId(id), deleted: { $ne: true } });
}

/** Le MJ de la campagne d'une fiche, s'il y en a une. */
async function campaignOf(doc: Doc): Promise<Campaign | null> {
  return doc.campaignId ? getCampaign(doc.campaignId.toString()) : null;
}

/**
 * Qui lit une fiche : son propriétaire ; tout le monde si elle est publique ;
 * qui a le lien ; les membres de son groupe (visibilité `group`, ou plus
 * large) ; les joueurs de sa campagne entre amis (de même) ; le MJ de sa
 * campagne dès qu'elle n'est pas privée.
 */
async function accessFor(doc: Doc, viewerId: string | null, linkToken?: string | null): Promise<CharacterAccess | null> {
  const ownerId = doc.ownerId.toString();
  const isOwner = viewerId === ownerId;
  const campaign = await campaignOf(doc);
  // Entre amis, la fiche d'un joueur qui n'est plus à la table ne s'ouvre plus à la table (MJ compris).
  const ownerAtTable = !campaign?.friends || Boolean(campaign.members?.some((member) => member.userId === ownerId));
  const isGm = Boolean(viewerId && campaign && ownerAtTable && campaign.gmUserId === viewerId && doc.visibility !== "private");
  const pregen = doc.pregen === true;
  const access = (extra: Partial<CharacterAccess> = {}): CharacterAccess => ({
    isOwner,
    isGm: isGm && doc.gmCanEdit === true,
    canCopy: Boolean(viewerId) && (isOwner || pregen),
    ...extra,
  });
  if (isOwner || isGm) return access();
  if (doc.visibility === "public") return access();
  if (doc.visibility === "link" && linkToken && doc.linkToken && linkToken === doc.linkToken) return access();
  if (viewerId && doc.playGroupId && doc.visibility !== "private" && (await isGroupMember(doc.playGroupId, viewerId))) return access();
  if (viewerId && campaign?.friends && ownerAtTable && doc.visibility !== "private" && (await isCampaignMember(campaign, viewerId))) return access();
  return null;
}

export type CharacterView = {
  character: Character;
  body: TemplateBody;
  access: CharacterAccess;
  /** Une version plus récente du modèle existe. */
  update?: { version: number; changes: TemplateChange[] };
  templateName: string;
};

/** Une fiche, telle que le lecteur a le droit de la voir. */
export async function getCharacterView(id: string, viewerId: string | null, options: { linkToken?: string | null; locale?: string } = {}): Promise<CharacterView | null> {
  const doc = await findDoc(id);
  if (!doc) return null;
  const access = await accessFor(doc, viewerId, options.linkToken);
  if (!access) return null;
  const [character] = await hydrate([doc], viewerId);
  const body = await getTemplateBody(character.template);
  if (!body) throw new CharacterError("Le modèle de cette fiche est introuvable.", 500);
  if (!access.isOwner) {
    character.values = publicValues(body, character.values, character.extraFields);
    character.overrides = publicOverrides(body, character.overrides, character.extraFields);
    character.extraFields = character.extraFields.filter((extra) => !extra.field.private);
    character.former = {};
  }
  const latest = access.isOwner ? await getLatestTemplateVersion(character.template.id, character.template.locale) : null;
  const update =
    latest && latest.version > character.template.version ? { version: latest.version, changes: diffTemplates(body, latest.body) } : undefined;
  const names = await templateNames([character.template.id], options.locale);
  return { character, body, access, ...(update ? { update } : {}), templateName: names.get(character.template.id) ?? "" };
}

function summarize(character: Character, body: TemplateBody | null, templateName: string): CharacterSummary {
  let gauge: CharacterSummary["gauge"];
  if (body) {
    const shown = fieldsShownIn(body, "table", character.extraFields).find((field) => field.type === "gauge");
    if (shown && shown.type === "gauge") {
      const computed = computeSheet(body, character.values, character.overrides, character.extraFields).gauge(shown.key);
      gauge = { label: shown.label, current: computed.current, max: computed.max, ...(shown.inverted ? { inverted: true } : {}), ...(shown.color ? { color: shown.color } : {}) };
    }
  }
  return {
    id: character.id,
    ownerId: character.ownerId,
    ...(character.ownerName ? { ownerName: character.ownerName } : {}),
    name: character.name,
    ...(character.subtitle ? { subtitle: character.subtitle } : {}),
    ...(character.portrait ? { portrait: character.portrait } : {}),
    ...(character.gameId ? { gameId: character.gameId, gameSlug: character.gameSlug, gameName: character.gameName } : {}),
    template: character.template,
    templateName,
    visibility: character.visibility,
    ...(character.playGroupId ? { playGroupId: character.playGroupId, playGroupName: character.playGroupName } : {}),
    ...(character.campaignId ? { campaignId: character.campaignId, campaignName: character.campaignName } : {}),
    pregen: character.pregen,
    archived: character.archived,
    updatedAt: character.updatedAt,
    ...(gauge ? { gauge } : {}),
  };
}

async function summaries(docs: Doc[], viewerId: string | null, locale?: string): Promise<CharacterSummary[]> {
  const characters = await hydrate(docs, viewerId);
  const names = await templateNames(characters.map((character) => character.template.id), locale);
  const bodies = new Map<string, TemplateBody | null>();
  for (const character of characters) {
    const key = `${character.template.id}@${character.template.version}@${character.template.locale ?? ""}`;
    if (!bodies.has(key)) bodies.set(key, await getTemplateBody(character.template));
  }
  return characters.map((character) =>
    summarize(character, bodies.get(`${character.template.id}@${character.template.version}@${character.template.locale ?? ""}`) ?? null, names.get(character.template.id) ?? ""),
  );
}

export async function listMyCharacters(ownerId: string, { archived = false, locale }: { archived?: boolean; locale?: string } = {}): Promise<CharacterSummary[]> {
  const docs = await db
    .collection(CHARACTERS)
    .find({ ownerId: new ObjectId(ownerId), deleted: { $ne: true }, archived: archived ? true : { $ne: true } })
    .sort({ updatedAt: -1 })
    .limit(MAX_CHARACTERS_PER_USER)
    .toArray();
  return summaries(docs, ownerId, locale);
}

/** Les fiches d'une campagne, telles que les voit l'un de ses joueurs (ou un membre de son groupe). */
export async function listCampaignCharacters(campaignId: string, viewerId: string, locale?: string): Promise<(CharacterSummary & { character: Character; body: TemplateBody | null })[]> {
  const campaign = await getCampaign(campaignId);
  if (!campaign || !(await isCampaignMember(campaign, viewerId))) return [];
  const docs = await db
    .collection(CHARACTERS)
    .find({
      campaignId: new ObjectId(campaignId),
      deleted: { $ne: true },
      archived: { $ne: true },
      $or: [{ visibility: { $ne: "private" } }, { ownerId: new ObjectId(viewerId) }],
      // Entre amis : seules les fiches des joueurs encore à la table (un départ croisé avec un rattachement n'y laisse rien).
      ...(campaign.friends ? { ownerId: { $in: (campaign.members ?? []).filter((member) => ObjectId.isValid(member.userId)).map((member) => new ObjectId(member.userId)) } } : {}),
    })
    .sort({ name: 1 })
    .limit(50)
    .toArray();
  const characters = await hydrate(docs, viewerId);
  const names = await templateNames(characters.map((character) => character.template.id), locale);
  const result = [];
  for (const character of characters) {
    const body = await getTemplateBody(character.template);
    if (body && character.ownerId !== viewerId) {
      character.values = publicValues(body, character.values, character.extraFields);
      character.overrides = publicOverrides(body, character.overrides, character.extraFields);
      character.extraFields = character.extraFields.filter((extra) => !extra.field.private);
    }
    result.push({ ...summarize(character, body, names.get(character.template.id) ?? ""), character, body });
  }
  return result;
}

/** Les fiches d'un groupe (visibles de ses membres), pour la vue Personnages du groupe. */
export async function listGroupCharacters(playGroupId: string, viewerId: string, locale?: string): Promise<CharacterSummary[]> {
  if (!(await isGroupMember(playGroupId, viewerId))) return [];
  const docs = await db
    .collection(CHARACTERS)
    .find({ playGroupId, deleted: { $ne: true }, archived: { $ne: true }, $or: [{ visibility: { $ne: "private" } }, { ownerId: new ObjectId(viewerId) }] })
    .sort({ updatedAt: -1 })
    .limit(200)
    .toArray();
  return summaries(docs, viewerId, locale);
}

/** Les pré-tirés publics d'un jeu. */
export async function listPregens(gameId: string | undefined, viewerId: string | null, locale?: string): Promise<CharacterSummary[]> {
  const docs = await db
    .collection(CHARACTERS)
    .find({
      pregen: true,
      visibility: "public",
      deleted: { $ne: true },
      archived: { $ne: true },
      ...(gameId && ObjectId.isValid(gameId) ? { gameId: new ObjectId(gameId) } : {}),
    })
    .sort({ updatedAt: -1 })
    .limit(50)
    .toArray();
  return summaries(docs, viewerId, locale);
}

async function attachTargets(ownerId: string, input: { campaignId?: string | null; playGroupId?: string | null }): Promise<{ campaignId?: ObjectId; playGroupId?: string; gameId?: ObjectId }> {
  if (input.campaignId) {
    const found = await memberCampaign(input.campaignId, ownerId);
    if (!found) throw new CharacterError("Campagne introuvable.", 404);
    const { campaign } = found;
    // Une campagne entre amis n'a pas de groupe : la fiche n'en porte pas.
    return { campaignId: new ObjectId(campaign.id), ...(campaign.playGroupId ? { playGroupId: campaign.playGroupId } : {}), ...(campaign.gameId ? { gameId: new ObjectId(campaign.gameId) } : {}) };
  }
  if (input.playGroupId) {
    const group = await getPlayGroupByIdAndUser(input.playGroupId, ownerId);
    if (!group) throw new CharacterError("Groupe introuvable.", 404);
    return { playGroupId: group.id };
  }
  return {};
}

export type CreateCharacterInput = {
  templateId: string;
  locale?: string;
  gameId?: string;
  name?: string;
  values?: Record<string, unknown>;
  campaignId?: string;
  playGroupId?: string;
  visibility?: CharacterVisibility;
  attachment?: FileValue;
};

/** Nettoie des valeurs venues d'ailleurs (import IA, copie, MCP) : ce qui ne se range pas est ignoré. */
export function cleanValues(body: TemplateBody, values: Record<string, unknown>, extra: ExtraField[] = []): SheetValues {
  const fields = new Map([...templateFields(body), ...extra.map((item) => item.field)].map((field) => [field.key, field]));
  const clean: SheetValues = {};
  for (const [fieldKey, value] of Object.entries(values)) {
    const field = fields.get(fieldKey);
    if (!field || value === undefined) continue;
    try {
      const cleaned = cleanFieldValue(field, value);
      if (cleaned !== null && cleaned !== "") clean[fieldKey] = cleaned;
    } catch {
      // valeur ignorée
    }
  }
  return clean;
}

export async function createCharacter(ownerId: string, input: CreateCharacterInput): Promise<string> {
  const count = await db.collection(CHARACTERS).countDocuments({ ownerId: new ObjectId(ownerId), deleted: { $ne: true } });
  if (count >= MAX_CHARACTERS_PER_USER) throw new CharacterError(`${MAX_CHARACTERS_PER_USER} personnages au plus par compte.`, 409);

  const info = await getTemplateInfo(input.templateId, ownerId, input.locale);
  if (!info || !info.version) throw new CharacterError("Modèle introuvable.", 404);
  const template: TemplateRef = {
    id: info.id,
    version: info.version,
    ...(isOfficialTemplateId(info.id) ? { locale: officialLocale(input.locale) } : {}),
  };
  const body = await getTemplateBody(template);
  if (!body) throw new CharacterError("Modèle introuvable.", 404);

  const values: SheetValues = { ...defaultValues(body), ...cleanValues(body, input.values ?? {}) };
  if (input.name?.trim()) values[body.nameField] = input.name.trim().slice(0, 120);
  const attach = await attachTargets(ownerId, input);
  const gameId = attach.gameId ?? (input.gameId && ObjectId.isValid(input.gameId) ? new ObjectId(input.gameId) : info.gameId ? new ObjectId(info.gameId) : undefined);
  const visibility: CharacterVisibility = input.visibility ?? (attach.playGroupId || attach.campaignId ? "group" : "private");
  const now = new Date();
  const result = await db.collection(CHARACTERS).insertOne({
    ownerId: new ObjectId(ownerId),
    ...(gameId ? { gameId } : {}),
    template,
    values,
    overrides: {},
    extraFields: [],
    former: {},
    ...digest(body, values, {}, []),
    visibility,
    ...(visibility === "link" ? { linkToken: newToken() } : {}),
    ...(attach.playGroupId ? { playGroupId: attach.playGroupId } : {}),
    ...(attach.campaignId ? { campaignId: attach.campaignId } : {}),
    gmCanEdit: Boolean(attach.campaignId),
    pregen: false,
    archived: false,
    ...(input.attachment ? { attachment: input.attachment } : {}),
    rev: 1,
    createdAt: now,
    updatedAt: now,
  });
  await countTemplateUse(info.id, 1);
  await recordVersion(result.insertedId, { kind: "milestone", title: { key: "created" }, createdById: ownerId });
  return result.insertedId.toString();
}

/** Garde l'état actuel de la fiche dans son historique. */
async function recordVersion(
  characterId: ObjectId,
  { kind, label, title, summary, createdById, at }: { kind: CharacterVersionKind; label?: string; title?: CharacterVersionTitle; summary?: string; createdById?: string; at?: Date },
  snapshot?: Doc,
): Promise<void> {
  const doc = snapshot ?? (await db.collection(CHARACTERS).findOne({ _id: characterId }));
  if (!doc) return;
  await db.collection(VERSIONS).insertOne({
    characterId,
    rev: doc.rev ?? 0,
    kind,
    ...(label ? { label: label.slice(0, 80) } : {}),
    ...(title ? { title } : {}),
    ...(summary ? { summary: summary.slice(0, 200) } : {}),
    template: doc.template,
    values: doc.values ?? {},
    overrides: doc.overrides ?? {},
    extraFields: doc.extraFields ?? [],
    former: doc.former ?? {},
    ...(createdById ? { createdById } : {}),
    createdAt: at ?? new Date(),
  });
  // L'historique garde les jalons ; les versions automatiques les plus anciennes partent au-delà du plafond.
  const total = await db.collection(VERSIONS).countDocuments({ characterId });
  if (total > MAX_VERSIONS) {
    const oldest = await db
      .collection(VERSIONS)
      .find({ characterId, kind: "auto" })
      .sort({ createdAt: 1 })
      .limit(total - MAX_VERSIONS)
      .project({ _id: 1 })
      .toArray();
    if (oldest.length) await db.collection(VERSIONS).deleteMany({ _id: { $in: oldest.map((item) => item._id) } });
  }
}

/**
 * Applique des opérations à une fiche, par son propriétaire ou par le MJ de
 * sa campagne (champs `gmEdit` seulement). Rejoue sur la dernière révision
 * en cas d'écriture concurrente.
 */
export async function applyCharacterOps(id: string, viewerId: string, ops: SheetOp[]): Promise<{ rev: number; values: SheetValues; overrides: SheetOverrides }> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const doc = await findDoc(id);
    if (!doc) throw new CharacterError("Fiche introuvable.", 404);
    const access = await accessFor(doc, viewerId);
    if (!access || (!access.isOwner && !access.isGm)) throw new CharacterError("Vous ne pouvez pas modifier cette fiche.", 403);
    const writer: SheetWriter = access.isOwner ? "owner" : "gm";
    const body = await getTemplateBody(doc.template);
    if (!body) throw new CharacterError("Le modèle de cette fiche est introuvable.", 500);
    const extra = (doc.extraFields ?? []) as ExtraField[];
    let next;
    try {
      next = applySheetOps(body, { values: doc.values ?? {}, overrides: doc.overrides ?? {} }, ops, { writer, extra });
    } catch (error) {
      if (error instanceof SheetOpError) throw new CharacterError(error.message, 400);
      throw error;
    }
    const now = new Date();
    const rev = (doc.rev ?? 0) + 1;
    const result = await db.collection(CHARACTERS).updateOne(
      { _id: doc._id, rev: doc.rev ?? 0 },
      { $set: { values: next.values, overrides: next.overrides, ...digest(body, next.values, next.overrides, extra), rev, updatedAt: now, lastEditorId: viewerId } },
    );
    if (result.modifiedCount === 0) continue;
    if (now.getTime() - (doc.updatedAt as Date).getTime() > AUTO_VERSION_GAP_MS) {
      const last = await db.collection(VERSIONS).findOne({ characterId: doc._id }, { sort: { createdAt: -1 }, projection: { rev: 1 } });
      if (!last || last.rev !== doc.rev) await recordVersion(doc._id, { kind: "auto", at: doc.updatedAt as Date, createdById: doc.lastEditorId }, doc);
    }
    return writer === "owner"
      ? { rev, values: next.values, overrides: next.overrides }
      : { rev, values: publicValues(body, next.values, extra), overrides: publicOverrides(body, next.overrides, extra) };
  }
  throw new CharacterError("La fiche change trop vite : réessayez.", 409);
}

export type CharacterSettings = {
  visibility?: CharacterVisibility;
  playGroupId?: string | null;
  campaignId?: string | null;
  gmCanEdit?: boolean;
  pregen?: boolean;
  archived?: boolean;
  extraFields?: unknown[];
  regenerateLink?: boolean;
};

/** Réglages d'une fiche (partage, campagne, pré-tiré, champs ajoutés) : réservés au propriétaire. */
export async function updateCharacterSettings(id: string, ownerId: string, input: CharacterSettings): Promise<void> {
  const doc = await findDoc(id);
  if (!doc || doc.ownerId.toString() !== ownerId) throw new CharacterError("Fiche introuvable.", 404);
  const set: Document = { updatedAt: new Date(), rev: (doc.rev ?? 0) + 1 };
  const unset: Document = {};

  if (input.campaignId !== undefined || input.playGroupId !== undefined) {
    if (input.campaignId === null && input.playGroupId === null) {
      unset.campaignId = "";
      unset.playGroupId = "";
      // Sans groupe ni campagne, « tablée » ne montre plus la fiche à personne : elle redevient privée.
      if (doc.visibility === "group" && !input.visibility) set.visibility = "private";
    } else {
      const attach = await attachTargets(ownerId, { campaignId: input.campaignId, playGroupId: input.playGroupId });
      if (attach.campaignId) set.campaignId = attach.campaignId;
      else unset.campaignId = "";
      if (attach.playGroupId) set.playGroupId = attach.playGroupId;
      // Rattachée à une campagne entre amis : plus de groupe.
      else if (attach.campaignId) unset.playGroupId = "";
      if (attach.campaignId && !input.visibility && doc.visibility === "private") set.visibility = "group";
    }
  }
  if (input.visibility) {
    set.visibility = input.visibility;
    const hasTable = Boolean(set.playGroupId || set.campaignId || (!unset.playGroupId && doc.playGroupId) || (!unset.campaignId && doc.campaignId));
    if (input.visibility === "group" && !hasTable) throw new CharacterError("Choisissez d'abord un groupe ou une campagne.");
    if (input.visibility === "link" && !doc.linkToken) set.linkToken = newToken();
  }
  if (input.regenerateLink) set.linkToken = newToken();
  if (input.gmCanEdit !== undefined) set.gmCanEdit = input.gmCanEdit;
  if (input.pregen !== undefined) set.pregen = input.pregen;
  if (input.archived !== undefined) set.archived = input.archived;
  if (input.extraFields !== undefined) {
    const body = await getTemplateBody(doc.template);
    if (!body) throw new CharacterError("Le modèle de cette fiche est introuvable.", 500);
    const taken = new Set(templateFields(body).map((field) => field.key));
    const extra: ExtraField[] = [];
    for (const raw of input.extraFields.slice(0, 40)) {
      const item = (raw ?? {}) as { section?: unknown; field?: unknown };
      const parsed = fieldSchema.safeParse(item.field);
      if (!parsed.success) throw new CharacterError(`Champ ajouté invalide : ${parsed.error.issues[0]?.message ?? ""}`);
      if (hasFormula(parsed.data)) throw new CharacterError("Un champ ajouté à une fiche n'a pas de formule.");
      if (taken.has(parsed.data.key)) throw new CharacterError(`La clé « ${parsed.data.key} » existe déjà.`);
      taken.add(parsed.data.key);
      const section = typeof item.section === "string" && isFieldKey(item.section) ? item.section : undefined;
      extra.push({ ...(section ? { section } : {}), field: parsed.data });
    }
    set.extraFields = extra;
  }
  await db.collection(CHARACTERS).updateOne({ _id: doc._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
}

/** Passe la fiche à la dernière version de son modèle. */
export async function upgradeCharacterTemplate(id: string, ownerId: string): Promise<void> {
  const doc = await findDoc(id);
  if (!doc || doc.ownerId.toString() !== ownerId) throw new CharacterError("Fiche introuvable.", 404);
  const before = await getTemplateBody(doc.template);
  const latest = await getLatestTemplateVersion(doc.template.id, doc.template.locale);
  if (!before || !latest || latest.version <= doc.template.version) return;
  const taken = new Set(templateFields(latest.body).map((field) => field.key));
  const oldExtra = (doc.extraFields ?? []) as ExtraField[];
  const extra = oldExtra.filter((item) => !taken.has(item.field.key));
  // Les champs ajoutés à la fiche font partie de la migration : sans eux, leurs valeurs partiraient dans « Anciens champs ».
  const migrated = migrateValues(
    withExtraFields(before, oldExtra),
    withExtraFields(latest.body, extra),
    doc.values ?? {},
    doc.overrides ?? {},
    (doc.former ?? {}) as Record<string, FormerValue>,
  );
  const result = await db.collection(CHARACTERS).updateOne(
    { _id: doc._id, rev: doc.rev ?? 0 },
    {
      $set: {
        template: { ...doc.template, version: latest.version },
        values: migrated.values,
        overrides: migrated.overrides,
        former: migrated.former,
        extraFields: extra,
        ...digest(latest.body, migrated.values, migrated.overrides, extra),
        rev: (doc.rev ?? 0) + 1,
        updatedAt: new Date(),
      },
    },
  );
  if (result.modifiedCount === 0) throw new CharacterError("La fiche vient de changer : réessayez la mise à jour.", 409);
  await recordVersion(doc._id, { kind: "template", title: { key: "template", version: latest.version }, createdById: ownerId }, doc);
}

/** Copie une fiche (la sienne, ou un pré-tiré) dans son propre compte. */
export async function copyCharacter(id: string, viewerId: string, options: { linkToken?: string | null; campaignId?: string } = {}): Promise<string> {
  const doc = await findDoc(id);
  if (!doc) throw new CharacterError("Fiche introuvable.", 404);
  const access = await accessFor(doc, viewerId, options.linkToken);
  if (!access?.canCopy) throw new CharacterError("Cette fiche ne se copie pas.", 403);
  const body = await getTemplateBody(doc.template);
  if (!body) throw new CharacterError("Le modèle de cette fiche est introuvable.", 500);
  const isOwner = access.isOwner;
  const values = isOwner ? doc.values : publicValues(body, doc.values ?? {}, doc.extraFields ?? []);
  const overrides = isOwner ? (doc.overrides ?? {}) : publicOverrides(body, doc.overrides ?? {}, doc.extraFields ?? []);
  const extra = ((doc.extraFields ?? []) as ExtraField[]).filter((item) => isOwner || !item.field.private);
  const attach = await attachTargets(viewerId, { campaignId: options.campaignId });
  const now = new Date();
  const result = await db.collection(CHARACTERS).insertOne({
    ownerId: new ObjectId(viewerId),
    ...(attach.gameId ?? doc.gameId ? { gameId: attach.gameId ?? doc.gameId } : {}),
    template: doc.template,
    values,
    overrides,
    extraFields: extra,
    former: {},
    ...digest(body, values, overrides, extra),
    visibility: attach.playGroupId || attach.campaignId ? "group" : "private",
    ...(attach.playGroupId ? { playGroupId: attach.playGroupId } : {}),
    ...(attach.campaignId ? { campaignId: attach.campaignId } : {}),
    gmCanEdit: Boolean(attach.campaignId),
    pregen: false,
    archived: false,
    copiedFrom: { characterId: doc._id, rev: doc.rev ?? 0, name: doc.name },
    rev: 1,
    createdAt: now,
    updatedAt: now,
  });
  await countTemplateUse(doc.template.id, 1);
  await recordVersion(result.insertedId, { kind: "milestone", title: { key: "copy", ...(doc.name ? { name: String(doc.name).slice(0, 120) } : {}) }, createdById: viewerId });
  return result.insertedId.toString();
}

/** Supprime une fiche (on peut aussi l'archiver). */
export async function deleteCharacter(id: string, ownerId: string): Promise<void> {
  const doc = await findDoc(id);
  if (!doc || doc.ownerId.toString() !== ownerId) throw new CharacterError("Fiche introuvable.", 404);
  await db.collection(CHARACTERS).deleteOne({ _id: doc._id });
  await db.collection(VERSIONS).deleteMany({ characterId: doc._id });
  await countTemplateUse(doc.template.id, -1);
}

export async function listCharacterVersions(id: string, ownerId: string): Promise<CharacterVersion[]> {
  const doc = await findDoc(id);
  if (!doc || doc.ownerId.toString() !== ownerId) throw new CharacterError("Fiche introuvable.", 404);
  const versions = await db
    .collection(VERSIONS)
    .find({ characterId: doc._id }, { projection: { values: 0, overrides: 0, extraFields: 0, former: 0 } })
    .sort({ createdAt: -1 })
    .limit(MAX_VERSIONS)
    .toArray();
  const users = await getUsersByIds([...new Set(versions.map((version) => version.createdById).filter(Boolean))]);
  const names = new Map(users.map((user) => [user.id, user.displayName || user.username || ""]));
  return versions.map((version) => ({
    id: version._id.toString(),
    characterId: id,
    rev: version.rev,
    kind: version.kind,
    ...(version.label ? { label: version.label } : {}),
    ...(version.title ? { title: version.title } : {}),
    ...(version.summary ? { summary: version.summary } : {}),
    createdAt: (version.createdAt as Date).toISOString(),
    ...(version.createdById ? { createdById: version.createdById, createdByName: names.get(version.createdById) } : {}),
  }));
}

/** Les valeurs d'une ancienne version, pour l'aperçu. */
export async function getCharacterVersionValues(id: string, versionId: string, ownerId: string): Promise<{ values: SheetValues; template: TemplateRef } | null> {
  const doc = await findDoc(id);
  if (!doc || doc.ownerId.toString() !== ownerId || !ObjectId.isValid(versionId)) return null;
  const version = await db.collection(VERSIONS).findOne({ _id: new ObjectId(versionId), characterId: doc._id });
  return version ? { values: version.values, template: version.template } : null;
}

/** Marque un jalon (« Niveau 5 ») : l'état actuel entre dans l'historique. */
export async function markCharacterMilestone(id: string, ownerId: string, label: string): Promise<void> {
  const doc = await findDoc(id);
  if (!doc || doc.ownerId.toString() !== ownerId) throw new CharacterError("Fiche introuvable.", 404);
  await recordVersion(doc._id, { kind: "milestone", label: label.trim() || "Jalon", createdById: ownerId }, doc);
}

/** Restaure une version : l'état actuel est gardé avant, rien ne se perd. */
export async function restoreCharacterVersion(id: string, versionId: string, ownerId: string): Promise<void> {
  const doc = await findDoc(id);
  if (!doc || doc.ownerId.toString() !== ownerId || !ObjectId.isValid(versionId)) throw new CharacterError("Fiche introuvable.", 404);
  const version = await db.collection(VERSIONS).findOne({ _id: new ObjectId(versionId), characterId: doc._id });
  if (!version) throw new CharacterError("Version introuvable.", 404);
  const body = await getTemplateBody(version.template);
  if (!body) throw new CharacterError("Le modèle de cette version est introuvable.", 500);
  const result = await db.collection(CHARACTERS).updateOne(
    { _id: doc._id, rev: doc.rev ?? 0 },
    {
      $set: {
        template: version.template,
        values: version.values,
        overrides: version.overrides ?? {},
        extraFields: version.extraFields ?? [],
        former: version.former ?? {},
        ...digest(body, version.values, version.overrides ?? {}, version.extraFields ?? []),
        rev: (doc.rev ?? 0) + 1,
        updatedAt: new Date(),
      },
    },
  );
  if (result.modifiedCount === 0) throw new CharacterError("La fiche vient de changer : réessayez la restauration.", 409);
  // L'état d'avant entre dans l'historique une fois la restauration acquise.
  await recordVersion(doc._id, { kind: "restore", createdById: ownerId }, doc);
}

/**
 * Verse l'expérience sur la dernière révision de la fiche : une saisie du
 * joueur faite pendant la clôture n'est pas écrasée.
 */
async function grantXp(characterId: ObjectId, body: TemplateBody, xp: number, gmUserId: string): Promise<void> {
  const xpField = body.xpField!;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const doc = await db.collection(CHARACTERS).findOne({ _id: characterId });
    if (!doc) return;
    const current = typeof doc.values?.[xpField] === "number" ? (doc.values[xpField] as number) : 0;
    const values = { ...(doc.values ?? {}), [xpField]: current + xp };
    const extra = (doc.extraFields ?? []) as ExtraField[];
    const result = await db.collection(CHARACTERS).updateOne(
      { _id: characterId, rev: doc.rev ?? 0 },
      { $set: { values, ...digest(body, values, doc.overrides ?? {}, extra), rev: (doc.rev ?? 0) + 1, updatedAt: new Date(), lastEditorId: gmUserId } },
    );
    if (result.modifiedCount > 0) return;
  }
  throw new CharacterError("Une fiche change trop vite : relancez la fin de séance.", 409);
}

/**
 * Le MJ clôt une séance : chaque fiche de la campagne garde une version
 * « Séance N », et reçoit l'expérience donnée si son modèle a un champ d'XP.
 */
export async function closeCampaignSession(campaignId: string, gmUserId: string, input: { xp?: number; label?: string }): Promise<{ session: number; characters: number }> {
  const campaign = await getCampaign(campaignId);
  if (!campaign || campaign.gmUserId !== gmUserId) throw new CharacterError("Seul le MJ clôt une séance.", 403);
  // Une campagne entre amis terminée n'a plus de séance (les campagnes de groupe gardent leur comportement).
  if (!campaign.playGroupId && campaign.status !== "active") throw new CharacterError("La campagne est terminée.");
  const session = await countCampaignSession(campaignId);
  const docs = await db
    .collection(CHARACTERS)
    .find({ campaignId: new ObjectId(campaignId), deleted: { $ne: true }, archived: { $ne: true }, visibility: { $ne: "private" } })
    .toArray();
  const label = input.label?.trim();
  for (const doc of docs) {
    const body = await getTemplateBody(doc.template);
    if (body?.xpField && input.xp && input.xp > 0) await grantXp(doc._id, body, input.xp, gmUserId);
    await recordVersion(doc._id, {
      kind: "session",
      ...(label ? { label } : { title: { key: "session", session } }),
      ...(input.xp && body?.xpField ? { summary: `+${input.xp} XP` } : {}),
      createdById: gmUserId,
    });
  }
  return { session, characters: docs.length };
}

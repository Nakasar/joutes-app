import 'server-only';

import { ObjectId, type Document, type WithId } from "mongodb";
import db from "@/lib/mongodb";
import { getUsersByIds } from "@/lib/db/users";
import { getOfficialTemplate, OFFICIAL_TEMPLATES, officialBody, officialLocale } from "@/lib/sheets/templates";
import { diffTemplates } from "@/lib/sheets/migrate";
import { templateBodySchema, validateTemplate, type TemplateBody, type TemplateIssue } from "@/lib/sheets/template";
import type { SheetTemplateDraft, SheetTemplateInfo, SheetTemplateVersion, TemplateRef, TemplateVisibility } from "@/lib/types/Character";

const TEMPLATES = "sheet-templates";
const VERSIONS = "sheet-template-versions";

export class SheetTemplateError extends Error {
  readonly status: number;
  readonly issues?: TemplateIssue[];
  constructor(message: string, status = 400, issues?: TemplateIssue[]) {
    super(message);
    this.name = "SheetTemplateError";
    this.status = status;
    this.issues = issues;
  }
}

export const isOfficialTemplateId = (id: string) => id.startsWith("official:");

type GameRef = { id: string; slug?: string; name?: string };

async function gamesByIds(ids: string[]): Promise<Map<string, GameRef>> {
  const valid = [...new Set(ids)].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (!valid.length) return new Map();
  const docs = await db.collection("games").find({ _id: { $in: valid } }, { projection: { slug: 1, name: 1 } }).toArray();
  return new Map(docs.map((doc) => [doc._id.toString(), { id: doc._id.toString(), slug: doc.slug, name: doc.name }]));
}

async function gamesBySlugs(slugs: string[]): Promise<Map<string, GameRef>> {
  if (!slugs.length) return new Map();
  const docs = await db.collection("games").find({ slug: { $in: slugs } }, { projection: { slug: 1, name: 1 } }).toArray();
  return new Map(docs.map((doc) => [doc.slug as string, { id: doc._id.toString(), slug: doc.slug, name: doc.name }]));
}

/** Les modèles officiels, dans la langue du lecteur, rattachés à leurs jeux du catalogue. */
export async function officialTemplateInfos(locale: string | undefined): Promise<SheetTemplateInfo[]> {
  const lang = officialLocale(locale);
  const games = await gamesBySlugs(OFFICIAL_TEMPLATES.flatMap((template) => template.gameSlugs));
  return OFFICIAL_TEMPLATES.map((template) => {
    const game = template.gameSlugs.map((slug) => games.get(slug)).find(Boolean);
    return {
      id: template.id,
      official: true,
      name: template.name[lang],
      description: template.description[lang],
      ...(game ? { gameId: game.id, gameSlug: game.slug, gameName: game.name } : {}),
      version: template.version,
      visibility: "public",
      usageCount: 0,
    };
  });
}

function toInfo(doc: WithId<Document>, games: Map<string, GameRef>, owners: Map<string, string>): SheetTemplateInfo {
  const ownerId = doc.ownerId.toString();
  const game = doc.gameId ? games.get(doc.gameId.toString()) : undefined;
  return {
    id: doc._id.toString(),
    official: false,
    name: doc.name,
    ...(doc.description ? { description: doc.description } : {}),
    ownerId,
    ...(owners.get(ownerId) ? { ownerName: owners.get(ownerId) } : {}),
    ...(game ? { gameId: game.id, gameSlug: game.slug, gameName: game.name } : {}),
    version: doc.version ?? 0,
    visibility: doc.visibility ?? "private",
    usageCount: doc.usageCount ?? 0,
    ...(doc.forkedFrom ? { forkedFrom: { templateId: doc.forkedFrom.templateId, version: doc.forkedFrom.version, ...(doc.forkedFrom.name ? { name: doc.forkedFrom.name } : {}) } } : {}),
    updatedAt: (doc.updatedAt as Date).toISOString(),
  };
}

async function toInfos(docs: WithId<Document>[]): Promise<SheetTemplateInfo[]> {
  const games = await gamesByIds(docs.map((doc) => doc.gameId?.toString()).filter(Boolean));
  const users = await getUsersByIds([...new Set(docs.map((doc) => doc.ownerId.toString()))]);
  const owners = new Map(users.map((user) => [user.id, user.displayName || user.username || ""]));
  return docs.map((doc) => toInfo(doc, games, owners));
}

function canSee(doc: WithId<Document>, viewerId: string | null): boolean {
  if (doc.deleted) return false;
  if (viewerId && doc.ownerId.toString() === viewerId) return true;
  return doc.visibility === "public" || doc.visibility === "link";
}

async function findTemplate(id: string): Promise<WithId<Document> | null> {
  if (!ObjectId.isValid(id)) return null;
  return db.collection(TEMPLATES).findOne({ _id: new ObjectId(id) });
}

/** Un modèle (sans son contenu), s'il est visible du lecteur. */
export async function getTemplateInfo(id: string, viewerId: string | null, locale?: string): Promise<SheetTemplateInfo | null> {
  if (isOfficialTemplateId(id)) return (await officialTemplateInfos(locale)).find((template) => template.id === id) ?? null;
  const doc = await findTemplate(id);
  if (!doc || !canSee(doc, viewerId)) return null;
  return (await toInfos([doc]))[0];
}

/**
 * Le contenu d'une version de modèle. Une fiche garde sa version : on la
 * relit même quand le modèle a été retiré, pour ne jamais casser une fiche.
 */
export async function getTemplateBody(ref: TemplateRef): Promise<TemplateBody | null> {
  if (isOfficialTemplateId(ref.id)) {
    const template = getOfficialTemplate(ref.id);
    // Une version officielle ancienne n'est pas gardée : la fiche lit l'actuelle,
    // que `migrateValues` sait ranger.
    return template ? officialBody(template, ref.locale ?? "fr") : null;
  }
  if (!ObjectId.isValid(ref.id)) return null;
  const doc = await db.collection(VERSIONS).findOne({ templateId: new ObjectId(ref.id), version: ref.version });
  return doc ? (doc.body as TemplateBody) : null;
}

/** La dernière version publiée d'un modèle, pour proposer la mise à jour d'une fiche. */
export async function getLatestTemplateVersion(id: string, locale?: "fr" | "en"): Promise<{ version: number; body: TemplateBody } | null> {
  if (isOfficialTemplateId(id)) {
    const template = getOfficialTemplate(id);
    return template ? { version: template.version, body: officialBody(template, locale ?? "fr") } : null;
  }
  const doc = await findTemplate(id);
  if (!doc || !doc.version) return null;
  const body = await getTemplateBody({ id, version: doc.version });
  return body ? { version: doc.version, body } : null;
}

export async function getTemplateVersion(id: string, version: number): Promise<SheetTemplateVersion | null> {
  if (!ObjectId.isValid(id)) return null;
  const doc = await db.collection(VERSIONS).findOne({ templateId: new ObjectId(id), version });
  if (!doc) return null;
  return { templateId: id, version, body: doc.body, changes: doc.changes ?? [], publishedAt: (doc.publishedAt as Date).toISOString() };
}

/**
 * Les modèles proposés à la création d'un personnage : les officiels (ceux
 * du jeu d'abord), les miens, puis les plus utilisés de la communauté.
 */
export async function listTemplatesForCreation(viewerId: string, locale: string | undefined, gameId?: string): Promise<SheetTemplateInfo[]> {
  const officials = await officialTemplateInfos(locale);
  const mine = await db
    .collection(TEMPLATES)
    .find({ ownerId: new ObjectId(viewerId), deleted: { $ne: true }, version: { $gt: 0 } })
    .sort({ updatedAt: -1 })
    .limit(50)
    .toArray();
  const community = await db
    .collection(TEMPLATES)
    .find({
      visibility: "public",
      deleted: { $ne: true },
      version: { $gt: 0 },
      ownerId: { $ne: new ObjectId(viewerId) },
      ...(gameId && ObjectId.isValid(gameId) ? { gameId: new ObjectId(gameId) } : {}),
    })
    .sort({ usageCount: -1, updatedAt: -1 })
    .limit(20)
    .toArray();
  const infos = [...officials, ...(await toInfos([...mine, ...community]))];
  if (!gameId) return infos;
  return [...infos.filter((info) => info.gameId === gameId), ...infos.filter((info) => info.gameId !== gameId)];
}

/**
 * Les modèles d'un jeu, tels que sa fiche les montre : les officiels du jeu,
 * puis les modèles publics des joueurs, les plus utilisés d'abord.
 */
export async function listGameTemplates(gameId: string, locale: string | undefined, limit = 6): Promise<SheetTemplateInfo[]> {
  const officials = (await officialTemplateInfos(locale)).filter((info) => info.gameId === gameId);
  if (!ObjectId.isValid(gameId)) return officials;
  const community = await db
    .collection(TEMPLATES)
    .find({ gameId: new ObjectId(gameId), visibility: "public", deleted: { $ne: true }, version: { $gt: 0 } })
    .sort({ usageCount: -1, updatedAt: -1 })
    .limit(limit)
    .toArray();
  return [...officials, ...(await toInfos(community))];
}

export async function listMyTemplates(ownerId: string): Promise<SheetTemplateInfo[]> {
  const docs = await db
    .collection(TEMPLATES)
    .find({ ownerId: new ObjectId(ownerId), deleted: { $ne: true } })
    .sort({ updatedAt: -1 })
    .limit(200)
    .toArray();
  return toInfos(docs);
}

const MAX_TEMPLATES_PER_USER = 50;

/**
 * Crée un modèle : vide, ou copie d'un autre (officiel ou de joueur visible).
 * Une copie garde son origine (`forkedFrom`).
 */
export async function createTemplate(
  ownerId: string,
  input: { name: string; gameId?: string; from?: { id: string; version?: number }; locale?: string },
): Promise<string> {
  const count = await db.collection(TEMPLATES).countDocuments({ ownerId: new ObjectId(ownerId), deleted: { $ne: true } });
  if (count >= MAX_TEMPLATES_PER_USER) throw new SheetTemplateError(`${MAX_TEMPLATES_PER_USER} modèles au plus par compte.`, 409);

  let draft: TemplateBody = {
    nameField: "nom",
    tabs: [{ key: "fiche", title: "Fiche", sections: [{ key: "identite", title: "Identité", columns: 2, fields: [{ key: "nom", label: "Nom", type: "text" }] }] }],
  };
  let forkedFrom: Document | undefined;
  let gameId = input.gameId && ObjectId.isValid(input.gameId) ? new ObjectId(input.gameId) : undefined;
  if (input.from) {
    const source = isOfficialTemplateId(input.from.id) ? getOfficialTemplate(input.from.id) : null;
    if (source) {
      draft = officialBody(source, officialLocale(input.locale));
      forkedFrom = { templateId: source.id, version: source.version, name: source.name[officialLocale(input.locale)] };
      if (!gameId) {
        const games = await gamesBySlugs(source.gameSlugs);
        const game = source.gameSlugs.map((slug) => games.get(slug)).find(Boolean);
        if (game) gameId = new ObjectId(game.id);
      }
    } else {
      const doc = await findTemplate(input.from.id);
      if (!doc || !canSee(doc, ownerId)) throw new SheetTemplateError("Modèle introuvable.", 404);
      const version = input.from.version ?? doc.version;
      const body = version ? await getTemplateBody({ id: input.from.id, version }) : (doc.draft as TemplateBody);
      if (!body) throw new SheetTemplateError("Version introuvable.", 404);
      draft = body;
      forkedFrom = { templateId: input.from.id, version: version ?? 0, name: doc.name };
      gameId ??= doc.gameId;
    }
  }
  const now = new Date();
  const result = await db.collection(TEMPLATES).insertOne({
    ownerId: new ObjectId(ownerId),
    name: input.name.trim().slice(0, 80) || "Mon modèle",
    ...(gameId ? { gameId } : {}),
    draft,
    version: 0,
    visibility: "private",
    usageCount: 0,
    ...(forkedFrom ? { forkedFrom } : {}),
    createdAt: now,
    updatedAt: now,
  });
  return result.insertedId.toString();
}

/** Le modèle tel que l'éditeur l'ouvre : réservé à son auteur. */
export async function getTemplateDraft(id: string, ownerId: string): Promise<SheetTemplateDraft | null> {
  const doc = await findTemplate(id);
  if (!doc || doc.deleted || doc.ownerId.toString() !== ownerId) return null;
  const [info] = await toInfos([doc]);
  const published = doc.version ? await getTemplateBody({ id, version: doc.version }) : null;
  return { ...info, draft: doc.draft, dirty: !published || JSON.stringify(published) !== JSON.stringify(doc.draft) };
}

export type TemplateDraftInput = {
  name?: string;
  description?: string | null;
  gameId?: string | null;
  visibility?: TemplateVisibility;
  draft?: unknown;
};

/** Enregistre le brouillon. Il peut avoir des défauts : seule la publication les refuse. */
export async function saveTemplateDraft(id: string, ownerId: string, input: TemplateDraftInput): Promise<{ issues: TemplateIssue[] }> {
  const doc = await findTemplate(id);
  if (!doc || doc.deleted || doc.ownerId.toString() !== ownerId) throw new SheetTemplateError("Modèle introuvable.", 404);
  const set: Document = { updatedAt: new Date() };
  const unset: Document = {};
  if (input.name !== undefined) set.name = input.name.trim().slice(0, 80) || doc.name;
  if (input.description !== undefined) {
    if (input.description) set.description = input.description.trim().slice(0, 500);
    else unset.description = "";
  }
  if (input.gameId !== undefined) {
    if (input.gameId && ObjectId.isValid(input.gameId)) set.gameId = new ObjectId(input.gameId);
    else unset.gameId = "";
  }
  if (input.visibility) set.visibility = input.visibility;
  let draft = doc.draft as TemplateBody;
  if (input.draft !== undefined) {
    const parsed = templateBodySchema.safeParse(input.draft);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new SheetTemplateError(`Modèle invalide : ${issue?.path.join(".")} — ${issue?.message}`, 400);
    }
    draft = parsed.data;
    set.draft = draft;
  }
  await db.collection(TEMPLATES).updateOne({ _id: doc._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  return { issues: validateTemplate(draft) };
}

/** Publie le brouillon : fige une version, que les fiches peuvent adopter. */
export async function publishTemplate(id: string, ownerId: string): Promise<{ version: number }> {
  const doc = await findTemplate(id);
  if (!doc || doc.deleted || doc.ownerId.toString() !== ownerId) throw new SheetTemplateError("Modèle introuvable.", 404);
  const draft = templateBodySchema.parse(doc.draft);
  const issues = validateTemplate(draft);
  if (issues.length) throw new SheetTemplateError("Le modèle a des défauts à corriger avant publication.", 422, issues);
  const previous = doc.version ? await getTemplateBody({ id, version: doc.version }) : null;
  if (previous && JSON.stringify(previous) === JSON.stringify(draft)) return { version: doc.version };
  const version = (doc.version ?? 0) + 1;
  await db.collection(VERSIONS).insertOne({
    templateId: doc._id,
    version,
    body: draft,
    changes: previous ? diffTemplates(previous, draft) : [],
    publishedAt: new Date(),
  });
  await db.collection(TEMPLATES).updateOne({ _id: doc._id, version: doc.version ?? 0 }, { $set: { version, updatedAt: new Date() } });
  return { version };
}

/**
 * Retire un modèle. Ses versions restent : les fiches qui les utilisent
 * continuent de s'afficher.
 */
export async function deleteTemplate(id: string, ownerId: string): Promise<void> {
  const doc = await findTemplate(id);
  if (!doc || doc.deleted || doc.ownerId.toString() !== ownerId) throw new SheetTemplateError("Modèle introuvable.", 404);
  await db.collection(TEMPLATES).updateOne({ _id: doc._id }, { $set: { deleted: true, visibility: "private", updatedAt: new Date() } });
}

/** Une fiche de plus (ou de moins) utilise ce modèle. */
export async function countTemplateUse(id: string, by: 1 | -1): Promise<void> {
  if (isOfficialTemplateId(id) || !ObjectId.isValid(id)) return;
  await db.collection(TEMPLATES).updateOne({ _id: new ObjectId(id) }, { $inc: { usageCount: by } });
}

/** Le nom d'un modèle, pour les listes de fiches. */
export async function templateNames(ids: string[], locale?: string): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const lang = officialLocale(locale);
  for (const id of ids) {
    const official = isOfficialTemplateId(id) ? getOfficialTemplate(id) : undefined;
    if (official) names.set(id, official.name[lang]);
  }
  const others = [...new Set(ids)].filter((id) => !names.has(id) && ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (others.length) {
    const docs = await db.collection(TEMPLATES).find({ _id: { $in: others } }, { projection: { name: 1 } }).toArray();
    for (const doc of docs) names.set(doc._id.toString(), doc.name);
  }
  return names;
}

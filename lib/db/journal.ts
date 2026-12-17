import 'server-only';

import { ObjectId, type Document, type WithId } from "mongodb";
import db from "@/lib/mongodb";
import { getUsersByIds } from "@/lib/db/users";
import { memberCampaign as findMemberCampaign } from "@/lib/db/campaigns";
import type { Campaign } from "@/lib/types/Character";
import type { JournalCampaignInfo, JournalChoices, JournalKind, JournalNote, JournalPage, JournalVisibility } from "@/lib/types/Journal";

const NOTES = "journal-notes";
export const JOURNAL_TEXT_MAX = 4000;
const PAGE_LIMIT = 500;

export class JournalError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "JournalError";
    this.status = status;
  }
}

/** Le personnage, s'il est à moi : seul son propriétaire tient son carnet. */
async function ownCharacter(characterId: string, userId: string): Promise<{ id: ObjectId; name: string; campaignId?: string } | null> {
  if (!ObjectId.isValid(characterId)) return null;
  const doc = await db
    .collection("characters")
    // Le propriétaire d'une fiche est rangé en ObjectId (identifiant better-auth).
    .findOne({ _id: new ObjectId(characterId), ownerId: ObjectId.isValid(userId) ? { $in: [new ObjectId(userId), userId] } : userId, deleted: { $ne: true } }, { projection: { name: 1, campaignId: 1 } });
  return doc ? { id: doc._id, name: (doc.name as string) ?? "", ...(doc.campaignId ? { campaignId: doc.campaignId.toString() } : {}) } : null;
}

/** La campagne, si j'en suis : membre de son groupe, ou joueur d'une campagne entre amis. */
async function memberCampaign(campaignId: string, userId: string): Promise<{ campaign: Campaign; playGroupName: string } | null> {
  const found = await findMemberCampaign(campaignId, userId);
  return found ? { campaign: found.campaign, playGroupName: found.role.playGroupName ?? "" } : null;
}

function campaignInfo(campaign: Campaign, playGroupName: string, userId: string): JournalCampaignInfo {
  return {
    id: campaign.id,
    name: campaign.name,
    ...(campaign.playGroupId ? { playGroupId: campaign.playGroupId } : {}),
    ...(playGroupName ? { playGroupName } : {}),
    gmUserId: campaign.gmUserId,
    ...(campaign.gmName ? { gmName: campaign.gmName } : {}),
    currentSession: (campaign.sessionCount ?? 0) + 1,
    isGm: campaign.gmUserId === userId,
  };
}

async function toNotes(docs: WithId<Document>[]): Promise<JournalNote[]> {
  const users = await getUsersByIds([...new Set(docs.map((doc) => doc.authorId as string))]);
  const names = new Map(users.map((user) => [user.id, user.displayName || user.username || ""]));
  return docs.map((doc) => ({
    id: doc._id.toString(),
    authorId: doc.authorId,
    ...(names.get(doc.authorId) ? { authorName: names.get(doc.authorId) } : {}),
    ...(doc.characterId ? { characterId: doc.characterId.toString() } : {}),
    ...(doc.characterName ? { characterName: doc.characterName } : {}),
    ...(doc.campaignId ? { campaignId: doc.campaignId.toString(), session: doc.session ?? 1 } : {}),
    kind: doc.kind ?? "note",
    text: doc.text ?? "",
    visibility: doc.visibility === "table" ? "table" : "private",
    createdAt: (doc.createdAt as Date).toISOString(),
    updatedAt: (doc.updatedAt as Date).toISOString(),
  }));
}

/** Le carnet d'un personnage : ses notes qui ne sont dans aucun journal, les plus récentes d'abord. */
export async function getCharacterNotebook(characterId: string, userId: string): Promise<JournalPage> {
  const character = await ownCharacter(characterId, userId);
  if (!character) throw new JournalError("Personnage introuvable.", 404);
  const docs = await db
    .collection(NOTES)
    .find({ characterId: character.id, campaignId: { $exists: false } })
    .sort({ createdAt: -1 })
    .limit(PAGE_LIMIT + 1)
    .toArray();
  return {
    viewerId: userId,
    notes: await toNotes(docs.slice(0, PAGE_LIMIT)),
    character: { id: character.id.toString(), name: character.name },
    ...(docs.length > PAGE_LIMIT ? { truncated: true } : {}),
  };
}

/**
 * Le journal d'une campagne, tel que je le vois : les notes partagées avec la
 * table, et les miennes. Une note privée n'est montrée à personne d'autre,
 * pas même au MJ.
 */
export async function getCampaignJournal(campaignId: string, userId: string): Promise<JournalPage> {
  const found = await memberCampaign(campaignId, userId);
  if (!found) throw new JournalError("Campagne introuvable.", 404);
  const docs = await db
    .collection(NOTES)
    .find({ campaignId: new ObjectId(found.campaign.id), $or: [{ visibility: "table" }, { authorId: userId }] })
    .sort({ session: -1, createdAt: -1 })
    .limit(PAGE_LIMIT + 1)
    .toArray();
  // Au-delà de PAGE_LIMIT, les plus anciennes séances ne sont pas chargées : on le dit.
  const truncated = docs.length > PAGE_LIMIT;
  return {
    viewerId: userId,
    notes: await toNotes(docs.slice(0, PAGE_LIMIT)),
    campaign: campaignInfo(found.campaign, found.playGroupName, userId),
    ...(truncated ? { truncated: true } : {}),
  };
}

export type JournalNoteInput = {
  characterId?: string;
  campaignId?: string;
  session?: number;
  kind?: JournalKind;
  text: string;
  visibility?: JournalVisibility;
};

function cleanText(text: string): string {
  const clean = text.trim().slice(0, JOURNAL_TEXT_MAX);
  if (!clean) throw new JournalError("La note est vide.");
  return clean;
}

/** Où une note peut aller dans un journal : une séance entre 1 et la séance en cours. */
function sessionFor(campaign: Campaign, requested?: number): number {
  const current = (campaign.sessionCount ?? 0) + 1;
  if (!requested) return current;
  return Math.min(Math.max(1, Math.floor(requested)), current);
}

/**
 * Écrit une note : dans le journal d'une campagne si `campaignId` est donné
 * (séance en cours par défaut), sinon dans le carnet du personnage.
 * Le résumé de séance (`recap`) est réservé au MJ et toujours partagé.
 */
export async function addJournalNote(userId: string, input: JournalNoteInput): Promise<JournalNote> {
  const text = cleanText(input.text);
  const kind = input.kind ?? "note";
  const character = input.characterId ? await ownCharacter(input.characterId, userId) : null;
  if (input.characterId && !character) throw new JournalError("Personnage introuvable.", 404);
  const now = new Date();
  const doc: Document = {
    authorId: userId,
    kind,
    text,
    visibility: input.visibility === "table" ? "table" : "private",
    createdAt: now,
    updatedAt: now,
  };
  if (character) {
    doc.characterId = character.id;
    doc.characterName = character.name;
  }
  if (input.campaignId) {
    const found = await memberCampaign(input.campaignId, userId);
    if (!found) throw new JournalError("Campagne introuvable.", 404);
    doc.campaignId = new ObjectId(found.campaign.id);
    doc.session = sessionFor(found.campaign, input.session);
    if (kind === "recap") {
      if (found.campaign.gmUserId !== userId) throw new JournalError("Seul le MJ écrit le résumé de séance.", 403);
      doc.visibility = "table";
    }
  } else {
    if (!character) throw new JournalError("Choisissez un carnet ou un journal.");
    if (kind === "recap") throw new JournalError("Le résumé de séance va dans le journal d'une campagne.");
    doc.visibility = "private";
  }
  const result = await db.collection(NOTES).insertOne(doc);
  return (await toNotes([{ ...doc, _id: result.insertedId }]))[0];
}

export type JournalNoteUpdate = {
  text?: string;
  kind?: JournalKind;
  visibility?: JournalVisibility;
  /** Mettre la note dans le journal de cette campagne (depuis un carnet, ou d'un journal à l'autre). */
  campaignId?: string;
  session?: number;
};

/** Seul l'auteur reprend sa note : texte, étiquette, partage, ou la range dans un journal. */
export async function updateJournalNote(noteId: string, userId: string, input: JournalNoteUpdate): Promise<JournalNote> {
  if (!ObjectId.isValid(noteId)) throw new JournalError("Note introuvable.", 404);
  const _id = new ObjectId(noteId);
  const doc = await db.collection(NOTES).findOne({ _id, authorId: userId });
  if (!doc) throw new JournalError("Note introuvable.", 404);
  const set: Document = { updatedAt: new Date() };
  if (input.text !== undefined) set.text = cleanText(input.text);
  if (input.kind) set.kind = input.kind;
  let campaignId: string | undefined = doc.campaignId?.toString();
  let campaign: Campaign | null = null;
  if (campaignId) {
    // Une note déjà dans un journal ne se reprend que si l'on est encore à cette table.
    const found = await memberCampaign(campaignId, userId);
    if (!found) throw new JournalError("Campagne introuvable.", 404);
    campaign = found.campaign;
  }
  let visibility: JournalVisibility | undefined = input.visibility;
  if (input.campaignId && input.campaignId !== campaignId) {
    const found = await memberCampaign(input.campaignId, userId);
    if (!found) throw new JournalError("Campagne introuvable.", 404);
    campaign = found.campaign;
    campaignId = campaign.id;
    set.campaignId = new ObjectId(campaign.id);
    set.session = sessionFor(campaign, input.session);
    // Une note qui change de table redevient privée, sauf choix explicite de l'auteur.
    visibility ??= "private";
  } else if (input.session !== undefined && campaign) {
    set.session = sessionFor(campaign, input.session);
  }
  const kind = (set.kind ?? doc.kind) as JournalKind;
  if (kind === "recap") {
    if (!campaign) throw new JournalError("Le résumé de séance va dans le journal d'une campagne.");
    if (campaign.gmUserId !== userId) throw new JournalError("Seul le MJ écrit le résumé de séance.", 403);
    set.visibility = "table";
  } else if (visibility) {
    // Un carnet reste privé : on ne partage qu'une note rangée dans un journal.
    set.visibility = campaignId ? visibility : "private";
  }
  const updated = await db.collection(NOTES).findOneAndUpdate({ _id, authorId: userId }, { $set: set }, { returnDocument: "after" });
  if (!updated) throw new JournalError("Note introuvable.", 404);
  return (await toNotes([updated]))[0];
}

export async function deleteJournalNote(noteId: string, userId: string): Promise<void> {
  if (!ObjectId.isValid(noteId)) throw new JournalError("Note introuvable.", 404);
  const result = await db.collection(NOTES).deleteOne({ _id: new ObjectId(noteId), authorId: userId });
  if (!result.deletedCount) throw new JournalError("Note introuvable.", 404);
}

export async function listJournalChoices(userId: string, characterId?: string): Promise<JournalChoices> {
  const character = characterId ? await ownCharacter(characterId, userId) : null;
  const groups = await db.collection("playGroups").find({ "members.userId": userId }, { projection: { id: 1, name: 1 } }).toArray();
  const names = new Map(groups.map((group) => [group.id as string, group.name as string]));
  // Les campagnes de mes groupes, et celles entre amis dont je suis joueur.
  const mine: Document[] = [{ "members.userId": userId }, ...(names.size ? [{ playGroupId: { $in: [...names.keys()] } }] : [])];
  const docs = await db
    .collection("campaigns")
    .find({ $and: [{ $or: mine }, { $or: [{ status: "active" }, ...(character?.campaignId ? [{ _id: new ObjectId(character.campaignId) }] : [])] }] })
    .sort({ updatedAt: -1 })
    .limit(100)
    .project({ name: 1, playGroupId: 1 })
    .toArray();
  const campaigns = docs
    .map((doc) => ({ id: doc._id.toString(), name: doc.name as string, playGroupName: (doc.playGroupId && names.get(doc.playGroupId)) || "", linked: doc._id.toString() === character?.campaignId }))
    .sort((a, b) => Number(b.linked) - Number(a.linked));
  return { ...(character ? { character: { id: character.id.toString(), name: character.name, ...(character.campaignId ? { campaignId: character.campaignId } : {}) } } : {}), campaigns };
}

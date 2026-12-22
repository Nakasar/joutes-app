import 'server-only';

// Le suivi d'un tournoi : annonces, journal d'activité, pénalités, notes et
// hauts faits.

import db from "@/lib/mongodb";
import { ClientSession, ObjectId, WithId } from "mongodb";
import {
  TournamentActivity,
  TournamentActivityDb,
  TournamentActivityType,
  TournamentAnnouncement,
  TournamentAnnouncementDb,
  TournamentAnnouncementLevel,
  TournamentFeatAward,
  TournamentFeatAwardDb,
  TournamentMatchDb,
  TournamentNote,
  TournamentNoteDb,
  TournamentPenalty,
  TournamentPenaltyDb,
  TournamentPenaltyType,
} from "@/lib/types/Tournament";
import { getPlayerById, updatePlayer } from "@/lib/db/tournaments/players";
import {
  ACTIVITY,
  ACTIVITY_KEEP,
  ANNOUNCEMENTS,
  FEAT_AWARDS,
  MATCHES,
  NOTES,
  parseObjectId,
  PENALTIES,
  TournamentError,
} from "@/lib/db/tournaments/shared";

// =====================
// ANNOUNCEMENTS & TIMER
// =====================

function toAnnouncement(doc: WithId<TournamentAnnouncementDb>): TournamentAnnouncement {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    message: doc.message,
    level: doc.level,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
  };
}

export async function listAnnouncements(tournamentId: string): Promise<TournamentAnnouncement[]> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const docs = await db
    .collection<TournamentAnnouncementDb>(ANNOUNCEMENTS)
    .find({ tournamentId: _id })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(toAnnouncement);
}

export async function createAnnouncement(
  tournamentId: string,
  data: { message: string; level: TournamentAnnouncementLevel; createdBy: string }
): Promise<TournamentAnnouncement> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const doc: TournamentAnnouncementDb = {
    tournamentId: _id,
    message: data.message,
    level: data.level,
    createdBy: data.createdBy,
    createdAt: new Date(),
  };
  const result = await db.collection<TournamentAnnouncementDb>(ANNOUNCEMENTS).insertOne(doc);
  return toAnnouncement({ ...doc, _id: result.insertedId });
}

export async function deleteAnnouncement(tournamentId: string, announcementId: string): Promise<void> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const aId = parseObjectId(announcementId, "Annonce");
  const result = await db
    .collection<TournamentAnnouncementDb>(ANNOUNCEMENTS)
    .deleteOne({ _id: aId, tournamentId: tId });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Annonce non trouvée");
  }
}

// ==================================
// JOURNAL D'ACTIVITÉ
// ==================================

function toActivity(doc: WithId<TournamentActivityDb>): TournamentActivity {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    type: doc.type,
    params: doc.params ?? {},
    actorLabel: doc.actorLabel,
    createdAt: doc.createdAt,
  };
}

/**
 * Enregistre un événement dans le journal d'activité du tournoi.
 *
 * Volontairement tolérant aux pannes : le journal est un confort d'affichage
 * pour l'organisation, jamais une source de vérité. Une écriture en échec est
 * tracée mais n'interrompt pas l'action métier qui l'a déclenchée — appeler
 * cette fonction ne peut donc pas faire échouer un rapport de résultat.
 */
export async function recordActivity(
  tournamentId: string,
  type: TournamentActivityType,
  params: Record<string, string | number> = {},
  actorLabel?: string
): Promise<void> {
  try {
    const _id = parseObjectId(tournamentId, "Tournoi");
    const coll = db.collection<TournamentActivityDb>(ACTIVITY);
    await coll.insertOne({
      tournamentId: _id,
      type,
      params,
      actorLabel,
      createdAt: new Date(),
    });
    // Purge des événements au-delà de la fenêtre conservée.
    const stale = await coll
      .find({ tournamentId: _id }, { projection: { _id: 1 } })
      .sort({ createdAt: -1 })
      .skip(ACTIVITY_KEEP)
      .toArray();
    if (stale.length > 0) {
      await coll.deleteMany({ _id: { $in: stale.map((d) => d._id) } });
    }
  } catch (error) {
    console.error("Impossible d'enregistrer l'activité du tournoi:", error);
  }
}

export async function listActivity(tournamentId: string, limit = 30): Promise<TournamentActivity[]> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const docs = await db
    .collection<TournamentActivityDb>(ACTIVITY)
    .find({ tournamentId: _id })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), ACTIVITY_KEEP))
    .toArray();
  return docs.map(toActivity);
}

// ==================================
// PÉNALITÉS ET NOTES INTERNES
// ==================================

function toPenalty(doc: WithId<TournamentPenaltyDb>): TournamentPenalty {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    playerId: doc.playerId.toString(),
    type: doc.type,
    reason: doc.reason,
    roundId: doc.roundId,
    roundNumber: doc.roundNumber,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
  };
}

function toFeatAward(doc: WithId<TournamentFeatAwardDb>): TournamentFeatAward {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    playerId: doc.playerId.toString(),
    featId: doc.featId,
    matchId: doc.matchId?.toString(),
    roundNumber: doc.roundNumber,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
  };
}

function toNote(doc: WithId<TournamentNoteDb>): TournamentNote {
  return {
    id: doc._id.toString(),
    tournamentId: doc.tournamentId.toString(),
    playerId: doc.playerId.toString(),
    content: doc.content,
    roundNumber: doc.roundNumber,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
  };
}

// Pénalités du tournoi entier, ou d'un seul joueur quand `playerId` est fourni.
// La liste complète alimente le drapeau ⚑ de la liste des joueurs sans avoir à
// interroger la fiche de chacun.
export async function listPenalties(
  tournamentId: string,
  playerId?: string
): Promise<TournamentPenalty[]> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const filter: Record<string, unknown> = { tournamentId: tId };
  if (playerId) filter.playerId = parseObjectId(playerId, "Joueur");
  const docs = await db
    .collection<TournamentPenaltyDb>(PENALTIES)
    .find(filter)
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(toPenalty);
}

export async function createPenalty(
  tournamentId: string,
  playerId: string,
  data: {
    type: TournamentPenaltyType;
    reason?: string;
    roundId?: string;
    roundNumber?: number;
    createdBy: string;
  }
): Promise<TournamentPenalty> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");

  const player = await getPlayerById(tournamentId, playerId);
  if (!player) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }

  const doc: TournamentPenaltyDb = {
    tournamentId: tId,
    playerId: pId,
    type: data.type,
    reason: data.reason,
    roundId: data.roundId,
    roundNumber: data.roundNumber,
    createdBy: data.createdBy,
    createdAt: new Date(),
  };
  const result = await db.collection<TournamentPenaltyDb>(PENALTIES).insertOne(doc);

  // Une disqualification retire le joueur du tournoi : il ne doit plus être
  // apparié aux rondes suivantes.
  if (data.type === "disqualification" && player.status !== "dropped") {
    await updatePlayer(tournamentId, playerId, { status: "dropped" });
  }

  return toPenalty({ ...doc, _id: result.insertedId });
}

export async function deletePenalty(tournamentId: string, penaltyId: string): Promise<void> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const id = parseObjectId(penaltyId, "Pénalité");
  const result = await db
    .collection<TournamentPenaltyDb>(PENALTIES)
    .deleteOne({ _id: id, tournamentId: tId });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Pénalité non trouvée");
  }
}

export async function listNotes(tournamentId: string, playerId: string): Promise<TournamentNote[]> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");
  const docs = await db
    .collection<TournamentNoteDb>(NOTES)
    .find({ tournamentId: tId, playerId: pId })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(toNote);
}

export async function createNote(
  tournamentId: string,
  playerId: string,
  data: { content: string; roundNumber?: number; createdBy: string }
): Promise<TournamentNote> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");

  const player = await getPlayerById(tournamentId, playerId);
  if (!player) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }

  const doc: TournamentNoteDb = {
    tournamentId: tId,
    playerId: pId,
    content: data.content,
    roundNumber: data.roundNumber,
    createdBy: data.createdBy,
    createdAt: new Date(),
  };
  const result = await db.collection<TournamentNoteDb>(NOTES).insertOne(doc);
  return toNote({ ...doc, _id: result.insertedId });
}

export async function deleteNote(tournamentId: string, noteId: string): Promise<void> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const id = parseObjectId(noteId, "Note");
  const result = await db.collection<TournamentNoteDb>(NOTES).deleteOne({ _id: id, tournamentId: tId });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Note non trouvée");
  }
}

// ---------------------------------------------------------------------------
// HAUTS FAITS (tournoi rattaché à une ligue)
// ---------------------------------------------------------------------------

/**
 * Hauts faits d'un tournoi, éventuellement restreints à un joueur ou à un
 * match. La liste complète alimente les compteurs affichés dans la ronde sans
 * avoir à interroger la fiche de chaque joueur.
 */
export async function listFeatAwards(
  tournamentId: string,
  filter?: { playerId?: string; matchId?: string }
): Promise<TournamentFeatAward[]> {
  const query: Record<string, unknown> = { tournamentId: parseObjectId(tournamentId, "Tournoi") };
  if (filter?.playerId) query.playerId = parseObjectId(filter.playerId, "Joueur");
  if (filter?.matchId) query.matchId = parseObjectId(filter.matchId, "Match");

  const docs = await db
    .collection<TournamentFeatAwardDb>(FEAT_AWARDS)
    .find(query)
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(toFeatAward);
}

/**
 * Attribue un haut fait. Le `featId` n'est pas validé ici : le catalogue
 * appartient à la ligue, et cette couche ignore tout des ligues — la route
 * appelante s'en charge, comme elle le fait déjà pour la liaison à un événement.
 */
export async function createFeatAward(
  tournamentId: string,
  playerId: string,
  data: { featId: string; matchId?: string; roundNumber?: number; createdBy: string }
): Promise<TournamentFeatAward> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");

  const player = await getPlayerById(tournamentId, playerId);
  if (!player) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }

  const doc: TournamentFeatAwardDb = {
    tournamentId: tId,
    playerId: pId,
    featId: data.featId,
    matchId: data.matchId ? parseObjectId(data.matchId, "Match") : undefined,
    roundNumber: data.roundNumber,
    createdBy: data.createdBy,
    createdAt: new Date(),
  };
  const result = await db.collection<TournamentFeatAwardDb>(FEAT_AWARDS).insertOne(doc);
  return toFeatAward({ ...doc, _id: result.insertedId });
}

export async function deleteFeatAward(
  tournamentId: string,
  awardId: string,
  // Joueur attendu, tiré du chemin de la route. Le filtre le vérifie plutôt que
  // de faire confiance à l'appelant : une URL cohérente vaut mieux qu'une URL
  // dont seule une partie compte.
  playerId?: string
): Promise<void> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const id = parseObjectId(awardId, "Haut fait");
  const filter: Record<string, unknown> = { _id: id, tournamentId: tId };
  if (playerId) filter.playerId = parseObjectId(playerId, "Joueur");

  const result = await db.collection<TournamentFeatAwardDb>(FEAT_AWARDS).deleteOne(filter);
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Haut fait non trouvé");
  }
}

/**
 * Retire les hauts faits attribués aux tables sur le point de disparaître.
 * Supprimer un match, c'est défaire ce qui s'y est joué : le haut fait décerné
 * à cette table part avec elle, sans quoi il créditerait la ligue au nom d'un
 * match qui n'existe plus.
 */
export async function deleteFeatAwardsOfMatches(
  tournamentId: ObjectId,
  matchFilter: Record<string, unknown>,
  session?: ClientSession
): Promise<void> {
  const matchIds = await db
    .collection<TournamentMatchDb>(MATCHES)
    .find(matchFilter, { projection: { _id: 1 }, session })
    .map((doc) => doc._id)
    .toArray();
  if (matchIds.length === 0) return;
  await db
    .collection(FEAT_AWARDS)
    .deleteMany({ tournamentId, matchId: { $in: matchIds } }, { session });
}

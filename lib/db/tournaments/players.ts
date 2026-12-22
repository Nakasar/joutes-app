import 'server-only';

// Joueurs : inscription, pointage, import depuis un évènement, retrait.

import crypto from "crypto";
import db from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import {
  Tournament,
  TournamentMatchDb,
  TournamentPlayer,
  TournamentPlayerDb,
  TournamentPlayerStatus,
} from "@/lib/types/Tournament";
import {
  createInvitedUserByEmail,
  getUserByEmail,
  getUserByUsernameAndDiscriminator,
  getUserDiscriminator,
} from "@/lib/db/users";
import {
  EMAIL_REGEX,
  FEAT_AWARDS,
  MATCHES,
  parseObjectId,
  PLAYERS,
  PUZZLE_SEATS,
  toPlayer,
  TournamentError,
} from "@/lib/db/tournaments/shared";

// =====================
// PLAYERS
// =====================

export async function listPlayers(tournamentId: string): Promise<TournamentPlayer[]> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const docs = await db
    .collection<TournamentPlayerDb>(PLAYERS)
    .find({ tournamentId: _id })
    .sort({ seed: 1, createdAt: 1 })
    .toArray();
  return docs.map(toPlayer);
}

export async function getPlayerById(tournamentId: string, playerId: string): Promise<TournamentPlayer | null> {
  if (!ObjectId.isValid(tournamentId) || !ObjectId.isValid(playerId)) return null;
  const doc = await db.collection<TournamentPlayerDb>(PLAYERS).findOne({
    _id: new ObjectId(playerId),
    tournamentId: new ObjectId(tournamentId),
  });
  return doc ? toPlayer(doc) : null;
}

// Nombre à 4 chiffres (1000–9999) attribué à un invité pour le distinguer d'un
// éventuel homonyme. On retente quelques fois pour éviter une collision sur un
// même (displayName, discriminator) dans le tournoi.
async function generateGuestDiscriminator(
  tournamentId: ObjectId,
  displayName: string
): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = String(Math.floor(1000 + Math.random() * 9000));
    const clash = await db.collection<TournamentPlayerDb>(PLAYERS).findOne({
      tournamentId,
      displayName,
      discriminator: candidate,
    });
    if (!clash) return candidate;
  }
  throw new TournamentError(
    "conflict",
    "Impossible d'attribuer un identifiant unique à ce joueur invité"
  );
}

export async function addPlayer(
  tournamentId: string,
  data: {
    displayName: string;
    userId?: string;
    seed?: number;
    addedBy: string;
    status?: TournamentPlayer["status"];
  }
): Promise<TournamentPlayer> {
  const _id = parseObjectId(tournamentId, "Tournoi");

  if (data.userId) {
    const existing = await db
      .collection<TournamentPlayerDb>(PLAYERS)
      .findOne({ tournamentId: _id, userId: data.userId });
    if (existing) {
      throw new TournamentError("conflict", "Ce joueur est déjà inscrit au tournoi");
    }
  }

  // Discriminateur affiché à côté du nom : repris du compte pour un joueur
  // connecté, sinon nombre à 4 chiffres aléatoire pour un invité (différencie
  // les homonymes).
  const discriminator = data.userId
    ? (await getUserDiscriminator(data.userId)) ?? undefined
    : await generateGuestDiscriminator(_id, data.displayName);

  const doc: TournamentPlayerDb = {
    tournamentId: _id,
    userId: data.userId,
    displayName: data.displayName,
    discriminator,
    seed: data.seed,
    status: data.status ?? "registered",
    syncKey: `tpsk_${crypto.randomBytes(24).toString("hex")}`,
    addedBy: data.addedBy,
    createdAt: new Date(),
  };

  const result = await db.collection<TournamentPlayerDb>(PLAYERS).insertOne(doc);
  return toPlayer({ ...doc, _id: result.insertedId });
}

/**
 * Ajoute un joueur à partir d'un identifiant libre :
 * - `username#discriminator` → utilisateur recherché par tag ; s'il n'existe
 *   pas, erreur (un discriminateur explicite désigne un compte précis).
 * - email → utilisateur recherché par email ; s'il n'existe pas, un compte
 *   invité est créé avant d'inscrire le joueur.
 * - sinon (simple nom) → joueur invité sans compte.
 */
export async function addPlayerByIdentifier(
  tournamentId: string,
  data: { identifier: string; seed?: number; addedBy: string }
): Promise<TournamentPlayer> {
  const identifier = data.identifier.trim();

  // Tag username#discriminator : le discriminateur désigne un compte précis.
  const hashIndex = identifier.indexOf("#");
  if (hashIndex !== -1) {
    const displayName = identifier.slice(0, hashIndex).trim();
    const discriminator = identifier.slice(hashIndex + 1).trim();
    // Format strict : un seul '#', un discriminateur à exactement 4 chiffres.
    // Sinon on renvoie une erreur de format claire plutôt qu'un 404 ambigu.
    if (!displayName || !/^\d{4}$/.test(discriminator)) {
      throw new TournamentError("invalid", "Tag invalide : utilisez le format username#0000");
    }
    const user = await getUserByUsernameAndDiscriminator(displayName, discriminator);
    if (!user) {
      throw new TournamentError("not-found", `Utilisateur ${identifier} non trouvé`);
    }
    return addPlayer(tournamentId, {
      displayName: user.displayName || user.username,
      userId: user.id,
      seed: data.seed,
      addedBy: data.addedBy,
    });
  }

  // Email : utilisateur existant, ou création d'un compte invité.
  if (EMAIL_REGEX.test(identifier)) {
    const existing = await getUserByEmail(identifier);
    const user = existing ?? (await createInvitedUserByEmail(identifier, "tournament-invite"));
    return addPlayer(tournamentId, {
      displayName: user.displayName || user.username,
      userId: user.id,
      seed: data.seed,
      addedBy: data.addedBy,
    });
  }

  // Simple nom d'utilisateur → invité sans compte.
  return addPlayer(tournamentId, {
    displayName: identifier,
    seed: data.seed,
    addedBy: data.addedBy,
  });
}

/**
 * Résout une clé de synchronisation joueur (tpsk_...) vers le joueur qui la
 * porte, tous tournois confondus. La clé est le secret : pas d'autre
 * authentification requise.
 */
export async function getPlayerBySyncKey(syncKey: string): Promise<TournamentPlayer | null> {
  if (!syncKey.startsWith("tpsk_")) return null;
  const doc = await db.collection<TournamentPlayerDb>(PLAYERS).findOne({ syncKey });
  return doc ? toPlayer(doc) : null;
}

/**
 * Auto-inscription d'un joueur à un tournoi via son code de participation.
 * - Avec un compte (userId) : lié au compte ; si déjà inscrit, renvoie
 *   l'inscription existante (idempotent).
 * - Sans compte : ajouté comme invité (displayName requis).
 * Le statut dépend du mode pré-inscription du tournoi (PRE-REGISTERED sinon
 * REGISTERED).
 */
export async function joinTournament(
  tournament: Tournament,
  data: { userId?: string; displayName?: string }
): Promise<{ player: TournamentPlayer; alreadyJoined: boolean }> {
  if (tournament.status === "completed") {
    throw new TournamentError("conflict", "Ce tournoi est terminé : les inscriptions sont closes");
  }

  const status: TournamentPlayer["status"] = tournament.settings.preRegistration
    ? "pre-registered"
    : "registered";

  if (data.userId) {
    const existing = await db.collection<TournamentPlayerDb>(PLAYERS).findOne({
      tournamentId: new ObjectId(tournament.id),
      userId: data.userId,
    });
    if (existing) return { player: toPlayer(existing), alreadyJoined: true };

    const player = await addPlayer(tournament.id, {
      displayName: data.displayName?.trim() || "Joueur",
      userId: data.userId,
      addedBy: data.userId,
      status,
    });
    return { player, alreadyJoined: false };
  }

  const name = data.displayName?.trim();
  if (!name) {
    throw new TournamentError("invalid", "Un nom d'utilisateur est requis pour rejoindre sans compte");
  }
  const player = await addPlayer(tournament.id, {
    displayName: name,
    addedBy: "self-join",
    status,
  });
  return { player, alreadyJoined: false };
}

/**
 * Recopie le pointage de l'accueil d'un événement sur le joueur du tournoi lié
 * qui porte ce compte. Ne fait rien si le compte n'est pas joueur, et garde
 * l'heure d'un pointage déjà fait au tournoi.
 */
export async function setPlayerCheckInForUser(
  tournamentId: string,
  userId: string,
  checkedIn: boolean
): Promise<boolean> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const result = checkedIn
    ? await db.collection<TournamentPlayerDb>(PLAYERS).updateOne(
        { tournamentId: tId, userId, checkedInAt: { $exists: false } },
        { $set: { checkedInAt: new Date() } }
      )
    : await db.collection<TournamentPlayerDb>(PLAYERS).updateOne(
        { tournamentId: tId, userId },
        { $unset: { checkedInAt: "" } }
      );
  return result.modifiedCount > 0;
}

export async function updatePlayer(
  tournamentId: string,
  playerId: string,
  updates: {
    displayName?: string;
    seed?: number | null;
    fixedTableNumber?: number | null;
    status?: TournamentPlayer["status"];
    // true pointe le joueur présent (horodaté maintenant), false annule.
    checkedIn?: boolean;
  }
): Promise<TournamentPlayer> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");

  const set: Record<string, unknown> = {};
  const unset: Record<string, ""> = {};
  if (updates.displayName !== undefined) set.displayName = updates.displayName;
  if (updates.seed === null) {
    unset.seed = "";
  } else if (updates.seed !== undefined) {
    set.seed = updates.seed;
  }
  if (updates.fixedTableNumber === null) {
    unset.fixedTableNumber = "";
  } else if (updates.fixedTableNumber !== undefined) {
    set.fixedTableNumber = updates.fixedTableNumber;
  }
  if (updates.status !== undefined) set.status = updates.status;
  if (updates.checkedIn === true) {
    set.checkedInAt = new Date();
  } else if (updates.checkedIn === false) {
    unset.checkedInAt = "";
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;
  if (Object.keys(update).length === 0) {
    const current = await getPlayerById(tournamentId, playerId);
    if (!current) throw new TournamentError("not-found", "Joueur non trouvé");
    return current;
  }

  const result = await db.collection<TournamentPlayerDb>(PLAYERS).findOneAndUpdate(
    { _id: pId, tournamentId: tId },
    update,
    { returnDocument: "after" }
  );

  if (!result) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }
  return toPlayer(result);
}

// Participant d'un événement candidat à l'import dans le tournoi lié, avec le
// statut de joueur de tournoi déduit de son statut d'inscription à l'événement.
export type EventImportCandidate = {
  userId?: string;
  displayName: string;
  status: TournamentPlayerStatus;
};

export type EventImportPlan = {
  // Participants absents du tournoi, à inscrire avec leur statut.
  toAdd: { displayName: string; userId?: string; status: TournamentPlayerStatus }[];
  // Joueurs déjà inscrits dont le statut va changer.
  toUpdate: {
    playerId: string;
    displayName: string;
    discriminator?: string;
    currentStatus: TournamentPlayerStatus;
    newStatus: TournamentPlayerStatus;
  }[];
  // Joueurs déjà inscrits dont le statut est déjà le bon.
  unchangedCount: number;
  // Nombre total de joueurs actuellement inscrits au tournoi.
  existingPlayersCount: number;
};

/**
 * Calcule le plan d'import des participants d'un événement dans le tournoi :
 * rapprochement par userId (comptes) puis par nom affiché (invités, insensible
 * à la casse). Ne modifie rien : sert d'aperçu avant applyEventPlayersImport.
 */
export async function planEventPlayersImport(
  tournamentId: string,
  candidates: EventImportCandidate[]
): Promise<EventImportPlan> {
  const players = await listPlayers(tournamentId);
  const byUserId = new Map(players.filter((p) => p.userId).map((p) => [p.userId as string, p]));
  const byName = new Map(players.map((p) => [p.displayName.trim().toLowerCase(), p]));

  const plan: EventImportPlan = {
    toAdd: [],
    toUpdate: [],
    unchangedCount: 0,
    existingPlayersCount: players.length,
  };
  const matchedPlayerIds = new Set<string>();
  // Candidats déjà planifiés (par compte ou par nom normalisé) : un même
  // participant présent deux fois (ex. compte + invité) n'est traité qu'une
  // seule fois au lieu de produire un ajout en doublon qui échouerait.
  const plannedKeys = new Set<string>();

  for (const candidate of candidates) {
    const normalizedName = candidate.displayName.trim().toLowerCase();
    const candidateKey = candidate.userId ?? `name:${normalizedName}`;
    if (plannedKeys.has(candidateKey)) continue;
    plannedKeys.add(candidateKey);

    const existing = (candidate.userId && byUserId.get(candidate.userId)) || byName.get(normalizedName);
    if (!existing) {
      plan.toAdd.push({
        displayName: candidate.displayName,
        userId: candidate.userId,
        status: candidate.status,
      });
      continue;
    }
    // Joueur déjà rapproché par un candidat précédent : doublon, ignoré.
    if (matchedPlayerIds.has(existing.id)) continue;
    matchedPlayerIds.add(existing.id);
    if (existing.status === candidate.status) {
      plan.unchangedCount++;
    } else {
      plan.toUpdate.push({
        playerId: existing.id,
        displayName: existing.displayName,
        discriminator: existing.discriminator,
        currentStatus: existing.status,
        newStatus: candidate.status,
      });
    }
  }

  return plan;
}

/**
 * Applique l'import des participants d'un événement : inscrit les absents avec
 * leur statut et aligne le statut des joueurs déjà inscrits. Le plan est
 * recalculé au moment de l'application (l'aperçu peut dater).
 */
export async function applyEventPlayersImport(
  tournamentId: string,
  candidates: EventImportCandidate[],
  addedBy: string
): Promise<{ added: number; updated: number; unchangedCount: number }> {
  const plan = await planEventPlayersImport(tournamentId, candidates);

  for (const entry of plan.toAdd) {
    await addPlayer(tournamentId, {
      displayName: entry.displayName,
      userId: entry.userId,
      status: entry.status,
      addedBy,
    });
  }
  for (const entry of plan.toUpdate) {
    await updatePlayer(tournamentId, entry.playerId, { status: entry.newStatus });
  }

  return {
    added: plan.toAdd.length,
    updated: plan.toUpdate.length,
    unchangedCount: plan.unchangedCount,
  };
}

export async function removePlayer(tournamentId: string, playerId: string): Promise<void> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");

  const hasMatches = await db.collection<TournamentMatchDb>(MATCHES).findOne({
    tournamentId: tId,
    "players.playerId": playerId,
  });
  if (hasMatches) {
    throw new TournamentError(
      "conflict",
      "Ce joueur a déjà des matchs : marquez-le comme 'dropped' plutôt que de le supprimer"
    );
  }

  const result = await db.collection<TournamentPlayerDb>(PLAYERS).deleteOne({ _id: pId, tournamentId: tId });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }

  // Les hauts faits suivent le joueur : sans lui, ils ne créditeraient personne
  // à la clôture et resteraient affichés dans les compteurs de la ronde.
  await db.collection(FEAT_AWARDS).deleteMany({ tournamentId: tId, playerId: pId });
  // Sa table de puzzle aussi : elle bloquerait sinon un numéro pour personne.
  await db.collection(PUZZLE_SEATS).deleteMany({ tournamentId: tId, playerId: pId });
}

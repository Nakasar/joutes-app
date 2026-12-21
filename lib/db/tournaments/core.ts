import 'server-only';

// Le tournoi lui-même : création, lecture, réglages, suppression, codes, droits
// de lecture et de gestion, équipe d'arbitrage, rattachement à une ligue.

import db from "@/lib/mongodb";
import { deleteJoutesResults } from "@/lib/db/tournament-results";
import { joutesSourceRef } from "@/lib/tournaments/results";
import { ObjectId, WithId } from "mongodb";
import {
  Tournament,
  TournamentDb,
  TournamentMatchDb,
  TournamentPhase,
  TournamentPhaseDb,
  TournamentPhaseType,
  TournamentPlayer,
  TournamentPlayerDb,
  TournamentRound,
  TournamentRoundDb,
  TournamentStatus,
} from "@/lib/types/Tournament";
import { resolveCurrentRound, resolveDisplayPhase } from "@/lib/tournaments/current-round";
import { getUserByEmail, getUserByUsernameAndDiscriminator, getUsersByIds } from "@/lib/db/users";
import { escapeRegex } from "@/lib/utils/regex";
import { listPlayers } from "@/lib/db/tournaments/players";
import {
  ACTIVITY,
  ANNOUNCEMENTS,
  FEAT_AWARDS,
  generateJoinCodeValue,
  generateLiveCodeValue,
  isDuplicateKeyError,
  MATCHES,
  NOTES,
  parseObjectId,
  PENALTIES,
  PHASES,
  PLAYERS,
  PUZZLE_RESULTS,
  PUZZLE_SEATS,
  ROUNDS,
  toPhase,
  toPlayer,
  toRound,
  toTournament,
  TournamentError,
  TOURNAMENTS,
} from "@/lib/db/tournaments/shared";

// =====================
// TOURNAMENT
// =====================

// Génère un code de participation unique parmi les tournois non terminés
// (à venir et en cours). L'espace (36^9) rend les collisions négligeables ;
// on réessaie néanmoins quelques fois par sécurité.
async function generateUniqueJoinCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateJoinCodeValue();
    const clash = await db
      .collection<TournamentDb>(TOURNAMENTS)
      .findOne({ joinCode: code, status: { $ne: "completed" } });
    if (!clash) return code;
  }
  throw new TournamentError("conflict", "Impossible de générer un code de participation unique");
}

// Code d'écran unique parmi les tournois non terminés. L'espace est plus petit
// que celui du code de participation (36^6 ≈ 2,2 milliards) : la vérification
// avant écriture compte donc davantage, et l'index tranche les concurrents.
async function generateUniqueLiveCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateLiveCodeValue();
    const clash = await db
      .collection<TournamentDb>(TOURNAMENTS)
      .findOne({ liveCode: code, status: { $ne: "completed" } });
    if (!clash) return code;
  }
  throw new TournamentError("conflict", "Impossible de générer un code d'écran unique");
}

export async function createTournament(data: {
  name: string;
  eventId?: string;
  leagueId?: string;
  gameId?: string;
  customGameName?: string;
  location?: string;
  startsAt?: Date;
  capacity?: number;
  settings: { allowSelfReporting: boolean; requireConfirmation: boolean; preRegistration: boolean };
  createdBy: string;
}): Promise<Tournament> {
  // Ré-essaie sur une collision de code (E11000) contre l'index unique partiel :
  // en pratique quasi impossible, mais garantit l'unicité même en concurrence.
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc: TournamentDb = {
      name: data.name,
      eventId: data.eventId,
      leagueId: data.leagueId,
      gameId: data.gameId,
      // Un jeu du catalogue prime toujours sur un nom saisi à la main : les
      // deux renseignés, le tournoi afficherait deux jeux différents.
      customGameName: data.gameId ? undefined : data.customGameName,
      location: data.location,
      startsAt: data.startsAt,
      capacity: data.capacity,
      status: "draft",
      joinCode: await generateUniqueJoinCode(),
      liveCode: await generateUniqueLiveCode(),
      settings: data.settings,
      createdBy: data.createdBy,
      organizerIds: [data.createdBy],
      judgeIds: [],
      createdAt: new Date(),
    };
    try {
      const result = await db.collection<TournamentDb>(TOURNAMENTS).insertOne(doc);
      return toTournament({ ...doc, _id: result.insertedId });
    } catch (error) {
      if (isDuplicateKeyError(error)) continue;
      throw error;
    }
  }
  throw new TournamentError("conflict", "Impossible de générer un code de participation unique");
}

// Renvoie le tournoi portant ce code de participation, en préférant un tournoi
// non terminé (le code n'est unique que parmi ceux-là). Recherche en 2 temps
// pour éviter de charger d'éventuels doublons ; normalise la casse.
export async function getTournamentByJoinCode(code: string): Promise<Tournament | null> {
  const joinCode = code.trim().toUpperCase();
  const coll = db.collection<TournamentDb>(TOURNAMENTS);
  const active = await coll.findOne({ joinCode, status: { $ne: "completed" } });
  if (active) return toTournament(active);
  const any = await coll.findOne({ joinCode });
  return any ? toTournament(any) : null;
}

// Garantit qu'un tournoi possède un code de participation (génère et persiste
// s'il n'en a pas encore — cas des tournois créés avant cette fonctionnalité).
export async function ensureJoinCode(tournamentId: string): Promise<string> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const coll = db.collection<TournamentDb>(TOURNAMENTS);
  const doc = await coll.findOne({ _id });
  if (!doc) throw new TournamentError("not-found", "Tournoi non trouvé");
  if (doc.joinCode) return doc.joinCode;

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = await generateUniqueJoinCode();
    try {
      // Update conditionnel : ne pose le code que s'il est encore absent (évite
      // d'écraser un code posé par un appel concurrent).
      const updated = await coll.findOneAndUpdate(
        { _id, joinCode: { $exists: false } },
        { $set: { joinCode: code } },
        { returnDocument: "after" }
      );
      if (updated?.joinCode) return updated.joinCode;
      // Un appel concurrent a déjà posé un code : on le relit.
      const fresh = await coll.findOne({ _id });
      if (fresh?.joinCode) return fresh.joinCode;
    } catch (error) {
      if (isDuplicateKeyError(error)) continue;
      throw error;
    }
  }
  throw new TournamentError("conflict", "Impossible de générer un code de participation unique");
}

// Tournoi portant ce code d'écran, en préférant un tournoi non terminé (le code
// n'est unique que parmi ceux-là). Même forme que la résolution du code de
// participation, dont il partage l'alphabet mais pas la longueur.
export async function getTournamentByLiveCode(code: string): Promise<Tournament | null> {
  const liveCode = code.trim().toUpperCase();
  const coll = db.collection<TournamentDb>(TOURNAMENTS);
  const active = await coll.findOne({ liveCode, status: { $ne: "completed" } });
  if (active) return toTournament(active);
  const any = await coll.findOne({ liveCode });
  return any ? toTournament(any) : null;
}

// Garantit qu'un tournoi possède un code d'écran (génère et persiste s'il n'en
// a pas encore — cas des tournois créés avant cette fonctionnalité).
export async function ensureLiveCode(tournamentId: string): Promise<string> {
  const _id = parseObjectId(tournamentId, "Tournoi");
  const coll = db.collection<TournamentDb>(TOURNAMENTS);
  const doc = await coll.findOne({ _id });
  if (!doc) throw new TournamentError("not-found", "Tournoi non trouvé");
  if (doc.liveCode) return doc.liveCode;

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = await generateUniqueLiveCode();
    try {
      // Update conditionnel : ne pose le code que s'il est encore absent (évite
      // d'écraser un code posé par un appel concurrent).
      const updated = await coll.findOneAndUpdate(
        { _id, liveCode: { $exists: false } },
        { $set: { liveCode: code } },
        { returnDocument: "after" }
      );
      if (updated?.liveCode) return updated.liveCode;
      // Un appel concurrent a déjà posé un code : on le relit.
      const fresh = await coll.findOne({ _id });
      if (fresh?.liveCode) return fresh.liveCode;
    } catch (error) {
      if (isDuplicateKeyError(error)) continue;
      throw error;
    }
  }
  throw new TournamentError("conflict", "Impossible de générer un code d'écran unique");
}

export async function getTournamentById(tournamentId: string): Promise<Tournament | null> {
  if (!ObjectId.isValid(tournamentId)) return null;
  const doc = await db.collection<TournamentDb>(TOURNAMENTS).findOne({ _id: new ObjectId(tournamentId) });
  return doc ? toTournament(doc) : null;
}

export async function listTournamentsForUser(userId: string): Promise<Tournament[]> {
  const docs = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .find({ organizerIds: userId })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(toTournament);
}

export type TournamentListSummary = {
  playersCount: number;
  phases: { type: TournamentPhaseType; plannedRounds?: number; topCut?: number }[];
  currentRound: {
    id: string;
    number: number;
    plannedRounds?: number;
    reportedMatches: number;
    totalMatches: number;
  } | null;
};

/**
 * Résumés d'avancement pour une liste de tournois (participants, format, ronde
 * en cours). Volontairement en lot : la liste des tournois d'un organisateur
 * peut être longue, et un aller-retour par tournoi ferait un N+1. Ici le coût
 * reste de quatre requêtes quel que soit le nombre de tournois.
 */
export async function listTournamentSummaries(
  tournaments: Tournament[]
): Promise<Map<string, TournamentListSummary>> {
  const summaries = new Map<string, TournamentListSummary>();
  if (tournaments.length === 0) return summaries;

  const ids = tournaments.map((t) => new ObjectId(t.id));

  const [playerCounts, phaseDocs, roundDocs] = await Promise.all([
    db
      .collection<TournamentPlayerDb>(PLAYERS)
      .aggregate<{ _id: ObjectId; count: number }>([
        { $match: { tournamentId: { $in: ids }, status: { $ne: "dropped" } } },
        { $group: { _id: "$tournamentId", count: { $sum: 1 } } },
      ])
      .toArray(),
    db
      .collection<TournamentPhaseDb>(PHASES)
      .find({ tournamentId: { $in: ids } })
      .sort({ order: 1, createdAt: 1 })
      .toArray(),
    db
      .collection<TournamentRoundDb>(ROUNDS)
      .find({ tournamentId: { $in: ids } })
      .sort({ createdAt: 1 })
      .toArray(),
  ]);

  const playersByTournament = new Map(playerCounts.map((row) => [row._id.toString(), row.count]));
  const phasesByTournament = new Map<string, TournamentPhase[]>();
  for (const doc of phaseDocs) {
    const key = doc.tournamentId.toString();
    const list = phasesByTournament.get(key) ?? [];
    list.push(toPhase(doc));
    phasesByTournament.set(key, list);
  }
  const roundsByTournament = new Map<string, TournamentRound[]>();
  for (const doc of roundDocs) {
    const key = doc.tournamentId.toString();
    const list = roundsByTournament.get(key) ?? [];
    list.push(toRound(doc));
    roundsByTournament.set(key, list);
  }

  // Les rondes courantes une fois toutes identifiées : leurs matchs se comptent
  // en une seule agrégation plutôt qu'une lecture par tournoi.
  const currentRounds = new Map<string, TournamentRound>();
  for (const tournament of tournaments) {
    const phases = phasesByTournament.get(tournament.id) ?? [];
    const rounds = roundsByTournament.get(tournament.id) ?? [];
    const activePhase = resolveDisplayPhase(phases, tournament.currentPhaseId);
    const currentRound = resolveCurrentRound(rounds, activePhase?.id);
    if (currentRound) currentRounds.set(tournament.id, currentRound);
  }

  const matchCounts =
    currentRounds.size > 0
      ? await db
          .collection<TournamentMatchDb>(MATCHES)
          .aggregate<{ _id: ObjectId; total: number; reported: number }>([
            {
              $match: {
                roundId: { $in: [...currentRounds.values()].map((r) => new ObjectId(r.id)) },
              },
            },
            {
              $group: {
                _id: "$roundId",
                total: { $sum: 1 },
                reported: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
              },
            },
          ])
          .toArray()
      : [];
  const matchesByRound = new Map(matchCounts.map((row) => [row._id.toString(), row]));

  for (const tournament of tournaments) {
    const phases = phasesByTournament.get(tournament.id) ?? [];
    const currentRound = currentRounds.get(tournament.id) ?? null;
    const currentPhase = currentRound ? phases.find((p) => p.id === currentRound.phaseId) : undefined;
    const counts = currentRound ? matchesByRound.get(currentRound.id) : undefined;

    summaries.set(tournament.id, {
      playersCount: playersByTournament.get(tournament.id) ?? 0,
      phases: phases.map((p) => ({ type: p.type, plannedRounds: p.plannedRounds, topCut: p.topCut })),
      currentRound: currentRound
        ? {
            id: currentRound.id,
            number: currentRound.number,
            plannedRounds: currentPhase?.plannedRounds,
            reportedMatches: counts?.reported ?? 0,
            totalMatches: counts?.total ?? 0,
          }
        : null,
    });
  }

  return summaries;
}

export function isTournamentOrganizer(tournament: Tournament, userId: string): boolean {
  return tournament.createdBy === userId || tournament.organizerIds.includes(userId);
}

export function isTournamentJudge(tournament: Tournament, userId: string): boolean {
  return tournament.judgeIds.includes(userId);
}

// Organisateurs et arbitres gèrent le tournoi (rondes, matchs, joueurs,
// réglages…). Seuls les organisateurs peuvent le supprimer et gérer le staff.
export function canManageTournament(tournament: Tournament, userId: string): boolean {
  return isTournamentOrganizer(tournament, userId) || isTournamentJudge(tournament, userId);
}

export function assertCanManage(tournament: Tournament, userId: string): void {
  if (!canManageTournament(tournament, userId)) {
    throw new TournamentError("forbidden", "Réservé aux organisateurs et arbitres du tournoi");
  }
}

// Tournoi déclaré par un événement (lien via Tournament.eventId). En cas de
// doublon inattendu, renvoie le plus récent.
export async function getTournamentByEventId(eventId: string): Promise<Tournament | null> {
  const doc = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .findOne({ eventId }, { sort: { createdAt: -1 } });
  return doc ? toTournament(doc) : null;
}

/**
 * Tournois où l'utilisateur est inscrit comme joueur (via son compte). Permet
 * au portail « Mes tournois » de lister ses tournois sans dépendre d'une clé
 * de synchronisation sur ce navigateur : être connecté suffit.
 */
export async function listPlayerTournamentsForUser(
  userId: string
): Promise<{ tournament: Tournament; player: TournamentPlayer }[]> {
  const playerDocs = await db.collection<TournamentPlayerDb>(PLAYERS).find({ userId }).toArray();
  if (playerDocs.length === 0) return [];

  const tournamentIds = playerDocs.map((doc) => doc.tournamentId);
  const tournamentDocs = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .find({ _id: { $in: tournamentIds } })
    .toArray();
  const tournamentsById = new Map(tournamentDocs.map((doc) => [doc._id.toString(), toTournament(doc)]));

  return playerDocs
    .map((doc) => {
      const tournament = tournamentsById.get(doc.tournamentId.toString());
      return tournament ? { tournament, player: toPlayer(doc) } : null;
    })
    .filter((entry): entry is { tournament: Tournament; player: TournamentPlayer } => entry !== null)
    .sort((a, b) => b.tournament.createdAt.getTime() - a.tournament.createdAt.getTime());
}

/**
 * Une page des tournois d'un joueur, filtrée et comptée.
 *
 * Pendant paginé de `listPlayerTournamentsForUser`, pour les clients qui ne
 * peuvent pas tout charger — l'application mobile en tête, dont la liste
 * s'allonge à chaque tournoi joué.
 *
 * L'ordre place **les tournois en cours d'abord** : ils sont la seule chose
 * qu'on cherche le jour même, et une pagination qui les enterrerait en page
 * trois manquerait son but. Viennent ensuite les autres, du plus proche au plus
 * ancien.
 *
 * Un filtre de dates ne retient que les tournois qui en portent une
 * (`startsAt`) : un tournoi sans date ne peut pas être placé dans le temps, et
 * l'inclure au hasard mentirait autant que l'exclure — l'exclure, au moins, se
 * comprend.
 */
export async function listPlayerTournamentsPageForUser(
  userId: string,
  options: {
    page?: number;
    limit?: number;
    search?: string;
    statuses?: TournamentStatus[];
    gameId?: string;
    from?: Date;
    to?: Date;
  } = {}
): Promise<{ entries: { tournament: Tournament; player: TournamentPlayer }[]; total: number }> {
  const playerDocs = await db.collection<TournamentPlayerDb>(PLAYERS).find({ userId }).toArray();
  if (playerDocs.length === 0) return { entries: [], total: 0 };

  const playersByTournament = new Map(
    playerDocs.map((doc) => [doc.tournamentId.toString(), toPlayer(doc)])
  );

  const query: Record<string, unknown> = {
    _id: { $in: playerDocs.map((doc) => doc.tournamentId) },
  };
  if (options.search) {
    // Recherche par nom, insensible à la casse. Les caractères spéciaux sont
    // échappés : un joueur qui tape « (final) » cherche ce texte, pas un groupe.
    query.name = { $regex: escapeRegex(options.search), $options: "i" };
  }
  if (options.statuses && options.statuses.length > 0) {
    query.status = { $in: options.statuses };
  }
  if (options.gameId) {
    query.gameId = options.gameId;
  }
  if (options.from || options.to) {
    query.startsAt = {
      ...(options.from ? { $gte: options.from } : {}),
      ...(options.to ? { $lte: options.to } : {}),
    };
  }

  const limit = Math.max(1, Math.floor(options.limit ?? 20));
  const page = Math.max(1, Math.floor(options.page ?? 1));

  const [docs, total] = await Promise.all([
    db
      .collection<TournamentDb>(TOURNAMENTS)
      .aggregate<WithId<TournamentDb>>([
        { $match: query },
        { $addFields: { livePriority: { $cond: [{ $eq: ["$status", "in-progress"] }, 0, 1] } } },
        { $sort: { livePriority: 1, startsAt: -1, createdAt: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $unset: "livePriority" },
      ])
      .toArray(),
    db.collection<TournamentDb>(TOURNAMENTS).countDocuments(query),
  ]);

  const entries = docs
    .map((doc) => {
      const player = playersByTournament.get(doc._id.toString());
      return player ? { tournament: toTournament(doc), player } : null;
    })
    .filter((entry): entry is { tournament: Tournament; player: TournamentPlayer } => entry !== null);

  return { entries, total };
}

async function isTournamentPlayer(tournamentId: ObjectId, userId: string): Promise<boolean> {
  const player = await db
    .collection<TournamentPlayerDb>(PLAYERS)
    .findOne({ tournamentId, userId });
  return !!player;
}

// Read access: staff (organisateurs, arbitres) and registered players.
export async function assertCanReadTournament(tournament: Tournament, userId: string): Promise<void> {
  if (canManageTournament(tournament, userId)) return;
  if (await isTournamentPlayer(new ObjectId(tournament.id), userId)) return;
  throw new TournamentError("forbidden", "Accès non autorisé à ce tournoi");
}

// Qui adresse l'API tournoi : un utilisateur authentifié (session ou clé API
// jts_), ou un joueur de tournoi via sa clé de synchronisation tpsk_.
export type TournamentPrincipal =
  | { kind: "user"; userId: string }
  | { kind: "player"; player: TournamentPlayer };

export async function assertPrincipalCanRead(
  tournament: Tournament,
  principal: TournamentPrincipal
): Promise<void> {
  if (principal.kind === "player") {
    if (principal.player.tournamentId !== tournament.id) {
      throw new TournamentError("forbidden", "Accès non autorisé à ce tournoi");
    }
    return;
  }
  await assertCanReadTournament(tournament, principal.userId);
}

// Le principal est-il un membre du staff (organisateur ou arbitre) ?
export function principalCanManage(tournament: Tournament, principal: TournamentPrincipal): boolean {
  return principal.kind === "user" && canManageTournament(tournament, principal.userId);
}

// Acteur d'une opération de match : identité enregistrée dans
// reportedBy/confirmedBy (userId ou id de joueur pour une clé de sync), et
// les joueurs de tournoi que cette identité incarne.
export type MatchActor = {
  id: string;
  playerIds: string[];
  // Toutes les identités de la même personne physique (userId et ids de
  // joueur liés) : le check anti self-confirm compare reportedBy à cet
  // ensemble, pour qu'un joueur ne puisse pas confirmer son propre rapport
  // en alternant session et clé de synchronisation.
  identityIds: string[];
  isOrganizer: boolean;
  // Nom affichable de l'acteur pour le journal d'activité. Absent lorsque
  // l'identité n'est pas inscrite comme joueur (staff sans participation) :
  // le journal se rabat alors sur une mention générique.
  label?: string;
};

export async function buildMatchActor(
  tournament: Tournament,
  principal: TournamentPrincipal
): Promise<MatchActor> {
  if (principal.kind === "player") {
    const identityIds = [principal.player.id];
    if (principal.player.userId) identityIds.push(principal.player.userId);
    return {
      id: principal.player.id,
      playerIds: [principal.player.id],
      identityIds,
      isOrganizer: false,
      label: principal.player.displayName,
    };
  }
  const players = await listPlayers(tournament.id);
  const own = players.filter((p) => p.userId === principal.userId);
  const playerIds = own.map((p) => p.id);
  return {
    id: principal.userId,
    playerIds,
    identityIds: [principal.userId, ...playerIds],
    isOrganizer: canManageTournament(tournament, principal.userId),
    label: own[0]?.displayName,
  };
}

export function assertIsOrganizer(tournament: Tournament, userId: string): void {
  if (!isTournamentOrganizer(tournament, userId)) {
    throw new TournamentError("forbidden", "Réservé aux organisateurs du tournoi");
  }
}

// =====================
// STAFF (organisateurs / arbitres)
// =====================

export type TournamentStaffRole = "organizer" | "judge";

export type TournamentStaffEntry = {
  userId: string;
  displayName: string;
  discriminator?: string;
  role: TournamentStaffRole;
  isCreator: boolean;
};

// Staff du tournoi (créateur, organisateurs, arbitres) avec les noms résolus.
export async function listTournamentStaff(tournament: Tournament): Promise<TournamentStaffEntry[]> {
  const organizerIds = [...new Set([tournament.createdBy, ...tournament.organizerIds])];
  const judgeIds = tournament.judgeIds.filter((id) => !organizerIds.includes(id));

  const usersById = new Map(
    (await getUsersByIds([...organizerIds, ...judgeIds])).map((user) => [user.id, user])
  );

  const entries: TournamentStaffEntry[] = [];
  for (const [ids, role] of [
    [organizerIds, "organizer"],
    [judgeIds, "judge"],
  ] as const) {
    for (const userId of ids) {
      const user = usersById.get(userId);
      entries.push({
        userId,
        displayName: user?.displayName || user?.username || "Utilisateur inconnu",
        discriminator: user?.discriminator,
        role,
        isCreator: userId === tournament.createdBy,
      });
    }
  }
  return entries;
}

/**
 * Ajoute (ou change de rôle) un membre du staff, désigné par email ou tag
 * `username#discriminator`. L'utilisateur doit déjà avoir un compte. Le
 * créateur reste organisateur quoi qu'il arrive.
 */
export async function addTournamentStaff(
  tournamentId: string,
  identifier: string,
  role: TournamentStaffRole
): Promise<TournamentStaffEntry> {
  const tournament = await requireTournament(tournamentId);
  const trimmed = identifier.trim();

  let user;
  if (trimmed.includes("@")) {
    user = await getUserByEmail(trimmed);
  } else if (trimmed.includes("#")) {
    const hashIndex = trimmed.indexOf("#");
    const username = trimmed.slice(0, hashIndex).trim();
    const discriminator = trimmed.slice(hashIndex + 1).trim();
    if (!username || !/^\d{4}$/.test(discriminator)) {
      throw new TournamentError("invalid", "Tag invalide : utilisez le format username#0000");
    }
    user = await getUserByUsernameAndDiscriminator(username, discriminator);
  } else {
    throw new TournamentError(
      "invalid",
      "Désignez le membre du staff par email ou par tag username#0000"
    );
  }
  if (!user) {
    throw new TournamentError("not-found", `Utilisateur ${trimmed} non trouvé`);
  }
  if (user.id === tournament.createdBy) {
    throw new TournamentError("conflict", "Le créateur du tournoi est déjà organisateur");
  }

  // Change de rôle idempotent, en opérateurs atomiques ($pull puis $addToSet)
  // pour ne pas écraser des modifications concurrentes du staff.
  const _id = new ObjectId(tournamentId);
  await db
    .collection<TournamentDb>(TOURNAMENTS)
    .updateOne({ _id }, { $pull: { organizerIds: user.id, judgeIds: user.id } });
  await db.collection<TournamentDb>(TOURNAMENTS).updateOne(
    { _id },
    {
      $addToSet: { [role === "organizer" ? "organizerIds" : "judgeIds"]: user.id },
      $set: { updatedAt: new Date() },
    }
  );

  return {
    userId: user.id,
    displayName: user.displayName || user.username,
    discriminator: user.discriminator,
    role,
    isCreator: false,
  };
}

export async function removeTournamentStaff(tournamentId: string, userId: string): Promise<void> {
  const tournament = await requireTournament(tournamentId);
  if (userId === tournament.createdBy) {
    throw new TournamentError("conflict", "Le créateur du tournoi ne peut pas être retiré du staff");
  }
  // $pull atomique : pas de read-modify-write qui écraserait des mises à jour
  // concurrentes du staff.
  await db.collection<TournamentDb>(TOURNAMENTS).updateOne(
    { _id: new ObjectId(tournamentId) },
    {
      $pull: { organizerIds: userId, judgeIds: userId },
      $set: { updatedAt: new Date() },
    }
  );
}

// Loads the tournament or throws; use this at the top of every sub-resource operation.
export async function requireTournament(tournamentId: string): Promise<Tournament> {
  const tournament = await getTournamentById(tournamentId);
  if (!tournament) {
    throw new TournamentError("not-found", "Tournoi non trouvé");
  }
  return tournament;
}

export async function updateTournament(
  tournamentId: string,
  updates: {
    name?: string;
    status?: Tournament["status"];
    currentPhaseId?: string | null;
    // null = retirer le jeu associé.
    gameId?: string | null;
    // null = retirer le nom de jeu saisi à la main.
    customGameName?: string | null;
    // null = détacher le tournoi de son événement.
    eventId?: string | null;
    // null = détacher le tournoi de sa ligue.
    leagueId?: string | null;
    // Informations pratiques ; null retire la valeur.
    location?: string | null;
    startsAt?: Date | null;
    capacity?: number | null;
    settings?: Partial<Tournament["settings"]>;
    organizerIds?: string[];
    liveDisplay?: Tournament["liveDisplay"];
  }
): Promise<Tournament> {
  const _id = parseObjectId(tournamentId, "Tournoi");

  const set: Record<string, unknown> = { updatedAt: new Date() };
  const unset: Record<string, ""> = {};

  if (updates.name !== undefined) set.name = updates.name;
  if (updates.status !== undefined) set.status = updates.status;
  if (updates.liveDisplay !== undefined) set.liveDisplay = updates.liveDisplay;
  if (updates.currentPhaseId === null) {
    unset.currentPhaseId = "";
  } else if (updates.currentPhaseId !== undefined) {
    set.currentPhaseId = updates.currentPhaseId;
  }
  if (updates.gameId === null) {
    unset.gameId = "";
  } else if (updates.gameId !== undefined) {
    set.gameId = updates.gameId;
    // Choisir un jeu du catalogue efface le nom saisi à la main : les deux
    // ensemble feraient afficher deux jeux différents pour le même tournoi.
    unset.customGameName = "";
  }
  if (updates.customGameName === null) {
    unset.customGameName = "";
  } else if (updates.customGameName !== undefined && set.gameId === undefined) {
    set.customGameName = updates.customGameName;
    delete unset.customGameName;
  }
  if (updates.eventId === null) {
    unset.eventId = "";
  } else if (updates.eventId !== undefined) {
    // Un événement ne déclare qu'un seul tournoi : refuse la liaison si un
    // autre tournoi est déjà lié à cet événement.
    const alreadyLinked = await getTournamentByEventId(updates.eventId);
    if (alreadyLinked && alreadyLinked.id !== tournamentId) {
      throw new TournamentError(
        "conflict",
        `Un autre tournoi (« ${alreadyLinked.name} ») est déjà lié à cet événement`
      );
    }
    set.eventId = updates.eventId;
  }
  // Contrairement à l'événement, une ligue accueille autant de tournois qu'elle
  // veut : aucune unicité à vérifier ici.
  if (updates.leagueId === null) {
    unset.leagueId = "";
  } else if (updates.leagueId !== undefined) {
    set.leagueId = updates.leagueId;
  }
  for (const field of ["location", "startsAt", "capacity"] as const) {
    const value = updates[field];
    if (value === null) {
      unset[field] = "";
    } else if (value !== undefined) {
      set[field] = value;
    }
  }
  if (updates.settings?.allowSelfReporting !== undefined) {
    set["settings.allowSelfReporting"] = updates.settings.allowSelfReporting;
  }
  if (updates.settings?.requireConfirmation !== undefined) {
    set["settings.requireConfirmation"] = updates.settings.requireConfirmation;
  }
  if (updates.settings?.preRegistration !== undefined) {
    set["settings.preRegistration"] = updates.settings.preRegistration;
  }
  if (updates.settings?.firstTableNumber !== undefined) {
    set["settings.firstTableNumber"] = updates.settings.firstTableNumber;
  }
  if (updates.organizerIds !== undefined) set.organizerIds = updates.organizerIds;

  const update: Record<string, unknown> = { $set: set };
  if (Object.keys(unset).length > 0) update.$unset = unset;

  const result = await db.collection<TournamentDb>(TOURNAMENTS).findOneAndUpdate(
    { _id },
    update,
    { returnDocument: "after" }
  );

  if (!result) {
    throw new TournamentError("not-found", "Tournoi non trouvé");
  }
  return toTournament(result);
}

export async function deleteTournament(tournamentId: string): Promise<void> {
  const _id = parseObjectId(tournamentId, "Tournoi");

  const result = await db.collection<TournamentDb>(TOURNAMENTS).deleteOne({ _id });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Tournoi non trouvé");
  }

  await Promise.all([
    db.collection(PLAYERS).deleteMany({ tournamentId: _id }),
    db.collection(PHASES).deleteMany({ tournamentId: _id }),
    db.collection(ROUNDS).deleteMany({ tournamentId: _id }),
    db.collection(MATCHES).deleteMany({ tournamentId: _id }),
    db.collection(ANNOUNCEMENTS).deleteMany({ tournamentId: _id }),
    db.collection(PENALTIES).deleteMany({ tournamentId: _id }),
    db.collection(NOTES).deleteMany({ tournamentId: _id }),
    db.collection(FEAT_AWARDS).deleteMany({ tournamentId: _id }),
    db.collection(ACTIVITY).deleteMany({ tournamentId: _id }),
    db.collection(PUZZLE_RESULTS).deleteMany({ tournamentId: _id }),
    db.collection(PUZZLE_SEATS).deleteMany({ tournamentId: _id }),
    // Les résultats des joueurs (timeline des groupes) n'ont plus de tournoi.
    deleteJoutesResults(joutesSourceRef(tournamentId)),
  ]);
}

/** Tournois rattachés à une ligue, du plus récent au plus ancien. */
export async function listTournamentsByLeagueId(leagueId: string): Promise<Tournament[]> {
  const docs = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .find({ leagueId })
    .sort({ createdAt: -1 })
    .toArray();
  return docs.map(toTournament);
}

/** Détache tous les tournois d'une ligue — appelé quand la ligue disparaît. */
export async function detachTournamentsFromLeague(leagueId: string): Promise<number> {
  const result = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .updateMany({ leagueId }, { $unset: { leagueId: "" }, $set: { updatedAt: new Date() } });
  return result.modifiedCount;
}

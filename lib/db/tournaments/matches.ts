import 'server-only';

// Matchs : résultats, confirmation, litige, forfait.

import db from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import {
  Tournament,
  TournamentGameResult,
  TournamentMatch,
  TournamentMatchDb,
  TournamentMatchPlayer,
} from "@/lib/types/Tournament";
import { getPreset, missingRequiredStats, presetStatKeys } from "@/lib/tournaments/game-presets";
import { type MatchActor, requireTournament } from "@/lib/db/tournaments/core";
import { getPhaseById } from "@/lib/db/tournaments/phases";
import { listPlayers } from "@/lib/db/tournaments/players";
import {
  assignTableNumbers,
  completeRoundIfAllMatchesDone,
  getRoundById,
  listRounds,
} from "@/lib/db/tournaments/rounds";
import {
  byeWinScore,
  FEAT_AWARDS,
  MATCHES,
  parseObjectId,
  tallyGames,
  toMatch,
  TournamentError,
} from "@/lib/db/tournaments/shared";

// =====================
// MATCHES
// =====================

export async function listMatchesByRound(tournamentId: string, roundId: string): Promise<TournamentMatch[]> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const rId = parseObjectId(roundId, "Ronde");
  const docs = await db
    .collection<TournamentMatchDb>(MATCHES)
    .find({ tournamentId: tId, roundId: rId })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  return docs.map(toMatch);
}

export async function getMatchById(tournamentId: string, matchId: string): Promise<TournamentMatch | null> {
  if (!ObjectId.isValid(tournamentId) || !ObjectId.isValid(matchId)) return null;
  const doc = await db.collection<TournamentMatchDb>(MATCHES).findOne({
    _id: new ObjectId(matchId),
    tournamentId: new ObjectId(tournamentId),
  });
  return doc ? toMatch(doc) : null;
}

/**
 * Ajout manuel d'un match dans une ronde : phases freeform, formats
 * multijoueurs (3+ joueurs, phases freeform uniquement), ou correction
 * exceptionnelle par un organisateur. Un seul joueur crée un BYE,
 * auto-complété avec le score de victoire du format de la phase.
 */
export async function createMatch(
  tournamentId: string,
  roundId: string,
  data: { players: string[]; bracketPosition?: string }
): Promise<TournamentMatch> {
  const round = await getRoundById(tournamentId, roundId);
  if (!round) {
    throw new TournamentError("not-found", "Ronde non trouvée");
  }

  const phase = await getPhaseById(tournamentId, round.phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }

  // Hors freeform (où tout est permis), un match manuel respecte les bornes
  // de joueurs de la phase — un BYE (1 joueur) restant toujours autorisé.
  if (
    phase.type !== "freeform" &&
    data.players.length > 1 &&
    data.players.length > phase.maxPlayersPerMatch
  ) {
    throw new TournamentError(
      "invalid",
      `Les matchs de cette phase comptent au plus ${phase.maxPlayersPerMatch} joueurs`
    );
  }

  const tournamentPlayers = await listPlayers(tournamentId);
  const knownIds = new Set(tournamentPlayers.map((p) => p.id));
  for (const playerId of data.players) {
    if (!knownIds.has(playerId)) {
      throw new TournamentError("invalid", `Joueur ${playerId} non trouvé dans ce tournoi`);
    }
  }

  const isBye = data.players.length === 1;

  // Numéro de table : table fixe d'un des joueurs, sinon prochain numéro
  // libre de la ronde à partir de la première table configurée.
  const tournament = await requireTournament(tournamentId);
  const roundMatches = await listMatchesByRound(tournamentId, roundId);
  const [tableNumber] = assignTableNumbers(
    [data.players],
    new Map(tournamentPlayers.map((p) => [p.id, p])),
    tournament.settings.firstTableNumber ?? 1,
    roundMatches.map((m) => m.tableNumber).filter((n): n is number => typeof n === "number")
  );

  const doc: TournamentMatchDb = {
    tournamentId: new ObjectId(tournamentId),
    phaseId: new ObjectId(round.phaseId),
    roundId: new ObjectId(roundId),
    // Même score de BYE que les rondes générées, pour garder les
    // tie-breakers (gamesWon/gamesDiff) cohérents.
    players: data.players.map((playerId) => ({
      playerId,
      score: isBye ? byeWinScore(phase.bestOf) : 0,
    })),
    games: [],
    winnerIds: isBye ? [data.players[0]] : [],
    bracketPosition: data.bracketPosition,
    tableNumber,
    status: isBye ? "completed" : "pending",
    createdAt: new Date(),
  };

  const result = await db.collection<TournamentMatchDb>(MATCHES).insertOne(doc);
  return toMatch({ ...doc, _id: result.insertedId });
}

// Vérifie que l'acteur incarne un des joueurs du match.
function assertActorIsInMatch(match: TournamentMatch, actor: MatchActor): void {
  const isInMatch = match.players.some((p) => actor.playerIds.includes(p.playerId));
  if (!isInMatch) {
    throw new TournamentError("forbidden", "Vous ne faites pas partie de ce match");
  }
}

// Modification manuelle du numéro de table d'un match (gestionnaires).
// null retire le numéro.
export async function setMatchTable(
  tournamentId: string,
  matchId: string,
  tableNumber: number | null
): Promise<TournamentMatch> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const mId = parseObjectId(matchId, "Match");

  const update =
    tableNumber === null
      ? { $unset: { tableNumber: "" as const }, $set: { updatedAt: new Date() } }
      : { $set: { tableNumber, updatedAt: new Date() } };

  const result = await db
    .collection<TournamentMatchDb>(MATCHES)
    .findOneAndUpdate({ _id: mId, tournamentId: tId }, update, { returnDocument: "after" });
  if (!result) {
    throw new TournamentError("not-found", "Match non trouvé");
  }
  return toMatch(result);
}

// Prolongation accordée à une table (gestionnaires). `seconds` s'ajoute à la
// prolongation en cours ; 0 la retire. Le total est borné à zéro pour qu'une
// valeur négative ne puisse pas produire un temps de jeu négatif.
export async function extendMatch(
  tournamentId: string,
  matchId: string,
  seconds: number
): Promise<TournamentMatch> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const mId = parseObjectId(matchId, "Match");

  const match = await getMatchById(tournamentId, matchId);
  if (!match) {
    throw new TournamentError("not-found", "Match non trouvé");
  }
  const next = seconds === 0 ? 0 : Math.max(0, (match.extensionSeconds ?? 0) + seconds);

  const update =
    next === 0
      ? { $unset: { extensionSeconds: "" as const }, $set: { updatedAt: new Date() } }
      : { $set: { extensionSeconds: next, updatedAt: new Date() } };

  const result = await db
    .collection<TournamentMatchDb>(MATCHES)
    .findOneAndUpdate({ _id: mId, tournamentId: tId }, update, { returnDocument: "after" });
  if (!result) {
    throw new TournamentError("not-found", "Match non trouvé");
  }
  return toMatch(result);
}

export async function reportMatchResult(
  tournament: Tournament,
  matchId: string,
  data: { games: TournamentGameResult[] },
  actor: MatchActor
): Promise<TournamentMatch> {
  const match = await getMatchById(tournament.id, matchId);
  if (!match) {
    throw new TournamentError("not-found", "Match non trouvé");
  }
  if (match.players.length === 1) {
    throw new TournamentError("conflict", "Le résultat d'un BYE ne peut pas être modifié");
  }

  const phase = await getPhaseById(tournament.id, match.phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }

  // Un joueur ne peut rapporter que son propre match, seulement si le
  // self-reporting est activé sur le tournoi, et pas sur un résultat déjà
  // acté (terminé ou contesté) : les corrections après coup passent par un
  // organisateur.
  if (!actor.isOrganizer) {
    if (!tournament.settings.allowSelfReporting) {
      throw new TournamentError("forbidden", "Le rapport de résultat par les joueurs est désactivé");
    }
    assertActorIsInMatch(match, actor);
    if (match.status === "completed" || match.status === "disputed") {
      throw new TournamentError(
        "conflict",
        "Ce résultat est déjà acté : seul un organisateur peut le modifier"
      );
    }
  }

  const matchPlayerIds = match.players.map((p) => p.playerId);
  const statKeys = presetStatKeys(getPreset(phase.statsPresetKey));

  // Au plus bestOf parties ; chaque partie ne concerne que des joueurs du match.
  if (data.games.length > phase.bestOf) {
    throw new TournamentError("invalid", `Un best-of-${phase.bestOf} compte au plus ${phase.bestOf} parties`);
  }
  for (const game of data.games) {
    if (game.winnerId != null && !matchPlayerIds.includes(game.winnerId)) {
      throw new TournamentError("invalid", "Le vainqueur d'une partie doit être un joueur du match");
    }
    if (game.stats) {
      if (statKeys.length === 0) {
        throw new TournamentError(
          "invalid",
          "Cette phase ne relève aucune statistique de match"
        );
      }
      for (const [playerId, playerStats] of Object.entries(game.stats)) {
        if (!matchPlayerIds.includes(playerId)) {
          throw new TournamentError("invalid", "Les statistiques doivent porter sur un joueur du match");
        }
        for (const key of Object.keys(playerStats)) {
          if (!statKeys.includes(key)) {
            throw new TournamentError("invalid", `Statistique inconnue pour cette phase : ${key}`);
          }
        }
      }
    }
    // Statistiques exigées par la phase : chaque joueur porte chaque
    // statistique, faute de quoi le départage du tableau entier serait faussé
    // par une case laissée vide. Le refus est explicite plutôt que complété par
    // des zéros, qui se liraient comme un score réellement rapporté.
    if (phase.requireMatchStats && statKeys.length > 0) {
      const missing = missingRequiredStats(game.stats, matchPlayerIds, statKeys);
      if (missing.length > 0) {
        throw new TournamentError(
          "invalid",
          "Cette phase exige la saisie de toutes les statistiques de match pour chaque joueur"
        );
      }
    }
    if (phase.resultMode === "points") {
      if (!game.points || !matchPlayerIds.every((id) => id in (game.points ?? {}))) {
        throw new TournamentError("invalid", "Les points de chaque joueur sont requis pour chaque partie");
      }
    } else if (!("winnerId" in game)) {
      // Mode selection : un vainqueur explicite (ou null pour une partie nulle)
      // est requis, pour éviter qu'une partie {} soit prise pour un nul.
      throw new TournamentError("invalid", "Le vainqueur (ou nul) de chaque partie doit être renseigné");
    }
  }

  // Déduit le vainqueur de chaque partie et le nombre de parties gagnées.
  const { normalizedGames, gamesWonByPlayer } = tallyGames(
    data.games,
    matchPlayerIds,
    phase.resultMode,
    statKeys
  );

  // Vainqueur(s) du match : joueur(s) ayant gagné le plus de parties ; égalité
  // générale (ou aucune partie gagnée) = match nul. Un résultat partiel est
  // accepté (tournois timés) : 1 partie jouée = le vainqueur gagne le match,
  // 2 parties 1-1 = égalité. Le seuil de victoires n'est pas exigé.
  const maxWins = Math.max(0, ...matchPlayerIds.map((id) => gamesWonByPlayer.get(id) ?? 0));
  const leaders = matchPlayerIds.filter((id) => (gamesWonByPlayer.get(id) ?? 0) === maxWins);
  const winnerIds = maxWins > 0 && leaders.length < matchPlayerIds.length ? leaders : [];

  const updatedPlayers: TournamentMatchPlayer[] = match.players.map((p) => ({
    playerId: p.playerId,
    score: gamesWonByPlayer.get(p.playerId) ?? 0,
  }));

  // Sans confirmation requise (ou pour un organisateur), le résultat est final.
  const needsConfirmation = tournament.settings.requireConfirmation && !actor.isOrganizer;

  const set: Record<string, unknown> = {
    players: updatedPlayers,
    games: normalizedGames,
    winnerIds,
    // Un résultat rapporté est toujours un match joué : cela remet aussi à
    // « joué » un match précédemment clos en forfait ou en double défaite.
    resolution: "played",
    reportedBy: actor.id,
    status: needsConfirmation ? "in-progress" : "completed",
    updatedAt: new Date(),
  };
  if (!needsConfirmation) {
    set.confirmedBy = actor.id;
  }

  const result = await db.collection<TournamentMatchDb>(MATCHES).findOneAndUpdate(
    { _id: new ObjectId(matchId), tournamentId: new ObjectId(tournament.id) },
    { $set: set },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  await completeRoundIfAllMatchesDone(new ObjectId(tournament.id), new ObjectId(result.roundId.toString()));

  return toMatch(result);
}

export async function confirmMatchResult(
  tournament: Tournament,
  matchId: string,
  actor: MatchActor
): Promise<TournamentMatch> {
  const match = await getMatchById(tournament.id, matchId);
  if (!match) {
    throw new TournamentError("not-found", "Match non trouvé");
  }
  if (match.status !== "in-progress") {
    throw new TournamentError("conflict", "Ce match n'attend pas de confirmation");
  }

  if (!actor.isOrganizer) {
    // Compare reportedBy à toutes les identités de l'acteur (userId et ids
    // de joueur) : alterner session et clé de synchronisation ne permet pas
    // de confirmer son propre rapport.
    if (match.reportedBy && actor.identityIds.includes(match.reportedBy)) {
      throw new TournamentError("forbidden", "Vous ne pouvez pas confirmer votre propre rapport");
    }
    assertActorIsInMatch(match, actor);
  }

  const result = await db.collection<TournamentMatchDb>(MATCHES).findOneAndUpdate(
    { _id: new ObjectId(matchId), tournamentId: new ObjectId(tournament.id) },
    { $set: { confirmedBy: actor.id, status: "completed", updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  await completeRoundIfAllMatchesDone(new ObjectId(tournament.id), new ObjectId(result.roundId.toString()));

  return toMatch(result);
}

export async function disputeMatchResult(
  tournament: Tournament,
  matchId: string,
  actor: MatchActor
): Promise<TournamentMatch> {
  const match = await getMatchById(tournament.id, matchId);
  if (!match) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  if (!actor.isOrganizer) {
    assertActorIsInMatch(match, actor);
  }

  const result = await db.collection<TournamentMatchDb>(MATCHES).findOneAndUpdate(
    { _id: new ObjectId(matchId), tournamentId: new ObjectId(tournament.id) },
    { $set: { status: "disputed", updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  await completeRoundIfAllMatchesDone(new ObjectId(tournament.id), new ObjectId(result.roundId.toString()));

  return toMatch(result);
}

/**
 * Conclut un match sans qu'il ait été joué, à la main de l'arbitrage.
 *
 * `winnerId` renseigné : l'adversaire ne s'est pas présenté ou n'a pas répondu
 * aux sollicitations. Le vainqueur est crédité comme s'il avait reçu un BYE —
 * victoire nette du best-of et statistiques de bye du preset — ce que le
 * document de ligue demande explicitement (« scored as a bye »).
 *
 * `winnerId` à null : personne n'a joué, les deux joueurs perdent. C'est le cas
 * que `resolution: "double-loss"` distingue du match nul.
 */
export async function forfeitMatch(
  tournament: Tournament,
  matchId: string,
  data: { winnerId: string | null },
  actor: MatchActor
): Promise<TournamentMatch> {
  if (!actor.isOrganizer) {
    throw new TournamentError("forbidden", "Seul un organisateur peut prononcer un forfait");
  }

  const match = await getMatchById(tournament.id, matchId);
  if (!match) {
    throw new TournamentError("not-found", "Match non trouvé");
  }
  if (match.players.length === 1) {
    throw new TournamentError("conflict", "Un BYE ne peut pas être mis en forfait");
  }
  if (data.winnerId && !match.players.some((p) => p.playerId === data.winnerId)) {
    throw new TournamentError("invalid", "Le vainqueur doit être un joueur du match");
  }

  const phase = await getPhaseById(tournament.id, match.phaseId);
  if (!phase) {
    throw new TournamentError("not-found", "Phase non trouvée");
  }

  const winnerId = data.winnerId;
  const players: TournamentMatchPlayer[] = match.players.map((p) => ({
    playerId: p.playerId,
    score: winnerId && p.playerId === winnerId ? byeWinScore(phase.bestOf) : 0,
  }));

  const result = await db.collection<TournamentMatchDb>(MATCHES).findOneAndUpdate(
    { _id: new ObjectId(matchId), tournamentId: new ObjectId(tournament.id) },
    {
      $set: {
        players,
        // Aucune partie n'a été jouée : les statistiques de bye sont dérivées du
        // preset au calcul du classement, pas recopiées ici.
        games: [],
        winnerIds: winnerId ? [winnerId] : [],
        resolution: winnerId ? "forfeit" : "double-loss",
        status: "completed",
        reportedBy: actor.id,
        confirmedBy: actor.id,
        updatedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  await completeRoundIfAllMatchesDone(new ObjectId(tournament.id), new ObjectId(result.roundId.toString()));

  return toMatch(result);
}

/**
 * Supprime le résultat rapporté d'un match (organisateur) : réinitialise scores,
 * parties et vainqueurs, repasse le match en « pending » et efface reportedBy /
 * confirmedBy. La ronde est rouverte si elle était terminée.
 */
export async function clearMatchResult(
  tournament: Tournament,
  matchId: string,
  actor: MatchActor
): Promise<TournamentMatch> {
  if (!actor.isOrganizer) {
    throw new TournamentError("forbidden", "Seul un organisateur peut supprimer un résultat");
  }

  const match = await getMatchById(tournament.id, matchId);
  if (!match) {
    throw new TournamentError("not-found", "Match non trouvé");
  }
  if (match.players.length === 1) {
    throw new TournamentError("conflict", "Le résultat d'un BYE ne peut pas être supprimé");
  }
  if (match.status === "pending") {
    throw new TournamentError("conflict", "Ce match n'a aucun résultat à supprimer");
  }

  const result = await db.collection<TournamentMatchDb>(MATCHES).findOneAndUpdate(
    { _id: new ObjectId(matchId), tournamentId: new ObjectId(tournament.id) },
    {
      $set: {
        players: match.players.map((p) => ({ playerId: p.playerId, score: 0 })),
        games: [],
        winnerIds: [],
        resolution: "played",
        status: "pending",
        updatedAt: new Date(),
      },
      $unset: { reportedBy: "", confirmedBy: "" },
    },
    { returnDocument: "after" }
  );
  if (!result) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  // Le match n'est plus terminé : rouvre la ronde si elle l'était.
  await completeRoundIfAllMatchesDone(new ObjectId(tournament.id), new ObjectId(result.roundId.toString()));

  return toMatch(result);
}

export async function deleteMatch(tournamentId: string, matchId: string): Promise<void> {
  const tId = parseObjectId(tournamentId, "Tournoi");
  const mId = parseObjectId(matchId, "Match");

  const match = await getMatchById(tournamentId, matchId);
  if (!match) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  // Un match ne peut être supprimé que s'il appartient à la dernière ronde de
  // sa phase, pour ne pas rendre incohérents les classements et pairings des
  // rondes suivantes.
  const rounds = await listRounds(tournamentId, match.phaseId);
  const lastRound = rounds[rounds.length - 1];
  if (!lastRound || lastRound.id !== match.roundId) {
    throw new TournamentError(
      "conflict",
      "Seuls les matchs de la dernière ronde d'une phase peuvent être supprimés"
    );
  }

  const result = await db.collection<TournamentMatchDb>(MATCHES).deleteOne({ _id: mId, tournamentId: tId });
  if (result.deletedCount === 0) {
    throw new TournamentError("not-found", "Match non trouvé");
  }

  // Les hauts faits attribués à cette table n'ont plus de table : les laisser
  // ferait créditer la ligue au nom d'un match qui n'existe plus.
  await db.collection(FEAT_AWARDS).deleteMany({ tournamentId: tId, matchId: mId });

  // La suppression peut compléter la ronde (plus aucun match en attente).
  await completeRoundIfAllMatchesDone(tId, new ObjectId(match.roundId));
}

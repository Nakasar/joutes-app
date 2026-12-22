// Ce qu'un tournoi rattaché apporte à la ligue : points et hauts faits.

import db from "@/lib/mongodb";
import { PointHistoryEntry } from "@/lib/types/League";
import { Document, ObjectId } from "mongodb";
import { DateTime } from "luxon";
import {
  COLLECTION_NAME,
  FEATS_COLLECTION,
  PARTICIPANTS_COLLECTION,
} from "@/lib/db/leagues/shared";

// ---------------------------------------------------------------------------
// CONTRIBUTION D'UN TOURNOI RATTACHÉ
// ---------------------------------------------------------------------------
//
// Ces deux fonctions sont les seules à écrire — et à effacer — les points et
// hauts faits issus d'un tournoi. Elles ne connaissent rien des tournois : le
// calcul se fait en amont (lib/leagues/tournament-scoring.ts) et l'orchestration
// dans lib/leagues/tournament-results.ts, qui seul lit les deux domaines.
//
// Invariant : une ligne d'historique produite par un tournoi porte
// `tournamentId` et JAMAIS `matchId`. `matchId` désigne un match de ligue et
// sert de clé à recalculateLeaguePoints ; le réutiliser ferait effacer la
// contribution du tournoi au premier recalcul.

export type TournamentContributionEntry = {
  userId: string;
  points: number;
  history: PointHistoryEntry[];
  feats: { featId: string; earnedAt: Date; tournamentMatchId?: string }[];
};

/**
 * Retire tout ce qu'un tournoi a apporté à une ligue. Appelée avant chaque
 * application — c'est ce qui rend une clôture rejouable — et à la réouverture
 * ou au détachement du tournoi.
 */
export async function revertTournamentContribution(
  leagueId: string,
  tournamentId: string
): Promise<{ removedPoints: number; affectedParticipants: number }> {
  const leagueObjectId = new ObjectId(leagueId);

  const participantDocs = await db
    .collection(PARTICIPANTS_COLLECTION)
    .find({ leagueId: leagueObjectId, "pointsHistory.tournamentId": tournamentId })
    .toArray();

  let removedPoints = 0;

  for (const participant of participantDocs) {
    const history: PointHistoryEntry[] = participant.pointsHistory || [];
    const points = history
      .filter((entry) => entry.tournamentId === tournamentId)
      .reduce((sum, entry) => sum + entry.points, 0);
    removedPoints += points;

    await db.collection(PARTICIPANTS_COLLECTION).updateOne(
      { _id: participant._id },
      {
        $inc: { points: -points },
        $pull: { pointsHistory: { tournamentId } },
      } as Document
    );
  }

  await db
    .collection(FEATS_COLLECTION)
    .deleteMany({ leagueId: leagueObjectId, tournamentId });

  await db
    .collection(COLLECTION_NAME)
    .updateOne({ _id: leagueObjectId }, { $set: { updatedAt: DateTime.now().toJSDate() } });

  return { removedPoints, affectedParticipants: participantDocs.length };
}

/**
 * Écrit la contribution d'un tournoi. Commence par l'annuler : appliquer deux
 * fois de suite donne exactement le même état, ce qui autorise à rejouer une
 * clôture après une correction de résultat ou un changement de barème.
 */
export async function applyTournamentContribution(
  leagueId: string,
  tournamentId: string,
  entries: TournamentContributionEntry[]
): Promise<void> {
  const leagueObjectId = new ObjectId(leagueId);

  await revertTournamentContribution(leagueId, tournamentId);

  for (const entry of entries) {
    if (entry.history.length > 0) {
      await db.collection(PARTICIPANTS_COLLECTION).updateOne(
        { leagueId: leagueObjectId, userId: entry.userId },
        {
          $inc: { points: entry.points },
          $push: { pointsHistory: { $each: entry.history } },
        } as Document
      );
    }

    if (entry.feats.length > 0) {
      const featDocs = entry.feats.map((feat) => ({
        leagueId: leagueObjectId,
        userId: entry.userId,
        featId: feat.featId,
        earnedAt: feat.earnedAt,
        tournamentId,
        tournamentMatchId: feat.tournamentMatchId,
        createdAt: new Date(),
      }));
      await db.collection(FEATS_COLLECTION).insertMany(featDocs as Document[]);
    }
  }

  await db
    .collection(COLLECTION_NAME)
    .updateOne({ _id: leagueObjectId }, { $set: { updatedAt: DateTime.now().toJSDate() } });
}

/**
 * Hauts faits de la ligue venus d'un tournoi rattaché, tous tournois confondus.
 * Une seule requête plutôt qu'une par tournoi : la timeline les regroupe
 * ensuite elle-même.
 */
export async function getLeagueTournamentFeats(
  leagueId: string
): Promise<{ tournamentId: string; userId: string; featId: string }[]> {
  const docs = await db
    .collection(FEATS_COLLECTION)
    .find({ leagueId: new ObjectId(leagueId), tournamentId: { $exists: true } })
    .toArray();

  return docs.map((doc) => ({
    tournamentId: String(doc.tournamentId),
    userId: String(doc.userId),
    featId: String(doc.featId),
  }));
}

/**
 * Points apportés par chaque tournoi rattaché, tournoi → total.
 *
 * Lit `league-participants` en une requête, en ne ramenant que l'historique.
 * `getLeagueById(..., { includeParticipants: true })` conviendrait aussi, mais
 * il charge en prime les hauts faits de chaque participant — une requête par
 * personne, pour une donnée dont l'appelant n'a que faire.
 */
export async function getLeagueTournamentPoints(
  leagueId: string
): Promise<Record<string, number>> {
  const docs = await db
    .collection(PARTICIPANTS_COLLECTION)
    .find({ leagueId: new ObjectId(leagueId) }, { projection: { pointsHistory: 1 } })
    .toArray();

  const totals: Record<string, number> = {};
  for (const doc of docs) {
    for (const line of (doc.pointsHistory || []) as PointHistoryEntry[]) {
      if (!line.tournamentId) continue;
      totals[line.tournamentId] = (totals[line.tournamentId] ?? 0) + line.points;
    }
  }
  return totals;
}

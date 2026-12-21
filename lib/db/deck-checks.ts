import "server-only";

import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import type { DeckCheckRow } from "@/lib/deck-check/compare";

const COLLECTION = "deck-checks";

/**
 * Un deck check enregistré sur la fiche d'un joueur de tournoi. Les photos ne
 * sont pas gardées : seulement ce que l'arbitre a constaté, écarts et
 * corrections comprises, pour qu'un second contrôle se compare au premier.
 */
export type DeckCheckRecord = {
  id: string;
  tournamentId: string;
  playerId: string;
  gameSlug: string;
  createdBy: string;
  createdAt: Date;
  /** Où l'analyse a tourné. Seul le serveur existe aujourd'hui. */
  mode: "server" | "device";
  photoCount: number;
  listedTotal: number;
  seenTotal: number;
  missing: number;
  extra: number;
  /** Titres restés sans carte au moment de l'enregistrement. */
  doubts: number;
  conform: boolean;
  /** Les seules lignes en écart : une carte conforme n'apprend rien. */
  discrepancies: Pick<DeckCheckRow, "name" | "listed" | "seen" | "status">[];
  corrections: number;
};

type DeckCheckDb = Omit<DeckCheckRecord, "id" | "tournamentId" | "playerId"> & {
  _id: ObjectId;
  tournamentId: ObjectId;
  playerId: ObjectId;
};

function toRecord(doc: DeckCheckDb): DeckCheckRecord {
  const { _id, tournamentId, playerId, ...rest } = doc;
  return { ...rest, id: _id.toHexString(), tournamentId: tournamentId.toHexString(), playerId: playerId.toHexString() };
}

export async function insertDeckCheck(record: Omit<DeckCheckRecord, "id" | "createdAt">): Promise<DeckCheckRecord> {
  const doc: DeckCheckDb = {
    ...record,
    _id: new ObjectId(),
    tournamentId: new ObjectId(record.tournamentId),
    playerId: new ObjectId(record.playerId),
    createdAt: new Date(),
  };
  await db.collection<DeckCheckDb>(COLLECTION).insertOne(doc);
  return toRecord(doc);
}

/** Les contrôles d'un joueur, du plus récent au plus ancien. */
export async function listDeckChecks(tournamentId: string, playerId: string): Promise<DeckCheckRecord[]> {
  if (!ObjectId.isValid(tournamentId) || !ObjectId.isValid(playerId)) return [];
  const docs = await db
    .collection<DeckCheckDb>(COLLECTION)
    .find({ tournamentId: new ObjectId(tournamentId), playerId: new ObjectId(playerId) })
    .sort({ createdAt: -1 })
    .limit(20)
    .toArray();
  return docs.map(toRecord);
}

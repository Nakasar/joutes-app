import "server-only";

import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import type { DeckCheckIdentity } from "./compare";
import { cardIdentities, type CatalogCard } from "./identities";

const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; identities: DeckCheckIdentity[] }>();

/**
 * Le catalogue d'un jeu réduit à ses noms : une identité par carte, rééditions
 * et variantes confondues, avec tous les noms sous lesquels elle se présente.
 *
 * La clé est le nom anglais quand le catalogue le connaît (SWU est importé en
 * français, avec son nom anglais à part ; Riftbound et Cyberpunk sont en
 * anglais, traductions comprises) : les listes viennent le plus souvent de
 * sites anglophones, les cartes posées sur la table de n'importe quelle langue.
 *
 * Gardé dix minutes en mémoire : l'arbitre relance la comparaison à chaque
 * correction, le catalogue ne bouge pas entre deux.
 */
export async function loadDeckCheckIdentities(gameId: string): Promise<DeckCheckIdentity[]> {
  const cached = cache.get(gameId);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.identities;

  const cards = await db
    .collection<CatalogCard>("cards")
    .find(
      { gameId: new ObjectId(gameId) } as never,
      { projection: { _id: 0, name: 1, title: 1, subtitle: 1, subname: 1, englishName: 1, lang: 1, token: 1, translations: 1 } }
    )
    .toArray();

  const identities = cardIdentities(cards);
  cache.set(gameId, { at: Date.now(), identities });
  return identities;
}

import "server-only";

import { ObjectId } from "mongodb";
import { cacheLife, cacheTag } from "next/cache";

import type { DnpTableCards } from "@/lib/engine/dnp/cards";
import { dnpEngineCards } from "@/lib/engine/dnp/server";
import db from "@/lib/mongodb";

export const DNP_TABLE_CARDS_CACHE_TAG = "engine-dnp-table-cards";

type CatalogDoc = { id: string; image?: string; text?: string };

/**
 * Ce que la table affiche de chaque carte du moteur : l'illustration vient du
 * catalogue Joutes, le reste du moteur (noms et textes français des cartes).
 */
export async function readDnpTableCards(gameId: string): Promise<DnpTableCards> {
  "use cache";
  cacheLife("days");
  cacheTag(DNP_TABLE_CARDS_CACHE_TAG);

  const engine = [...dnpEngineCards().values()];
  const docs = ObjectId.isValid(gameId)
    ? await db
        .collection<CatalogDoc & { gameId: ObjectId }>("cards")
        .find(
          { gameId: new ObjectId(gameId), id: { $in: engine.map((card) => card.code) } },
          { projection: { _id: 0, id: 1, image: 1, text: 1 } },
        )
        .toArray()
    : [];
  const byId = new Map(docs.map((doc) => [doc.id, doc]));

  const cards: DnpTableCards = {};
  for (const card of engine) {
    const doc = byId.get(card.code);
    const text = card.text || doc?.text;
    cards[card.code] = {
      code: card.code,
      def: card.id,
      name: card.name,
      class: card.class,
      value: card.value,
      ...(doc?.image ? { image: doc.image } : {}),
      ...(text ? { text } : {}),
      ...(card.rarity ? { rarity: card.rarity } : {}),
      playable: card.coverage !== "none",
    };
  }
  return cards;
}

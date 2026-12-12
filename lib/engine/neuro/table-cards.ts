import "server-only";

import { ObjectId } from "mongodb";
import { cacheLife, cacheTag } from "next/cache";

import type { NeuroTableCards } from "@/lib/engine/neuro/cards";
import { neuroEngineList } from "@/lib/engine/neuro/server";
import db from "@/lib/mongodb";

export const NEURO_TABLE_CARDS_CACHE_TAG = "engine-neuro-table-cards";

type CatalogDoc = { id: string; image?: string; text?: string };

/**
 * Ce que la table affiche de chaque carte du moteur : l'illustration vient du
 * catalogue Joutes, le reste du moteur. Noms et textes sont ceux des cartes
 * imprimées, en anglais. Les jetons n'ont pas d'illustration au catalogue.
 */
export async function readNeuroTableCards(gameId: string): Promise<NeuroTableCards> {
  "use cache";
  cacheLife("days");
  cacheTag(NEURO_TABLE_CARDS_CACHE_TAG);

  const engine = neuroEngineList();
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

  const cards: NeuroTableCards = {};
  engine.forEach((card, def) => {
    if (card.kind === "Ram") return;
    const doc = byId.get(card.code);
    const text = card.text || doc?.text;
    cards[card.code] = {
      code: card.code,
      def,
      name: card.name,
      kind: card.kind,
      class: card.class,
      cost: card.cost,
      atk: card.atk,
      def_value: card.def,
      dmg: card.dmg,
      factions: card.factions,
      swift: card.swift,
      ...(doc?.image ? { image: doc.image } : {}),
      ...(text ? { text } : {}),
      token: card.token,
      playable: card.coverage !== "none",
    };
  });
  return cards;
}

import "server-only";

import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import type { DeckCheckIdentity } from "./compare";
import { normalizeCardName } from "./names";

type CatalogCard = {
  name?: string;
  title?: string;
  subtitle?: string;
  subname?: string;
  englishName?: string;
  lang?: string;
  token?: boolean;
  translations?: Record<string, { name?: string } | undefined>;
};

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

  const byKey = new Map<string, DeckCheckIdentity>();
  for (const card of cards) {
    if (card.token || !card.name) continue;
    const primary = card.englishName || card.name;
    const key = normalizeCardName(primary);
    if (!key) continue;

    const aliases = [
      card.name,
      card.englishName,
      card.title && card.subtitle ? `${card.title}, ${card.subtitle}` : card.title,
      card.subname ? `${card.name}, ${card.subname}` : undefined,
      ...Object.values(card.translations ?? {}).map((t) => t?.name),
    ].filter((alias): alias is string => typeof alias === "string" && alias.trim().length > 0);

    const identity = byKey.get(key);
    if (identity) {
      for (const alias of aliases) if (!identity.aliases.includes(alias)) identity.aliases.push(alias);
    } else {
      byKey.set(key, { key, name: primary, aliases: [...new Set(aliases)] });
    }
  }

  const identities = [...byKey.values()];
  cache.set(gameId, { at: Date.now(), identities });
  return identities;
}

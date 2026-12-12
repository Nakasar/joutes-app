import "server-only";

import type { LobbyDeck, LobbyDeckSource } from "@/lib/engine/lobby-decks";
import { toDnpDeck } from "@/lib/engine/dnp/deck";
import { dnpEngineCards, validateDnpDeck } from "@/lib/engine/dnp/server";
import type { DnpDeckList } from "@/lib/engine/dnp/types";
import type { Deck } from "@/lib/types/Deck";

/**
 * Un deck Donjon & Procrastination tel que la page Jouer le propose : la même
 * fiche que pour Riftbound (`legend` porte son Esbroufe), avec la liste du moteur.
 */
export type DnpLobbyDeck = Omit<LobbyDeck, "list" | "completed"> & { list: DnpDeckList | null };

const classOf = (code: string) => dnpEngineCards().get(code)?.class;

export function toDnpLobbyDeck(deck: Deck, source: LobbyDeckSource, groups?: string[]): DnpLobbyDeck {
  const { list: translated, problems } = toDnpDeck(deck.cards, classOf);
  const refused = translated ? [...problems, ...validateDnpDeck(translated)] : problems;
  const list = refused.length === 0 ? translated : null;
  const esbroufe = translated?.esbroufe ?? null;
  const name = esbroufe ? dnpEngineCards().get(esbroufe)?.name : undefined;
  return {
    id: deck.id,
    name: deck.name,
    source,
    legend: esbroufe,
    ...(name ? { legendName: name } : {}),
    ...(source !== "mine" && deck.creatorName ? { author: deck.creatorName } : {}),
    ...(groups?.length ? { groups } : {}),
    ...(deck.favoritesCount ? { favorites: deck.favoritesCount } : {}),
    ...(deck.updatedAt ? { updatedAt: new Date(deck.updatedAt).toISOString() } : {}),
    list,
    problems: refused,
  };
}

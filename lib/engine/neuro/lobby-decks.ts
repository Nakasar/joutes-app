import "server-only";

import type { LobbyDeck, LobbyDeckSource } from "@/lib/engine/lobby-decks";
import { toNeuroDeck } from "@/lib/engine/neuro/deck";
import { neuroEngineCards, validateNeuroDeck } from "@/lib/engine/neuro/server";
import type { NeuroDeckList } from "@/lib/engine/neuro/types";
import type { Deck } from "@/lib/types/Deck";

/**
 * Un deck NeuroScape tel que la page Jouer le propose : la même fiche que pour
 * Riftbound (`legend` porte son Mainframe, `domains` ses factions), avec la
 * liste du moteur.
 */
export type NeuroLobbyDeck = Omit<LobbyDeck, "list" | "completed"> & { list: NeuroDeckList | null };

const kindOf = (code: string) => neuroEngineCards().get(code)?.kind;

export function toNeuroLobbyDeck(deck: Deck, source: LobbyDeckSource, groups?: string[]): NeuroLobbyDeck {
  const { list: translated, problems } = toNeuroDeck(deck.cards, kindOf);
  const refused = translated ? [...problems, ...validateNeuroDeck(translated)] : problems;
  const list = refused.length === 0 ? translated : null;
  const mainframe = translated ? neuroEngineCards().get(translated.mainframe) : undefined;
  return {
    id: deck.id,
    name: deck.name,
    source,
    legend: mainframe?.code ?? null,
    ...(mainframe ? { legendName: mainframe.name, domains: mainframe.factions.map((faction) => faction.toLowerCase()) } : {}),
    ...(source !== "mine" && deck.creatorName ? { author: deck.creatorName } : {}),
    ...(groups?.length ? { groups } : {}),
    ...(deck.favoritesCount ? { favorites: deck.favoritesCount } : {}),
    ...(deck.updatedAt ? { updatedAt: new Date(deck.updatedAt).toISOString() } : {}),
    list,
    problems: refused,
  };
}

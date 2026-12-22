"use client";

import { useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";

import { loadNeuroLobby, searchNeuroPlayDecksAction, type NeuroLobbyDeck } from "@/app/[locale]/(app)/games/neuro/play/actions";
import { KitLobby } from "@/components/play/kit/KitLobby";
import { NEURO_SOLO_STORAGE_KEY } from "@/components/play/neuro/neuro-save";
import { useNeuroTableCards } from "@/components/play/neuro/useNeuroTableCards";
import type { KitRecord } from "@/lib/engine/kit/solo";
import { loadNeuroEngine } from "@/lib/engine/neuro/browser";
import { NEURO_FACTION_HEX, neuroPickerCards } from "@/lib/engine/neuro/cards";
import type { NeuroConfig, NeuroDeckList } from "@/lib/engine/neuro/types";

const search = (query: string) => searchNeuroPlayDecksAction(query).then((result) => (result.ok ? result.decks : []));

/** La page Jouer de NeuroScape : un duel contre l'IA, ou entre IA. */
export function NeuroLobby() {
  const tn = useTranslations("Games.PlayNeuro");
  const cards = useNeuroTableCards();
  const pickerCards = useMemo(() => neuroPickerCards(cards), [cards]);

  const load = useCallback(
    () =>
      loadNeuroLobby().then((result) =>
        result.ok ? { ok: true as const, lobby: { ...result.lobby, anchors: result.lobby.mainframes } } : result,
      ),
    [],
  );

  return (
    <KitLobby<NeuroLobbyDeck, NeuroDeckList>
      slug="neuro"
      storageKey={NEURO_SOLO_STORAGE_KEY}
      words="Games.PlayNeuro"
      load={load}
      search={search}
      pickerCards={pickerCards}
      colors={NEURO_FACTION_HEX}
      listOf={(deck) => deck.list}
      autoDeck={async (mainframe, seed) => {
        const engine = await loadNeuroEngine();
        // Cinquante cartes tirées autour des factions du Mainframe choisi.
        return JSON.parse(engine.neuro_auto_deck(seed, mainframe)) as NeuroDeckList | null;
      }}
      forgedDecks={async () => (await loadNeuroEngine()).neuro_forged_decks()}
      begin={async (players, seed, bots) => {
        const engine = await loadNeuroEngine();
        const config: NeuroConfig = { players };
        const table = new engine.NeuroTable(JSON.stringify(config), seed, JSON.stringify(bots));
        const record = JSON.parse(table.record()) as KitRecord;
        table.free();
        return record;
      }}
      about={
        <>
          <p>{tn("lobby.about")}</p>
          <p>{tn("lobby.rules")}</p>
        </>
      }
    />
  );
}

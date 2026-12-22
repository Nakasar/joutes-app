"use client";

import { useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";

import { loadDnpLobby, searchDnpPlayDecksAction, type DnpLobbyDeck } from "@/app/[locale]/(app)/games/dnp/play/actions";
import { DNP_SOLO_STORAGE_KEY } from "@/components/play/dnp/dnp-save";
import { useDnpTableCards } from "@/components/play/dnp/useDnpTableCards";
import { KitLobby } from "@/components/play/kit/KitLobby";
import { loadDnpEngine } from "@/lib/engine/dnp/browser";
import { DNP_CLASS_HEX, dnpPickerCards } from "@/lib/engine/dnp/cards";
import type { DnpConfig, DnpDeckList } from "@/lib/engine/dnp/types";
import type { KitRecord } from "@/lib/engine/kit/solo";

const search = (query: string) => searchDnpPlayDecksAction(query).then((result) => (result.ok ? result.decks : []));

/** La page Jouer de Donjon & Procrastination : un duel contre l'IA, ou entre IA. */
export function DnpLobby() {
  const td = useTranslations("Games.PlayDnp");
  const cards = useDnpTableCards();
  const pickerCards = useMemo(() => dnpPickerCards(cards), [cards]);

  const load = useCallback(
    () =>
      loadDnpLobby().then((result) =>
        result.ok ? { ok: true as const, lobby: { ...result.lobby, anchors: result.lobby.esbroufes } } : result,
      ),
    [],
  );

  return (
    <KitLobby<DnpLobbyDeck, DnpDeckList>
      slug="dnp"
      storageKey={DNP_SOLO_STORAGE_KEY}
      words="Games.PlayDnp"
      load={load}
      search={search}
      pickerCards={pickerCards}
      colors={DNP_CLASS_HEX}
      listOf={(deck) => deck.list}
      autoDeck={async (esbroufe, seed) => {
        const engine = await loadDnpEngine();
        // Quinze cartes au hasard dans les règles du tournoi, avec l'Esbroufe choisie.
        const deck = JSON.parse(engine.dnp_auto_deck(seed)) as DnpDeckList | null;
        return deck ? { ...deck, esbroufe } : null;
      }}
      forgedDecks={async () => (await loadDnpEngine()).dnp_forged_decks()}
      begin={async (players, seed, bots) => {
        const engine = await loadDnpEngine();
        const config: DnpConfig = { players, format: "constructed" };
        const table = new engine.DnpTable(JSON.stringify(config), seed, JSON.stringify(bots));
        const record = JSON.parse(table.record()) as KitRecord;
        table.free();
        return record;
      }}
      about={
        <>
          <p>{td("lobby.about")}</p>
          <p>{td("lobby.rules")}</p>
        </>
      }
    />
  );
}

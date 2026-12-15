"use client";

import { DnpTable } from "@/components/play/dnp/DnpTable";
import { DNP_SOLO_STORAGE_KEY, openDnpTable } from "@/components/play/dnp/dnp-save";
import { useDnpTableCards } from "@/components/play/dnp/useDnpTableCards";
import { KitSoloGame } from "@/components/play/kit/KitSoloGame";
import type { DnpAction, DnpView } from "@/lib/engine/dnp/types";

/** Un duel de Donjon & Procrastination contre l'IA, ou entre IA regardé en spectateur. */
export function DnpSoloGame() {
  const cards = useDnpTableCards();
  return (
    <KitSoloGame<DnpView, DnpAction>
      lobby="/games/dnp/play"
      storageKey={DNP_SOLO_STORAGE_KEY}
      game="dnp"
      open={openDnpTable}
    >
      {(feed, after) => <DnpTable feed={feed} cards={cards} afterResult={after} />}
    </KitSoloGame>
  );
}

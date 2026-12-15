"use client";

import { NeuroTable } from "@/components/play/neuro/NeuroTable";
import { NEURO_SOLO_STORAGE_KEY, openNeuroTable } from "@/components/play/neuro/neuro-save";
import { useNeuroTableCards } from "@/components/play/neuro/useNeuroTableCards";
import { KitSoloGame } from "@/components/play/kit/KitSoloGame";
import type { NeuroAction, NeuroView } from "@/lib/engine/neuro/types";

/** Un duel de NeuroScape contre l'IA, ou entre IA regardé en spectateur. */
export function NeuroSoloGame() {
  const cards = useNeuroTableCards();
  return (
    <KitSoloGame<NeuroView, NeuroAction>
      lobby="/games/neuro/play"
      storageKey={NEURO_SOLO_STORAGE_KEY}
      game="neuro"
      open={openNeuroTable}
    >
      {(feed, after) => <NeuroTable feed={feed} cards={cards} afterResult={after} />}
    </KitSoloGame>
  );
}

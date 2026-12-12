import { loadNeuroEngine } from "@/lib/engine/neuro/browser";
import type { KitEngineTable } from "@/components/play/kit/useKitSoloGame";

export const NEURO_SOLO_STORAGE_KEY = "joutes.play.neuro.solo";
export const NEURO_SPEED_STORAGE_KEY = "joutes.play.neuro.speed";

/** Rouvre une partie de NeuroScape depuis son journal. */
export async function openNeuroTable(record: string, bots: string): Promise<KitEngineTable> {
  const engine = await loadNeuroEngine();
  return engine.NeuroTable.restore(record, bots);
}

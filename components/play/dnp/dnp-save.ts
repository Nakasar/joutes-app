import { loadDnpEngine } from "@/lib/engine/dnp/browser";
import type { KitEngineTable } from "@/components/play/kit/useKitSoloGame";

export const DNP_SOLO_STORAGE_KEY = "joutes.play.dnp.solo";
export const DNP_SPEED_STORAGE_KEY = "joutes.play.dnp.speed";

/** Rouvre une partie de Donjon & Procrastination depuis son journal. */
export async function openDnpTable(record: string, bots: string): Promise<KitEngineTable> {
  const engine = await loadDnpEngine();
  return engine.DnpTable.restore(record, bots);
}

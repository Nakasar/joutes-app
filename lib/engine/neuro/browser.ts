import init, * as engine from "@/lib/engine/neuro/pkg/joutes_neuro.js";

export type NeuroBrowserEngine = typeof engine;

let loading: Promise<NeuroBrowserEngine> | undefined;

/** Le moteur de NeuroScape dans le navigateur. Son binaire n'est téléchargé qu'au premier appel. */
export function loadNeuroEngine(): Promise<NeuroBrowserEngine> {
  loading ??= init().then(() => engine);
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}

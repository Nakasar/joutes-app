import init, * as engine from "@/lib/engine/dnp/pkg/joutes_dnp.js";

export type DnpBrowserEngine = typeof engine;

let loading: Promise<DnpBrowserEngine> | undefined;

/** Le moteur de Donjon & Procrastination dans le navigateur. Son binaire n'est téléchargé qu'au premier appel. */
export function loadDnpEngine(): Promise<DnpBrowserEngine> {
  loading ??= init().then(() => engine);
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}

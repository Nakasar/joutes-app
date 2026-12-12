import "server-only";

import { initSync, neuro_catalog, neuro_validate_deck } from "@/lib/engine/neuro/pkg/joutes_neuro.js";
import type { NeuroDeckList, NeuroEngineCard } from "@/lib/engine/neuro/types";
import { NEURO_WASM_BASE64 } from "@/lib/engine/neuro/wasm.generated";

/**
 * Le moteur de NeuroScape côté serveur : son catalogue et la vérification
 * d'un deck. Les parties tournent dans le navigateur.
 */
let ready = false;

function engine(): void {
  if (ready) return;
  initSync({ module: Buffer.from(NEURO_WASM_BASE64, "base64") });
  ready = true;
}

let list: NeuroEngineCard[] | undefined;
let cards: Map<string, NeuroEngineCard> | undefined;

/** Les cartes du moteur dans son ordre : le rang d'une carte est son numéro dans les évènements. */
export function neuroEngineList(): NeuroEngineCard[] {
  if (!list) {
    engine();
    list = JSON.parse(neuro_catalog()) as NeuroEngineCard[];
  }
  return list;
}

/** Les cartes connues du moteur, par code (« GEN12 »). */
export function neuroEngineCards(): Map<string, NeuroEngineCard> {
  cards ??= new Map(neuroEngineList().map((card) => [card.code, card]));
  return cards;
}

/** Les problèmes d'un deck, dans les mots du moteur. Vide s'il est jouable. */
export function validateNeuroDeck(deck: NeuroDeckList): string[] {
  engine();
  return JSON.parse(neuro_validate_deck(JSON.stringify(deck))) as string[];
}

let mainframes: string[] | undefined;

/** Les Mainframes autour desquels le moteur sait construire un deck automatique. */
export function neuroMainframes(): string[] {
  mainframes ??= neuroEngineList()
    .filter((card) => card.kind === "Mainframe" && card.coverage !== "none")
    .map((card) => card.code);
  return mainframes;
}

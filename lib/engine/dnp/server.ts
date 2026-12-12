import "server-only";

import { dnp_catalog, dnp_validate_deck, initSync } from "@/lib/engine/dnp/pkg/joutes_dnp.js";
import type { DnpDeckList, DnpEngineCard } from "@/lib/engine/dnp/types";
import { DNP_WASM_BASE64 } from "@/lib/engine/dnp/wasm.generated";

/**
 * Le moteur de Donjon & Procrastination côté serveur : son catalogue et la
 * vérification d'un deck. Les parties tournent dans le navigateur.
 */
let ready = false;

function engine(): void {
  if (ready) return;
  initSync({ module: Buffer.from(DNP_WASM_BASE64, "base64") });
  ready = true;
}

let cards: Map<string, DnpEngineCard> | undefined;

/** Les cartes connues du moteur, par code (« S1-15 »). */
export function dnpEngineCards(): Map<string, DnpEngineCard> {
  if (!cards) {
    engine();
    const list = JSON.parse(dnp_catalog()) as DnpEngineCard[];
    cards = new Map(list.map((card) => [card.code, card]));
  }
  return cards;
}

/** Les problèmes d'un deck, dans les mots du moteur. Vide s'il est jouable. */
export function validateDnpDeck(list: DnpDeckList): string[] {
  engine();
  return JSON.parse(dnp_validate_deck(JSON.stringify(list), "constructed")) as string[];
}

let esbroufes: string[] | undefined;

/** Les Esbroufes : un deck automatique se tire autour de l'une d'elles. */
export function dnpEsbroufes(): string[] {
  esbroufes ??= [...dnpEngineCards().values()].filter((card) => card.class === "esbroufe").map((card) => card.code);
  return esbroufes;
}

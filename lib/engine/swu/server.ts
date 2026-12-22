import "server-only";

import { EngineError } from "@/lib/engine/errors";
import type { ForgedDeck } from "@/lib/engine/forged";
import {
  initSync,
  swu_auto_deck,
  swu_booster_sets,
  swu_catalog,
  swu_forged_decks,
  swu_judge_review,
  swu_judge_simulate,
  swu_validate_deck,
} from "@/lib/engine/swu/pkg/joutes_swu.js";
import type { SwuDeckList, SwuEngineCard, SwuJudgeReport } from "@/lib/engine/swu/types";
import { SWU_WASM_BASE64 } from "@/lib/engine/swu/wasm.generated";

/**
 * Le moteur de Star Wars: Unlimited côté serveur : son catalogue et la
 * vérification d'un deck. Les parties tournent dans le navigateur.
 */
let ready = false;

function engine(): void {
  if (ready) return;
  initSync({ module: Buffer.from(SWU_WASM_BASE64, "base64") });
  ready = true;
}

let cards: Map<string, SwuEngineCard> | undefined;

/** Les cartes connues du moteur, par code (« SOR-005 »). */
export function swuEngineCards(): Map<string, SwuEngineCard> {
  if (!cards) {
    engine();
    const list = JSON.parse(swu_catalog()) as SwuEngineCard[];
    cards = new Map(list.map((card) => [card.code, card]));
  }
  return cards;
}

/** Les problèmes d'un deck au format Premier, dans les mots du moteur. Vide s'il est jouable. */
export function validateSwuDeck(list: SwuDeckList): string[] {
  engine();
  return JSON.parse(swu_validate_deck(JSON.stringify(list))) as string[];
}

let sets: string[] | undefined;

/** Les extensions dont le moteur sait ouvrir des boosters (scellé et draft), par code. */
export function swuBoosterSetCodes(): string[] {
  if (!sets) {
    engine();
    sets = (JSON.parse(swu_booster_sets()) as { code: string }[]).map((set) => set.code);
  }
  return sets;
}

let leaders: string[] | undefined;

/** Les leaders autour desquels le moteur sait construire un deck automatique. */
export function swuAutoLeaders(): string[] {
  leaders ??= [...swuEngineCards().values()]
    .filter((card) => card.kind === "leader" && card.coverage !== "none")
    .map((card) => card.code);
  return leaders;
}

/**
 * Un deck automatique autour d'un leader. La base est tirée (par la graine)
 * parmi celles qui partagent un aspect avec lui, pour un deck sans pénalité.
 */
export function autoSwuDeck(leader: string, seed: number): SwuDeckList | null {
  const cards = swuEngineCards();
  const chosen = cards.get(leader);
  if (!chosen || chosen.kind !== "leader" || chosen.coverage === "none") return null;
  const bases = [...cards.values()].filter((card) => card.kind === "base" && card.coverage !== "none");
  const fitting = bases.filter((base) => base.aspects.some((aspect) => chosen.aspects.includes(aspect)));
  const pool = fitting.length > 0 ? fitting : bases;
  if (pool.length === 0) return null;
  return JSON.parse(swu_auto_deck(leader, pool[seed % pool.length].code, seed)) as SwuDeckList | null;
}

/** Les decks optimisés que les robots du moteur ont éprouvés en les jouant. */
export function forgedSwuDecks(): ForgedDeck<SwuDeckList>[] {
  engine();
  return JSON.parse(swu_forged_decks()) as ForgedDeck<SwuDeckList>[];
}

function guarded<T>(run: () => string): T {
  engine();
  try {
    return JSON.parse(run()) as T;
  } catch (error) {
    throw new EngineError(error instanceof Error ? error.message : String(error));
  }
}

/** Arbitrage : construit la situation décrite, y déroule les choix et rend le rapport du moteur. */
export function swuJudgeSimulate(scenario: unknown, steps: number[]): SwuJudgeReport {
  return guarded(() => swu_judge_simulate(JSON.stringify(scenario), JSON.stringify(steps)));
}

/**
 * Le même rapport pour une vraie partie. Le journal reste du texte jusqu'au
 * moteur : JavaScript abîmerait une graine de plus de 53 bits en le relisant.
 */
export function swuJudgeReview(record: string, upto: number | null, last: number): SwuJudgeReport {
  return guarded(() => swu_judge_review(record, upto ?? -1, last));
}

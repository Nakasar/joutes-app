/* tslint:disable */
/* eslint-disable */
/**
 * Version du moteur.
 */
export function version(): string;
/**
 * Toutes les cartes de NeuroScape connues du moteur (jetons compris), avec leur niveau
 * de prise en charge.
 */
export function neuro_catalog(): string;
/**
 * Les problèmes d'un deck (liste vide s'il est valide).
 */
export function neuro_validate_deck(deck_json: string): string;
/**
 * Un deck valide tiré au hasard autour d'un Mainframe (son code, ou vide pour le tirer aussi).
 */
export function neuro_auto_deck(seed: number, mainframe: string): string;
/**
 * Les decks forgés par les robots (`joutes forge`) : une liste JSON de `{name, deck}`,
 * à donner à un robot plutôt qu'un deck au hasard.
 */
export function neuro_forged_decks(): string;
/**
 * Une configuration complète à deux joueurs, decks au hasard.
 */
export function neuro_random_config(seed: number): string;
/**
 * Joue une partie entière entre robots, comme [`simulate`]. Le « score » du résumé
 * est la réserve de santé la plus basse de chacun.
 */
export function neuro_simulate(config: string, seed: number, bots: string): string;
/**
 * Une partie de NeuroScape tenue dans le navigateur : les mêmes appels que [`Table`],
 * avec la configuration, les actions et la vue du jeu.
 */
export class NeuroTable {
  free(): void;
  /**
   * Joue l'action d'un humain. Rend le numéro du premier évènement nouveau.
   */
  act(seat: number, action: string): number;
  /**
   * `config` : la configuration (JSON, deux joueurs). `bots` : un niveau par siège
   * (`"easy"`, `"normal"`, `"hard"`) ou `null` pour un humain.
   */
  constructor(config: string, seed: number, bots: string);
  seq(): number;
  is_bot(seat: number): boolean;
  /**
   * Le journal complet : configuration, graine et actions.
   */
  record(): string;
  /**
   * Le résultat (JSON) ou `null` si la partie continue.
   */
  result(): string;
  /**
   * Le siège qui doit décider, ou -1.
   */
  to_act(): number;
  /**
   * La table vue d'un siège (0 ou 1), d'un spectateur (-1) ou d'un arbitre (-2),
   * avec les évènements depuis `since`.
   */
  update(seat: number, since: number): string;
  /**
   * Rouvre une partie depuis son journal (`record()`).
   */
  static restore(record: string, bots: string): NeuroTable;
  /**
   * Fait jouer un coup au robot dont c'est le tour. Rend -1 si personne ne joue.
   */
  bot_step(): number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly version: () => [number, number];
  readonly __wbg_neurotable_free: (a: number, b: number) => void;
  readonly neuro_auto_deck: (a: number, b: number, c: number) => [number, number, number, number];
  readonly neuro_catalog: () => [number, number];
  readonly neuro_forged_decks: () => [number, number];
  readonly neuro_random_config: (a: number) => [number, number, number, number];
  readonly neuro_simulate: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly neuro_validate_deck: (a: number, b: number) => [number, number, number, number];
  readonly neurotable_act: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly neurotable_bot_step: (a: number) => number;
  readonly neurotable_is_bot: (a: number, b: number) => number;
  readonly neurotable_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly neurotable_record: (a: number) => [number, number];
  readonly neurotable_restore: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly neurotable_result: (a: number) => [number, number];
  readonly neurotable_seq: (a: number) => number;
  readonly neurotable_to_act: (a: number) => number;
  readonly neurotable_update: (a: number, b: number, c: number) => [number, number];
  readonly __wbindgen_export_0: WebAssembly.Table;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

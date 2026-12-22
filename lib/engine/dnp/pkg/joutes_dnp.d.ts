/* tslint:disable */
/* eslint-disable */
/**
 * Version du moteur.
 */
export function version(): string;
/**
 * Toutes les cartes de Donjon & Procrastination connues du moteur, avec leur niveau
 * de prise en charge.
 */
export function dnp_catalog(): string;
/**
 * Les problèmes d'un deck (liste vide s'il est valide). `format` : `"constructed"`,
 * `"tournament"` ou `"discovery"`.
 */
export function dnp_validate_deck(deck_json: string, format: string): string;
/**
 * Un deck de tournoi de 15 cartes tiré au hasard, avec son Esbroufe.
 */
export function dnp_auto_deck(seed: number): string;
/**
 * Les decks forgés par les robots (`joutes forge`) : une liste JSON de `{name, deck}`,
 * à donner à un robot plutôt qu'un deck au hasard.
 */
export function dnp_forged_decks(): string;
/**
 * Une configuration complète à `players` joueurs (2 à 4), decks au hasard.
 */
export function dnp_random_config(seed: number, players: number): string;
/**
 * Joue une partie entière entre robots, comme [`simulate`]. Le « score » du
 * résumé est ce que compte la zone de score de chacun.
 */
export function dnp_simulate(config: string, seed: number, bots: string): string;
/**
 * Une partie de Donjon & Procrastination tenue dans le navigateur : les mêmes appels
 * que [`Table`], avec la configuration, les actions et la vue du jeu.
 */
export class DnpTable {
  free(): void;
  /**
   * Joue l'action d'un humain. Rend le numéro du premier évènement nouveau.
   */
  act(seat: number, action: string): number;
  /**
   * `config` : la configuration (JSON, 2 à 4 joueurs). `bots` : un niveau par
   * siège (`"easy"`, `"normal"`, `"hard"`) ou `null` pour un humain.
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
   * La table vue d'un siège (0 à 3), d'un spectateur (-1) ou d'un arbitre (-2),
   * avec les évènements depuis `since`.
   */
  update(seat: number, since: number): string;
  /**
   * Rouvre une partie depuis son journal (`record()`).
   */
  static restore(record: string, bots: string): DnpTable;
  /**
   * Fait jouer un coup au robot dont c'est le tour. Rend -1 si personne ne joue.
   */
  bot_step(): number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly version: () => [number, number];
  readonly __wbg_dnptable_free: (a: number, b: number) => void;
  readonly dnp_auto_deck: (a: number) => [number, number, number, number];
  readonly dnp_catalog: () => [number, number];
  readonly dnp_forged_decks: () => [number, number];
  readonly dnp_random_config: (a: number, b: number) => [number, number, number, number];
  readonly dnp_simulate: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly dnp_validate_deck: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly dnptable_act: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly dnptable_bot_step: (a: number) => number;
  readonly dnptable_is_bot: (a: number, b: number) => number;
  readonly dnptable_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly dnptable_record: (a: number) => [number, number];
  readonly dnptable_restore: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly dnptable_result: (a: number) => [number, number];
  readonly dnptable_seq: (a: number) => number;
  readonly dnptable_to_act: (a: number) => number;
  readonly dnptable_update: (a: number, b: number, c: number) => [number, number];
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

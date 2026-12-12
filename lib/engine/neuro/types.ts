/**
 * Ce que le moteur de NeuroScape échange avec la table, tel qu'il l'écrit en
 * JSON (dépôt joutes-engine, crate `joutes-neuro`). Ses énumérations sont
 * écrites à la manière de serde : `"Pass"`, `{ "Card": 12 }`.
 */

import type { KitPrompt, KitResult, KitUpdate } from "@/lib/engine/kit/solo";

export type NeuroKind = "Character" | "Program" | "Gear" | "Mainframe" | "Ram";

export type NeuroDmg = "Mf" | "Bf";

/** Une carte du catalogue du moteur (`neuro_catalog`). Son rang dans la liste est son numéro dans les évènements. */
export type NeuroEngineCard = {
  code: string;
  name: string;
  kind: NeuroKind;
  class: string;
  cost: number | null;
  atk: number | null;
  def: number | null;
  dmg: NeuroDmg | null;
  factions: string[];
  iconic: boolean;
  swift: boolean;
  req: number;
  abilities: string[];
  text?: string;
  token: boolean;
  coverage: "full" | "none" | { partial: string };
};

/** Un deck : un Mainframe et un cyberdeck de 50 cartes au moins (codes du moteur, « GEN12 »). */
export type NeuroDeckList = { mainframe: string; cards: string[] };

export type NeuroConfig = { players: { name: string; deck: NeuroDeckList }[] };

export type NeuroTarget = { Obj: number } | { Player: number } | { Item: number } | { Ram: unknown };

export type NeuroAction =
  | "Draw"
  | "Install"
  | "Yes"
  | "No"
  | "Done"
  | "Pass"
  | "Concede"
  | { Play: { card: number; reversed: boolean } }
  | { Activate: { obj: number; from: number; ab: number } }
  | { Card: number }
  | { Target: NeuroTarget }
  | { Block: { blocker: number; attacker: number } }
  | { Num: number }
  | { Health: NeuroDmg }
  | { Faction: string };

export type NeuroCardRef = { id: number; code: string };

export type NeuroZone = "Arena" | "Slots" | "Env" | "Cache" | string;

/** Une carte en jeu. `code` absent : une carte face cachée que ce joueur ne connaît pas. */
export type NeuroPerm = {
  id: number;
  code: string | null;
  owner: number;
  controller: number;
  zone: NeuroZone;
  face_down: boolean;
  running: boolean;
  used: boolean;
  atk: number;
  def: number;
  damage: number;
  dmg: NeuroDmg | null;
  psychosis: number;
  keywords: string[];
  counters: [string, number][];
  committed: number;
  /** Les cartes auxquelles celle-ci est attachée (un équipement, un programme). */
  attached_to: number[];
  /** Le Mainframe du joueur auquel la carte est attachée. */
  host: number | null;
  token: boolean;
  attacking: boolean;
  blocking: number | null;
};

export type NeuroPlayer = {
  mf: number;
  bf: number;
  mainframe: string;
  tiers: number;
  corruption: number;
  ram_deck: number;
  ram_ready: number;
  ram_used: number;
  ram_committed: number;
  ram_bin: number;
  hand_count: number;
  hand: NeuroCardRef[] | null;
  deck_count: number;
  deck_top: NeuroCardRef | null;
  bin: NeuroCardRef[];
  purge: NeuroCardRef[];
  synergy: [string, number][];
};

/** Une carte jouée ou une capacité activée, en attente dans le cache. */
export type NeuroItem = {
  id: number;
  ctrl: number;
  code: string | null;
  src: number | null;
  ab: number | null;
  is_card: boolean;
  reversed: boolean;
  targets: NeuroTarget[];
  x: number;
};

export type NeuroStep =
  | "SystemCheck"
  | "Refresh"
  | "DrawInstall"
  | "ForceQuit"
  | "Deploy"
  | "Netcheck"
  | "CombatStart"
  | "Attackers"
  | "AfterAttackers"
  | "Blockers"
  | "AfterBlockers"
  | "Damage"
  | "CombatEnd"
  | "TurnEnd";

export type NeuroView = {
  turn: number;
  active: number;
  phase: string;
  step: NeuroStep;
  players: NeuroPlayer[];
  table: NeuroPerm[];
  cache: NeuroItem[];
  /** La question posée, avec les cartes qu'elle montre (`shown` : identifiant, rang au catalogue). */
  decision: { seat: number; kind: string; shown?: [number, number][] } | null;
  waiting: number | null;
  result: KitResult;
};

export type NeuroPrompt = KitPrompt<NeuroAction>;
export type NeuroUpdate = KitUpdate<NeuroView, NeuroAction>;

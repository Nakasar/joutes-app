/**
 * Ce que le moteur de Donjon & Procrastination échange avec la table, tel
 * qu'il l'écrit en JSON (dépôt joutes-engine, crate `joutes-dnp`).
 */

import type { KitPrompt, KitResult, KitUpdate } from "@/lib/engine/kit/solo";

export type DnpClass = "esbroufe" | "epique" | "magie" | "force" | "soutien" | "agilite";

/** Une carte du catalogue du moteur (`dnp_catalog`). */
export type DnpEngineCard = {
  id: number;
  code: string;
  set: string;
  name: string;
  class: DnpClass;
  value: number | null;
  kinds: string[];
  tags: string[];
  rarity?: string;
  text?: string;
  coverage: "full" | "none" | { partial: string };
};

/** Un deck : 15 cartes et une Esbroufe (codes du moteur, « S1-15 »). */
export type DnpDeckList = { cards: string[]; esbroufe: string };

export type DnpConfig = { players: { name: string; deck: DnpDeckList }[]; format: "constructed" | "tournament" | "discovery" };

export type DnpAction =
  | { type: "fighter" | "support" | "pick"; card: number }
  | { type: "die"; seat: number; index: number }
  | { type: "number"; n: number }
  | { type: "option"; index: number }
  | { type: "bluff" | "yes" | "no" | "done" | "concede" };

export type DnpCardRef = { id: number; code: string; value: number };

export type DnpRole = "fighter" | "support" | "extra" | "next";

/** `code` absent : une carte posée face cachée que ce joueur ne connaît pas. */
export type DnpFieldCard = {
  id: number | null;
  code: string | null;
  role: DnpRole;
  face_up: boolean;
  value: number | null;
  doubled: boolean;
};

export type DnpDie = { face: number; cancelled: boolean };

export type DnpPlayer = {
  name: string;
  hand_count: number;
  /** `null` pour une main qu'on ne voit pas. */
  hand: DnpCardRef[] | null;
  deck_count: number;
  field: DnpFieldCard[];
  score: DnpCardRef[];
  discard: DnpCardRef[];
  destroyed: DnpCardRef[];
  esbroufe: string;
  dice: DnpDie[];
  total: number;
  points: number;
  versus: number;
  no_more_plays: boolean;
  no_support: boolean;
  immune: boolean;
  muted: boolean;
};

export type DnpPhase = "setup" | "face_off" | "support" | "dice" | "resolve" | "over" | string;

export type DnpView = {
  round: number;
  phase: DnpPhase;
  players: DnpPlayer[];
  one_die_max: boolean;
  waiting: number | null;
  result: KitResult;
};

export type DnpPrompt = KitPrompt<DnpAction>;
export type DnpUpdate = KitUpdate<DnpView, DnpAction>;

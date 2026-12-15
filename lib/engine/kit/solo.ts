/**
 * Ce que partagent les tables des jeux dont la partie contre l'IA tourne dans
 * le navigateur avec la même forme d'échange (Donjon & Procrastination,
 * NeuroScape) : la mise à jour du moteur, la sauvegarde, le récit.
 */

import type { BotLevel } from "@/lib/engine/types";

/** Un choix offert par le moteur. `card` : le code de la carte qu'il désigne. */
export type KitChoice<A> = { action: A; label: string; card?: string | null };

export type KitPrompt<A> = { kind: string; text: string; card?: string | null; choices: KitChoice<A>[] };

export type KitTold = { event: unknown; text: string | null; rule?: string | null };

export type KitUpdate<V, A> = { seq: number; view: V; events: KitTold[]; prompt: KitPrompt<A> | null };

export type KitResult = { winners?: number[]; reason?: string } | null;

export type KitRecord = { version?: number; config: { players: { name: string }[] }; seed: number; actions: unknown[] };

/** Une partie gardée dans le navigateur. `seat` est `null` pour une partie entre IA. */
export type KitSave = {
  seat: number | null;
  bots: (BotLevel | null)[];
  record: KitRecord;
  /** Où commencent les coups du joueur dans le journal (`lib/engine/undo.ts`). */
  marks?: number[];
};

/** Une ligne du récit. `kind` : le type de l'évènement, pour le rythme. */
export type KitJournalEntry = { key: number; text: string; kind: string; seat: number | null; event: unknown };

/** Le type d'un évènement, que le moteur l'écrive `{type: "x"}` ou `{"X": {…}}`. */
export function eventKind(event: unknown): string {
  if (typeof event === "string") return event;
  if (event && typeof event === "object") {
    const type = (event as { type?: unknown }).type;
    if (typeof type === "string") return type;
    return Object.keys(event)[0] ?? "";
  }
  return "";
}

/** Le siège qu'un évènement concerne, s'il en nomme un. */
export function eventSeat(event: unknown): number | null {
  if (!event || typeof event !== "object") return null;
  const flat = event as Record<string, unknown>;
  const body = typeof flat.type === "string" ? flat : (Object.values(flat)[0] as Record<string, unknown> | undefined);
  const seat = body && typeof body === "object" ? body.seat : undefined;
  return typeof seat === "number" ? seat : null;
}

/** Les évènements d'une mise à jour qui se racontent. `first` : le numéro du premier, clé stable de chaque ligne. */
export function tellKitEvents(events: KitTold[], first: number): KitJournalEntry[] {
  const out: KitJournalEntry[] = [];
  events.forEach((entry, index) => {
    if (!entry.text) return;
    out.push({ key: first + index, text: entry.text, kind: eventKind(entry.event), seat: eventSeat(entry.event), event: entry.event });
  });
  return out;
}

export function readKitSave(storageKey: string): KitSave | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const save = raw ? (JSON.parse(raw) as Partial<KitSave> | null) : null;
    // Une sauvegarde d'une autre forme est oubliée plutôt que de faire tomber la page.
    if (
      !save ||
      (typeof save.seat !== "number" && save.seat !== null) ||
      !Array.isArray(save.bots) ||
      !Array.isArray(save.record?.config?.players) ||
      !Array.isArray(save.record.actions)
    ) {
      if (raw) window.localStorage.removeItem(storageKey);
      return null;
    }
    return save as KitSave;
  } catch {
    return null;
  }
}

export function writeKitSave(storageKey: string, save: KitSave | null): void {
  try {
    if (save) window.localStorage.setItem(storageKey, JSON.stringify(save));
    else window.localStorage.removeItem(storageKey);
  } catch {
    // Stockage refusé (navigation privée) : la partie se joue, sans reprise.
  }
}

/** Un morceau d'une phrase du moteur : du texte, ou le nom d'une carte à mettre en valeur. */
export type KitTextPart = { text: string; card?: string };

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Prépare le découpage des phrases du moteur : les noms de cartes y sont rendus
 * à part. Un nom n'est reconnu qu'entier, le plus long d'abord.
 */
export function nameSplitter(names: Iterable<[name: string, code: string]>): (text: string) => KitTextPart[] {
  const byName = new Map<string, string>();
  for (const [name, code] of names) {
    if (name.length >= 3 && !byName.has(name)) byName.set(name, code);
  }
  if (byName.size === 0) return (text) => [{ text }];
  const sorted = [...byName.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${sorted.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return (text) => {
    const parts: KitTextPart[] = [];
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      if (index > last) parts.push({ text: text.slice(last, index) });
      parts.push({ text: match[0], card: byName.get(match[0]) });
      last = index + match[0].length;
    }
    if (last < text.length) parts.push({ text: text.slice(last) });
    return parts.length > 0 ? parts : [{ text }];
  };
}

export type { BotLevel };

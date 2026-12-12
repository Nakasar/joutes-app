/**
 * Ce que la table Donjon & Procrastination déduit d'une vue du moteur : quels
 * éléments portent quels choix. Sans React, pour être testé seul.
 *
 * Clés : `c12` pour la carte 12, `d0-1` pour le dé 1 du siège 0, `esb` pour
 * l'Esbroufe du joueur.
 */

import type { DnpAction, DnpDie, DnpFieldCard, DnpRole, DnpView } from "@/lib/engine/dnp/types";

export const cardKey = (id: number) => `c${id}`;
export const dieKey = (seat: number, index: number) => `d${seat}-${index}`;
export const ESBROUFE_KEY = "esb";

/** Ce qu'on clique pour faire un choix. */
export function dnpSubjectOf(action: DnpAction): string | null {
  switch (action.type) {
    case "fighter":
    case "support":
    case "pick":
      return cardKey(action.card);
    case "die":
      return dieKey(action.seat, action.index);
    case "bluff":
      return ESBROUFE_KEY;
    default:
      return null;
  }
}

/** Les éléments que la table dessine et qu'on peut donc cliquer, pour le joueur assis en `me`. */
export function dnpClickable(view: DnpView, me: number): Set<string> {
  const keys = new Set<string>([ESBROUFE_KEY]);
  view.players.forEach((player, seat) => {
    for (const card of player.field) if (card.id !== null) keys.add(cardKey(card.id));
    for (const card of player.score) keys.add(cardKey(card.id));
    player.dice.forEach((_, index) => keys.add(dieKey(seat, index)));
    if (seat === me) for (const card of player.hand ?? []) keys.add(cardKey(card.id));
  });
  return keys;
}

/** Tous les objets visibles d'une vue : identifiant → code de carte. */
export function dnpCodes(view: DnpView): Map<number, string> {
  const out = new Map<number, string>();
  for (const player of view.players) {
    for (const card of player.field) if (card.id !== null && card.code) out.set(card.id, card.code);
    for (const card of [...(player.hand ?? []), ...player.score, ...player.discard, ...player.destroyed]) {
      out.set(card.id, card.code);
    }
  }
  return out;
}

/**
 * La classe qui domine entre deux Combattants (livret p. 4 : Force bat
 * Agilité, Agilité bat Magie, Magie bat Force), ou `null`.
 */
export function dominant(a: string | undefined, b: string | undefined): string | null {
  const beats: Record<string, string> = { force: "agilite", agilite: "magie", magie: "force" };
  if (a && b && beats[a] === b) return a;
  if (a && b && beats[b] === a) return b;
  return null;
}

/** La manche telle que le récit la raconte : le terrain, les dés et le total de chaque joueur. */
export type DnpStage = {
  round: number;
  sides: { field: DnpFieldCard[]; dice: DnpDie[]; total: number | null }[];
};

type StageRef = { id: number; def: number } | null | undefined;
type StageEvent = {
  type?: string;
  round?: number;
  seat?: number;
  role?: DnpRole;
  card?: StageRef;
  old?: StageRef;
  new?: StageRef;
  cards?: StageRef[];
  faces?: number[];
  index?: number;
  to?: number;
  totals?: number[];
  from?: string;
};

/**
 * La manche rejouée depuis ses évènements. Une manche se résout d'une traite
 * dans le moteur : la vue montre déjà la suivante quand le récit en est encore
 * aux dés. La table affiche donc cette reconstitution tant que le récit a du
 * retard. Elle ne connaît que ce que les évènements disent : ni les valeurs
 * modifiées ni le doublement, que la vue seule porte.
 */
export function dnpStage(events: unknown[], seats: number, codeOf: (def: number) => string | undefined): DnpStage | null {
  let stage: DnpStage | null = null;
  const drop = (id: number | undefined) => {
    if (id === undefined || !stage) return;
    for (const side of stage.sides) side.field = side.field.filter((entry) => entry.id !== id);
  };
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const event = raw as StageEvent;
    if (event.type === "round_started") {
      stage = {
        round: event.round ?? 0,
        sides: Array.from({ length: seats }, () => ({ field: [], dice: [], total: null })),
      };
      continue;
    }
    const side = stage && event.seat !== undefined ? stage.sides[event.seat] : undefined;
    if (!stage) continue;
    switch (event.type) {
      case "placed":
        side?.field.push({
          id: event.card?.id ?? null,
          code: event.card ? (codeOf(event.card.def) ?? null) : null,
          role: event.role ?? "fighter",
          face_up: false,
          value: null,
          doubled: false,
        });
        break;
      case "revealed": {
        if (!side || !event.card) break;
        const { id, def } = event.card;
        const entry =
          side.field.find((card) => card.id === id) ??
          side.field.find((card) => card.id === null && !card.face_up && card.role === event.role);
        const shown = { id, code: codeOf(def) ?? null, role: event.role ?? "fighter", face_up: true, value: null, doubled: false };
        if (entry) Object.assign(entry, shown);
        else side.field.push(shown);
        break;
      }
      case "replaced": {
        const entry = side?.field.find((card) => card.id === event.old?.id);
        if (entry && event.new) Object.assign(entry, { id: event.new.id, code: codeOf(event.new.def) ?? null });
        break;
      }
      case "rolled":
        side?.dice.push(...(event.faces ?? []).map((face) => ({ face, cancelled: false })));
        break;
      case "die_changed":
        if (side && event.index !== undefined && side.dice[event.index] && event.to !== undefined) {
          side.dice[event.index] = { ...side.dice[event.index], face: event.to };
        }
        break;
      case "die_cancelled":
        if (side && event.index !== undefined && side.dice[event.index]) {
          side.dice[event.index] = { ...side.dice[event.index], cancelled: true };
        }
        break;
      case "totals":
        (event.totals ?? []).forEach((total, seat) => {
          if (stage?.sides[seat]) stage.sides[seat].total = total;
        });
        break;
      case "won":
      case "lost":
        for (const card of event.cards ?? []) drop(card?.id);
        break;
      case "discarded":
      case "moved":
        if (event.from === "field") drop(event.card?.id);
        break;
      default:
        break;
    }
  }
  return stage;
}

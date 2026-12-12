/**
 * Ce que la table NeuroScape déduit d'une vue du moteur : quels éléments
 * portent quels choix. Sans React, pour être testé seul.
 *
 * Clés : `o12` pour la carte 12, `p1` pour le joueur 1, `i3` pour l'action 3 du cache.
 */

import type { NeuroAction, NeuroPerm, NeuroView } from "@/lib/engine/neuro/types";

export const objKey = (id: number) => `o${id}`;
export const playerKey = (seat: number) => `p${seat}`;
export const itemKey = (id: number) => `i${id}`;

/** Ce qu'on clique pour faire un choix. */
export function neuroSubjectOf(action: NeuroAction): string | null {
  if (typeof action === "string") return null;
  if ("Play" in action) return objKey(action.Play.card);
  if ("Activate" in action) return objKey(action.Activate.obj);
  if ("Card" in action) return objKey(action.Card);
  if ("Block" in action) return objKey(action.Block.blocker);
  if ("Target" in action) {
    const target = action.Target;
    if ("Obj" in target) return objKey(target.Obj);
    if ("Player" in target) return playerKey(target.Player);
    if ("Item" in target) return itemKey(target.Item);
  }
  return null;
}

/** Les éléments que la table dessine et qu'on peut donc cliquer, pour le joueur assis en `me`. */
export function neuroClickable(view: NeuroView, me: number): Set<string> {
  const keys = new Set<string>();
  for (const perm of view.table) keys.add(objKey(perm.id));
  for (const item of view.cache) keys.add(itemKey(item.id));
  view.players.forEach((player, seat) => {
    keys.add(playerKey(seat));
    if (seat === me) for (const card of player.hand ?? []) keys.add(objKey(card.id));
  });
  return keys;
}

/** Tous les objets visibles d'une vue : identifiant → code de carte. */
export function neuroCodes(view: NeuroView): Map<number, string> {
  const out = new Map<number, string>();
  for (const perm of view.table) if (perm.code) out.set(perm.id, perm.code);
  for (const player of view.players) {
    for (const card of [...(player.hand ?? []), ...player.bin, ...player.purge]) out.set(card.id, card.code);
    if (player.deck_top) out.set(player.deck_top.id, player.deck_top.code);
  }
  return out;
}

export type NeuroBoard = {
  /** Les personnages et les trojans d'un joueur, dans l'ordre du moteur. */
  characters: NeuroPerm[];
  /** Ce qui est attaché à chaque carte en jeu (équipements, programmes), par identifiant de l'hôte. */
  attached: Map<number, NeuroPerm[]>;
  /** Les programmes attachés au Mainframe du joueur, et ses environnements. */
  mainframe: NeuroPerm[];
};

/**
 * Le plateau d'un joueur : une carte attachée se range sous son hôte, où que
 * soit son contrôleur ; le reste est à celui qui le contrôle.
 */
export function neuroBoard(view: NeuroView, seat: number): NeuroBoard {
  const attached = new Map<number, NeuroPerm[]>();
  const characters: NeuroPerm[] = [];
  const mainframe: NeuroPerm[] = [];
  const ids = new Set(view.table.map((perm) => perm.id));
  for (const perm of view.table) {
    const hosts = perm.attached_to.filter((id) => ids.has(id));
    if (hosts.length > 0) {
      for (const host of hosts) attached.set(host, [...(attached.get(host) ?? []), perm]);
      continue;
    }
    if (perm.host !== null) {
      if (perm.host === seat) mainframe.push(perm);
      continue;
    }
    if (perm.controller !== seat) continue;
    if (perm.zone === "Arena") characters.push(perm);
    else mainframe.push(perm);
  }
  return { characters, attached, mainframe };
}

/** Les étapes que la barre du tour affiche, et celles du moteur qu'elles couvrent. */
export const NEURO_STEPS: { key: string; steps: string[] }[] = [
  { key: "SystemCheck", steps: ["SystemCheck", "Refresh"] },
  { key: "DrawInstall", steps: ["DrawInstall"] },
  { key: "ForceQuit", steps: ["ForceQuit"] },
  { key: "Deploy", steps: ["Deploy"] },
  { key: "Netcheck", steps: ["Netcheck"] },
  { key: "Combat", steps: ["CombatStart", "Attackers", "AfterAttackers", "Blockers", "AfterBlockers", "Damage", "CombatEnd", "TurnEnd"] },
];

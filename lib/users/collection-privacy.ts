import { ObjectId } from "mongodb";

import type { AchievementMetric } from "@/lib/achievements/metrics-catalog";

/**
 * La collection cachée au cercle (amis, membres des groupes).
 *
 * Un seul champ du compte, `privacy.hideCollection`, lu à deux endroits :
 * « Qui possède » (`lib/db/social-ownership.ts`), qui écarte ces joueurs de la
 * liste, et la demande d'emprunt (`createLoanRequest`), qui leur répond comme à
 * quelqu'un qui ne possède pas l'objet. Le même refus dans les deux cas : un
 * message différent dirait ce que le réglage doit taire.
 *
 * Les succès tirés de la collection (`COLLECTION_METRICS`) disparaissent aussi
 * du profil vu par les autres (`lib/achievements/board-data.ts`).
 *
 * Ce qui reste visible, et c'est voulu : les collections de groupe (elles
 * appartiennent au groupe), les prêts en cours (les deux joueurs les
 * connaissent déjà) et les listes de vente, publiques par nature.
 */

export const HIDE_COLLECTION_FIELD = "privacy.hideCollection";

/**
 * Les succès qui se lisent dans la collection personnelle : un visiteur ne les
 * voit pas sur le profil d'un joueur qui la cache. Leur rang (et le périmètre
 * d'un Play Set : « SFD · Riftbound ») dirait ce qu'il possède.
 */
export const COLLECTION_METRICS: ReadonlySet<string> = new Set<AchievementMetric>([
  "collection.cards",
  "collection.foils",
  "collection.playset",
  "collection.collectorset",
  "collection.boosters",
  "products.owned",
  "products.painted",
  "rpg.line",
]);

/** Vrai si ce succès se lit dans la collection personnelle. */
export function readsCollection(achievement: { metric?: string }): boolean {
  return achievement.metric !== undefined && COLLECTION_METRICS.has(achievement.metric);
}

/** Le filtre Mongo des comptes, parmi `userIds`, qui cachent leur collection. */
export function hiddenCollectionFilter(userIds: string[]) {
  return {
    _id: { $in: userIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) },
    [HIDE_COLLECTION_FIELD]: true,
  };
}

/** Vrai si ce document de compte cache sa collection. Absent = visible. */
export function isCollectionHidden(user: Record<string, unknown> | null | undefined): boolean {
  const privacy = user?.privacy as { hideCollection?: unknown } | undefined;
  return privacy?.hideCollection === true;
}

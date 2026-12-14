import { ObjectId } from "mongodb";

/**
 * La collection cachée au cercle (amis, membres des groupes).
 *
 * Un seul champ du compte, `privacy.hideCollection`, lu à deux endroits :
 * « Qui possède » (`lib/db/social-ownership.ts`), qui écarte ces joueurs de la
 * liste, et la demande d'emprunt (`createLoanRequest`), qui leur répond comme à
 * quelqu'un qui ne possède pas l'objet. Le même refus dans les deux cas : un
 * message différent dirait ce que le réglage doit taire.
 *
 * Ce qui reste visible, et c'est voulu : les collections de groupe (elles
 * appartiennent au groupe), les prêts en cours (les deux joueurs les
 * connaissent déjà) et les listes de vente, publiques par nature.
 */

export const HIDE_COLLECTION_FIELD = "privacy.hideCollection";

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

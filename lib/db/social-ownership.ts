import 'server-only';

import { ObjectId, type Document } from "mongodb";
import db from "@/lib/mongodb";
import { getHiddenCollectionUserIds, getSocialCircle } from "@/lib/db/social-circle";
import { getUsersByIds } from "@/lib/db/users";
import { RPG_ATTRIBUTES } from "@/lib/constants/rpg-products";
import type { LoanItemType, SocialOwner } from "@/lib/types/Loan";

export type { SocialOwner };

/**
 * « Chez mes amis et mes groupes » : qui, dans le cercle d'un joueur (amis,
 * membres de ses groupes, collections de ses groupes), possède une carte ou un
 * produit — et s'il peut le prêter ou le vend.
 *
 * Cartes et produits passent par le même calcul : la fiche carte, la fiche
 * produit et la liste de souhaits le partagent.
 */

/** Ce qu'on cherche. Un produit peut viser son titre (`work`) : VF ou VO, peu importe. */
export type OwnershipTarget =
  | { itemType: "card"; cardId: string }
  | {
      itemType: "product";
      gameId: string;
      productId: string;
      anyLanguage?: boolean;
      /** Impressions déjà connues du titre (souhait « VF ou VO ») : évite de les relire. */
      productIds?: string[];
    };

type EntryRow = {
  _id: ObjectId;
  userId?: ObjectId;
  playGroupId?: ObjectId;
  cardId?: string;
  productId?: string;
  gameId?: ObjectId;
  format?: string;
  borrowedBy?: string;
};

/** Les identifiants de produit que vise une cible : le produit, et son titre dans les autres langues. */
export async function productIdsFor(target: Extract<OwnershipTarget, { itemType: "product" }>): Promise<string[]> {
  if (target.productIds?.length) return target.productIds;
  if (!target.anyLanguage || !ObjectId.isValid(target.gameId)) return [target.productId];
  const gameId = new ObjectId(target.gameId);
  const product = await db
    .collection("products")
    .findOne({ gameId, id: target.productId }, { projection: { [`attributes.${RPG_ATTRIBUTES.work}`]: 1 } });
  const work = product?.attributes?.[RPG_ATTRIBUTES.work];
  if (typeof work !== "string" || !work) return [target.productId];
  const siblings = await db
    .collection("products")
    .find({ gameId, [`attributes.${RPG_ATTRIBUTES.work}`]: work }, { projection: { _id: 0, id: 1 } })
    .toArray();
  return [...new Set([target.productId, ...siblings.map((doc) => doc.id as string)])];
}

export function targetKey(target: OwnershipTarget): string {
  return target.itemType === "card" ? `card:${target.cardId}` : `product:${target.gameId}:${target.productId}`;
}

/**
 * Qui possède chaque cible, dans le cercle du joueur. Une seule passe pour
 * toutes les cibles : la liste de souhaits en demande une page entière.
 */
export async function getSocialOwnershipBatch(
  viewerId: string,
  targets: OwnershipTarget[]
): Promise<Map<string, SocialOwner[]>> {
  const result = new Map<string, SocialOwner[]>(targets.map((target) => [targetKey(target), []]));
  if (targets.length === 0) return result;

  const circle = await getSocialCircle(viewerId);
  const circleIds = [...circle.friendIds, ...circle.memberIds].filter((id) => ObjectId.isValid(id));
  // Ceux qui cachent leur collection n'y figurent pas, même s'ils possèdent
  // l'objet : le réglage vaut pour toutes les fiches et toutes les listes.
  const hidden = await getHiddenCollectionUserIds(circleIds);
  const userIds = circleIds.filter((id) => !hidden.has(id));
  const groupIds = circle.groups.map((group) => group.id).filter((id) => ObjectId.isValid(id));
  if (userIds.length === 0 && groupIds.length === 0) return result;

  const ownerOr = [
    ...(userIds.length ? [{ userId: { $in: userIds.map((id) => new ObjectId(id)) } }] : []),
    ...(groupIds.length ? [{ playGroupId: { $in: groupIds.map((id) => new ObjectId(id)) } }] : []),
  ];

  // Chaque cible produit peut viser plusieurs impressions (son titre).
  const productIdsByTarget = new Map<string, string[]>();
  await Promise.all(
    targets.map(async (target) => {
      if (target.itemType === "product") productIdsByTarget.set(targetKey(target), await productIdsFor(target));
    })
  );
  const cardIds = targets.flatMap((target) => (target.itemType === "card" ? [target.cardId] : []));
  const productIds = [...new Set([...productIdsByTarget.values()].flat())];
  // Un identifiant de produit n'est unique que dans son jeu : chaque requête sur
  // les produits se limite aux jeux des cibles.
  const productGameIds = [
    ...new Set(targets.flatMap((target) => (target.itemType === "product" && ObjectId.isValid(target.gameId) ? [target.gameId] : []))),
  ].map((id) => new ObjectId(id));

  const projection = { _id: 1, userId: 1, playGroupId: 1, cardId: 1, productId: 1, gameId: 1, format: 1, borrowedBy: 1 };
  const [cardEntries, productEntries] = await Promise.all([
    cardIds.length
      ? db.collection<EntryRow>("collection-cards").find({ cardId: { $in: cardIds }, $or: ownerOr }, { projection }).toArray()
      : Promise.resolve([] as EntryRow[]),
    productIds.length
      ? db
          .collection<EntryRow>("collection-products")
          .find({ productId: { $in: productIds }, gameId: { $in: productGameIds }, $or: ownerOr }, { projection })
          .toArray()
      : Promise.resolve([] as EntryRow[]),
  ]);
  const entries = [...cardEntries, ...productEntries];
  if (entries.length === 0) return result;

  const [saleDocs, productDocs, users, requested] = await Promise.all([
    db
      .collection("sellListItems")
      .find(
        { collectionEntryId: { $in: entries.map((entry) => entry._id) } },
        { projection: { collectionEntryId: 1, sellListId: 1, price: 1, currency: 1 } }
      )
      .toArray(),
    productIds.length
      ? db
          .collection("products")
          .find(
            { id: { $in: productIds }, gameId: { $in: productGameIds } },
            { projection: { _id: 0, id: 1, gameId: 1, [`attributes.${RPG_ATTRIBUTES.lang}`]: 1 } }
          )
          .toArray()
      : Promise.resolve([] as Document[]),
    getUsersByIds([...new Set(entries.flatMap((entry) => (entry.userId ? [entry.userId.toString()] : [])))]),
    pendingRequests(viewerId, targets, productIdsByTarget),
  ]);

  const saleByEntry = new Map(saleDocs.map((doc) => [doc.collectionEntryId.toString(), doc]));
  const langByProduct = new Map(
    productDocs.map((doc) => [
      `${doc.gameId?.toString()}:${doc.id as string}`,
      doc.attributes?.[RPG_ATTRIBUTES.lang] as string | undefined,
    ])
  );
  const userById = new Map(users.map((user) => [user.id, user]));
  const groupById = new Map(circle.groups.map((group) => [group.id, group]));
  const friends = new Set(circle.friendIds);

  for (const target of targets) {
    const key = targetKey(target);
    const matching =
      target.itemType === "card"
        ? cardEntries.filter((entry) => entry.cardId === target.cardId)
        : productEntries.filter(
            (entry) =>
              entry.gameId?.toString() === target.gameId && productIdsByTarget.get(key)!.includes(entry.productId!)
          );

    const byOwner = new Map<string, SocialOwner>();
    for (const entry of matching) {
      const kind = entry.playGroupId ? "playGroup" : "user";
      const id = (entry.playGroupId ?? entry.userId)!.toString();
      let owner = byOwner.get(id);
      if (!owner) {
        if (kind === "user") {
          const user = userById.get(id);
          if (!user) continue;
          owner = {
            kind,
            id,
            name: user.displayName || user.username,
            ...(user.avatar ? { avatar: user.avatar } : {}),
            relation: friends.has(id) ? "friend" : "member",
            groups: circle.groupsByMember.get(id) ?? [],
            copies: 0,
            available: 0,
            ...(requested.get(key)?.has(id) ? { requested: true } : {}),
          };
        } else {
          const group = groupById.get(id);
          if (!group) continue;
          owner = { kind, id, name: group.name, copies: 0, available: 0 };
        }
        byOwner.set(id, owner);
      }

      owner.copies += 1;
      const sale = saleByEntry.get(entry._id.toString());
      if (sale && (!owner.forSale || (sale.price ?? Infinity) < (owner.forSale.price ?? Infinity))) {
        owner.forSale = {
          sellListId: sale.sellListId.toString(),
          ...(typeof sale.price === "number" ? { price: sale.price, currency: sale.currency } : {}),
        };
      }
      if (entry.borrowedBy) owner.lentTo ??= entry.borrowedBy;
      const free = !entry.borrowedBy && !sale && entry.format !== "pdf";
      if (free) owner.available += 1;
      const itemId = entry.productId ?? entry.cardId;
      if (itemId && (!owner.itemId || (free && owner.available === 1))) owner.itemId = itemId;
      const lang = entry.productId ? langByProduct.get(`${entry.gameId?.toString()}:${entry.productId}`) : undefined;
      if (lang && !owner.languages?.includes(lang)) owner.languages = [...(owner.languages ?? []), lang];
    }

    result.set(
      key,
      [...byOwner.values()].sort(
        (a, b) =>
          Number(b.available > 0) - Number(a.available > 0) ||
          Number(b.relation === "friend") - Number(a.relation === "friend") ||
          a.name.localeCompare(b.name, "fr")
      )
    );
  }

  return result;
}

/** Pour chaque cible, les propriétaires auprès de qui le joueur a déjà une demande en attente. */
async function pendingRequests(
  viewerId: string,
  targets: OwnershipTarget[],
  productIds: Map<string, string[]>
): Promise<Map<string, Set<string>>> {
  const docs = ObjectId.isValid(viewerId)
    ? await db
        .collection("loan-requests")
        .find(
          {
            requesterId: new ObjectId(viewerId),
            status: "pending",
            $or: targets.map((target) =>
              target.itemType === "card"
                ? { itemType: "card", itemId: target.cardId }
                : {
                    itemType: "product",
                    // Un identifiant de produit n'est unique que dans son jeu.
                    ...(ObjectId.isValid(target.gameId) ? { gameId: new ObjectId(target.gameId) } : {}),
                    itemId: { $in: productIds.get(targetKey(target)) ?? [target.productId] },
                  }
            ),
          },
          { projection: { itemType: 1, itemId: 1, gameId: 1, ownerId: 1 } }
        )
        .toArray()
    : [];
  const result = new Map<string, Set<string>>();
  for (const target of targets) {
    const itemIds = target.itemType === "product" ? (productIds.get(targetKey(target)) ?? [target.productId]) : [target.cardId];
    const owners = docs
      .filter(
        (doc) =>
          doc.itemType === target.itemType &&
          itemIds.includes(doc.itemId) &&
          (target.itemType === "card" || doc.gameId?.toString() === target.gameId)
      )
      .map((doc) => doc.ownerId.toString());
    result.set(targetKey(target), new Set(owners));
  }
  return result;
}

export async function getSocialOwnership(viewerId: string, target: OwnershipTarget): Promise<SocialOwner[]> {
  return (await getSocialOwnershipBatch(viewerId, [target])).get(targetKey(target)) ?? [];
}

/** En bref, pour une tuile : combien de propriétaires dans le cercle, combien prêteraient. */
export type CircleSummary = { owners: number; available: number };

/**
 * Le résumé « chez mes amis et groupes » de chaque souhait d'une page de
 * wishlist, cartes et produits. Clé : l'identifiant du souhait.
 */
export async function getCircleSummaries(
  viewerId: string,
  items: { id: string; itemType?: LoanItemType; cardId: string; productId?: string; gameId: string; anyLanguage?: boolean; matchProductIds?: string[] }[]
): Promise<Map<string, CircleSummary>> {
  const targetOf = (item: (typeof items)[number]): OwnershipTarget =>
    item.itemType === "product" && item.productId
      ? {
          itemType: "product",
          gameId: item.gameId,
          productId: item.productId,
          anyLanguage: item.anyLanguage,
          ...(item.matchProductIds ? { productIds: item.matchProductIds } : {}),
        }
      : { itemType: "card", cardId: item.cardId };
  const owners = await getSocialOwnershipBatch(viewerId, items.map(targetOf));
  return new Map(
    items.map((item) => {
      const list = owners.get(targetKey(targetOf(item))) ?? [];
      return [item.id, { owners: list.length, available: list.filter((owner) => owner.available > 0).length }];
    })
  );
}

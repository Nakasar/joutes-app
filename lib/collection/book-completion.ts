import type { ProductCopies } from "@/lib/collection/product-ownership";
import { RPG_CORE_CATEGORY } from "@/lib/constants/rpg-products";

/** Ce qu'il faut savoir d'un produit pour compter les titres d'une gamme. */
export type BookCatalogEntry = {
  id: string;
  setCode?: string;
  /** Titre commun à la VO et à ses traductions ; absent = le produit est son propre titre. */
  work?: string;
  category?: string;
};

export type BookLineCompletion = {
  setCode: string;
  titlesOwned: number;
  titlesTotal: number;
};

export type BookCompletion = {
  titlesOwned: number;
  titlesTotal: number;
  coreOwned: number;
  coreTotal: number;
  lines: BookLineCompletion[];
};

/**
 * Complétion d'une gamme de jeu de rôle, **en titres**.
 *
 * Un même livre existe souvent en version originale et en traduction : deux
 * produits au catalogue, deux ISBN, deux couvertures. Le rôliste qui a la VF
 * a pourtant le livre — le compter deux fois au dénominateur rendrait la
 * gamme incomplétable sans acheter chaque livre en double. Les produits qui
 * partagent un attribut `work` forment donc un seul titre, possédé dès qu'une
 * de ses impressions l'est.
 *
 * Un titre est un livre de base dès qu'une de ses impressions est classée
 * comme tel ; il appartient à la ligne (`setCode`) de sa première impression,
 * les deux versions d'un livre n'ayant aucune raison d'en changer.
 */
export function bookCompletion(products: BookCatalogEntry[], copies: ProductCopies): BookCompletion {
  const titles = new Map<string, { setCode?: string; core: boolean; owned: boolean }>();

  for (const product of products) {
    const key = product.work && product.work.length > 0 ? `work:${product.work}` : `id:${product.id}`;
    const title = titles.get(key) ?? { setCode: product.setCode, core: false, owned: false };
    title.setCode ??= product.setCode;
    title.core ||= product.category === RPG_CORE_CATEGORY;
    title.owned ||= (copies[product.id] ?? 0) > 0;
    titles.set(key, title);
  }

  const lines = new Map<string, BookLineCompletion>();
  let titlesOwned = 0;
  let coreOwned = 0;
  let coreTotal = 0;

  for (const title of titles.values()) {
    if (title.owned) titlesOwned += 1;
    if (title.core) {
      coreTotal += 1;
      if (title.owned) coreOwned += 1;
    }
    if (title.setCode) {
      const line = lines.get(title.setCode) ?? { setCode: title.setCode, titlesOwned: 0, titlesTotal: 0 };
      line.titlesTotal += 1;
      if (title.owned) line.titlesOwned += 1;
      lines.set(title.setCode, line);
    }
  }

  return {
    titlesOwned,
    titlesTotal: titles.size,
    coreOwned,
    coreTotal,
    lines: [...lines.values()].sort((a, b) => a.setCode.localeCompare(b.setCode)),
  };
}

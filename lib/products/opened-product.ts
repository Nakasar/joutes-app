import "server-only";

import { ObjectId } from "mongodb";
import { getGameProduct } from "@/lib/db/products";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { normalizeBarcode } from "@/lib/products/barcode";

/** La fiche qu'une adresse demande d'ouvrir (`?product=`), et d'où l'on vient. */
export type OpenedProduct = {
  product: { id: string; name: string };
  /** Code-barres qui l'a fait ouvrir, mis en évidence sur la fiche. */
  code?: string;
  /** Le jeu d'où l'on a scanné, quand ce n'est pas celui-ci. */
  from?: { slug: string; name: string };
};

/**
 * Relit `?product=`, `?code=` et `?from=` : un lien partagé, ou le scanner
 * qui a trouvé un produit dans un autre jeu, ouvre la fiche dès le rendu.
 * Un produit inconnu n'ouvre rien.
 */
export async function readOpenedProduct(
  gameId: string,
  params: URLSearchParams
): Promise<OpenedProduct | null> {
  const productId = params.get("product");
  if (!productId) return null;

  const product = await getGameProduct(new ObjectId(gameId), productId);
  if (!product) return null;

  const code = normalizeBarcode(params.get("code") ?? "")?.code;
  const fromSlug = params.get("from");
  const fromGame = fromSlug ? await readGameBySlugOrId(fromSlug) : null;

  return {
    product: { id: product.id, name: product.name },
    ...(code ? { code } : {}),
    ...(fromGame && fromGame.id !== gameId
      ? { from: { slug: fromGame.slug ?? fromGame.id, name: fromGame.name } }
      : {}),
  };
}

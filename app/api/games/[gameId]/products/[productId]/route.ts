import { NextResponse } from "next/server";
import { getGameBySlugOrId } from "@/lib/db/games";
import { getProductDetail } from "@/lib/db/products-collection";

/**
 * Fiche publique d'un produit — consultable sans compte : ce que dit le
 * catalogue (infos de l'éditeur, autres impressions) et « Sur Joutes ». Ni
 * exemplaires ni suivi : ceux-là passent par
 * `/api/collection/games/[gameSlug]/products/[productId]`, qui exige une session.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ gameId: string; productId: string }> }
) {
  const { gameId, productId } = await params;

  const game = await getGameBySlugOrId(gameId);
  if (!game?.features?.products) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }

  try {
    const detail = await getProductDetail(null, game.id, productId);
    if (!detail) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (error) {
    console.error("Error fetching public product detail:", error);
    return NextResponse.json({ error: "Failed to fetch product" }, { status: 500 });
  }
}

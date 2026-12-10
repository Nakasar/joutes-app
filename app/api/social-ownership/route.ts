import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getGameBySlugOrId } from "@/lib/db/games";
import { getSocialOwnership, type OwnershipTarget } from "@/lib/db/social-ownership";

/**
 * Qui possède une carte ou un produit parmi mes amis, les membres de mes
 * groupes et les collections de mes groupes.
 *
 * `?itemType=card&cardId=…` ou `?itemType=product&game=…&productId=…[&anyLanguage=1]`.
 */
export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const params = request.nextUrl.searchParams;
  let target: OwnershipTarget;
  if (params.get("itemType") === "product") {
    const game = await getGameBySlugOrId(params.get("game") ?? "");
    const productId = params.get("productId");
    if (!game || !productId) return NextResponse.json({ error: "Produit introuvable" }, { status: 404 });
    target = { itemType: "product", gameId: game.id, productId, anyLanguage: params.get("anyLanguage") === "1" };
  } else {
    const cardId = params.get("cardId");
    if (!cardId) return NextResponse.json({ error: "Carte introuvable" }, { status: 404 });
    target = { itemType: "card", cardId };
  }

  try {
    return NextResponse.json({ owners: await getSocialOwnership(session.user.id, target) });
  } catch (error) {
    console.error("Lecture de « qui possède » en échec", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getGameBySlugOrId } from "@/lib/db/games";
import { getTrackingTarget, patchTracking, trackingResponse } from "@/lib/db/product-tracking";
import { trackingPatchSchema } from "@/lib/schemas/product-tracking.schema";

/**
 * Mon suivi d'un titre (issue #460) : statut, notes, scénarios cochés d'un
 * recueil. Le produit désigne le titre ; la VF et la VO partagent le suivi.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ gameSlug: string; productId: string }> }
) {
  const { gameSlug, productId } = await params;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const game = await getGameBySlugOrId(gameSlug);
  if (!game?.features?.products) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }
  const target = await getTrackingTarget(game, productId);
  if (!target) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 });
  }

  const parsed = trackingPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid body" }, { status: 400 });
  }

  try {
    const tracking = await patchTracking(session.user.id, target.gameId, target.key, parsed.data, target.scenarios);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key));
  } catch (error) {
    console.error("Error updating product tracking:", error);
    return NextResponse.json({ error: "Failed to update tracking" }, { status: 500 });
  }
}

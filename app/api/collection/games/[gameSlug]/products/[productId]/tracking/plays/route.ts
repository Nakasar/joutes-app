import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getGameBySlugOrId } from "@/lib/db/games";
import { addPlay, getTrackingTarget, TrackingError, trackingResponse } from "@/lib/db/product-tracking";
import { playInputSchema } from "@/lib/schemas/product-tracking.schema";

/** Ajouter une partie à mon suivi d'un titre (issue #460). */
export async function POST(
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

  const parsed = playInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid body" }, { status: 400 });
  }

  try {
    const tracking = await addPlay(session.user.id, target.gameId, target.key, parsed.data, target.scenarios);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key), { status: 201 });
  } catch (error) {
    if (error instanceof TrackingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Error adding play:", error);
    return NextResponse.json({ error: "Failed to add play" }, { status: 500 });
  }
}

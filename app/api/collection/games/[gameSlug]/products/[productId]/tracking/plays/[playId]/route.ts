import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getGameBySlugOrId } from "@/lib/db/games";
import {
  deletePlay,
  getTrackingTarget,
  TrackingError,
  trackingResponse,
  updatePlay,
} from "@/lib/db/product-tracking";
import { playInputSchema } from "@/lib/schemas/product-tracking.schema";

type Params = { params: Promise<{ gameSlug: string; productId: string; playId: string }> };

async function resolve(params: Params["params"]) {
  const { gameSlug, productId, playId } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const game = await getGameBySlugOrId(gameSlug);
  if (!game?.features?.products) {
    return { response: NextResponse.json({ error: "Game not found" }, { status: 404 }) };
  }
  const target = await getTrackingTarget(game, productId);
  if (!target) {
    return { response: NextResponse.json({ error: "Product not found" }, { status: 404 }) };
  }
  return { userId: session.user.id, target, playId };
}

/** Corriger une partie : elle est remplacée par ce qui est envoyé. */
export async function PUT(request: Request, { params }: Params) {
  const resolved = await resolve(params);
  if ("response" in resolved) return resolved.response;
  const { userId, target, playId } = resolved;

  const parsed = playInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid body" }, { status: 400 });
  }

  try {
    const tracking = await updatePlay(userId, target.gameId, target.key, playId, parsed.data, target.scenarios);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key));
  } catch (error) {
    if (error instanceof TrackingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Error updating play:", error);
    return NextResponse.json({ error: "Failed to update play" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const resolved = await resolve(params);
  if ("response" in resolved) return resolved.response;
  const { userId, target, playId } = resolved;

  try {
    const tracking = await deletePlay(userId, target.gameId, target.key, playId);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key));
  } catch (error) {
    if (error instanceof TrackingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Error deleting play:", error);
    return NextResponse.json({ error: "Failed to delete play" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";

import { deletePlay, trackingResponse, updatePlay } from "@/lib/db/product-tracking";
import { invalid, shareKeyOf } from "@/lib/api/library";
import { libraryTrackingTarget, trackingErrorResponse } from "@/lib/api/library-tracking";
import { playInputSchema } from "@/lib/schemas/product-tracking.schema";

type Params = { params: Promise<{ resourceId: string; playId: string }> };

/** Corriger une partie : elle est remplacée par ce qui est envoyé. */
export async function PUT(request: NextRequest, { params }: Params) {
  const { resourceId, playId } = await params;
  const target = await libraryTrackingTarget(resourceId, { requireUser: true, shareKey: shareKeyOf(request) });
  if ("response" in target) return target.response;
  const parsed = playInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const tracking = await updatePlay(target.userId!, target.gameId, target.key, playId, parsed.data, []);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key));
  } catch (error) {
    return trackingErrorResponse(error, "Modification d'une partie en échec");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { resourceId, playId } = await params;
  const target = await libraryTrackingTarget(resourceId, { requireUser: true, shareKey: shareKeyOf(request) });
  if ("response" in target) return target.response;
  try {
    const tracking = await deletePlay(target.userId!, target.gameId, target.key, playId);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key));
  } catch (error) {
    return trackingErrorResponse(error, "Suppression d'une partie en échec");
  }
}

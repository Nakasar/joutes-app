import { NextRequest, NextResponse } from "next/server";

import { getTracking, patchTracking, trackingResponse } from "@/lib/db/product-tracking";
import { invalid, shareKeyOf } from "@/lib/api/library";
import { libraryTrackingTarget, trackingErrorResponse } from "@/lib/api/library-tracking";
import { trackingPatchSchema } from "@/lib/schemas/product-tracking.schema";

type Params = { params: Promise<{ resourceId: string }> };

/** Mon suivi (si connecté) et « Sur Joutes ». */
export async function GET(request: NextRequest, { params }: Params) {
  const target = await libraryTrackingTarget((await params).resourceId, { requireUser: false, shareKey: shareKeyOf(request) });
  if ("response" in target) return target.response;
  const tracking = target.userId ? await getTracking(target.userId, target.gameId, target.key) : null;
  return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key));
}

/** Statut et notes. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const target = await libraryTrackingTarget((await params).resourceId, { requireUser: true, shareKey: shareKeyOf(request) });
  if ("response" in target) return target.response;
  const parsed = trackingPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const tracking = await patchTracking(target.userId!, target.gameId, target.key, parsed.data, []);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key));
  } catch (error) {
    return trackingErrorResponse(error, "Suivi d'une ressource en échec");
  }
}

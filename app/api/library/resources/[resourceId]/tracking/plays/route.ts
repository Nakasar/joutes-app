import { NextRequest, NextResponse } from "next/server";

import { addPlay, trackingResponse } from "@/lib/db/product-tracking";
import { invalid, shareKeyOf } from "@/lib/api/library";
import { libraryTrackingTarget, trackingErrorResponse } from "@/lib/api/library-tracking";
import { playInputSchema } from "@/lib/schemas/product-tracking.schema";

type Params = { params: Promise<{ resourceId: string }> };

/** Note une partie jouée ou menée. */
export async function POST(request: NextRequest, { params }: Params) {
  const target = await libraryTrackingTarget((await params).resourceId, { requireUser: true, shareKey: shareKeyOf(request) });
  if ("response" in target) return target.response;
  const parsed = playInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const tracking = await addPlay(target.userId!, target.gameId, target.key, parsed.data, []);
    return NextResponse.json(await trackingResponse(target.gameId, tracking, target.key), { status: 201 });
  } catch (error) {
    return trackingErrorResponse(error, "Ajout d'une partie en échec");
  }
}

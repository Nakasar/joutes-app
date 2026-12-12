import { NextRequest, NextResponse } from "next/server";

import { setFavorite } from "@/lib/db/library-resources";
import { librarySession, libraryErrorResponse, shareKeyOf, unauthenticated } from "@/lib/api/library";

type Params = { params: Promise<{ resourceId: string }> };

async function toggle(params: Params["params"], on: boolean, shareKey?: string) {
  const { resourceId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  try {
    return NextResponse.json(await setFavorite(resourceId, userId, on, shareKey));
  } catch (error) {
    return libraryErrorResponse(error, "Favori en échec");
  }
}

export async function PUT(request: NextRequest, { params }: Params) {
  return toggle(params, true, shareKeyOf(request));
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  return toggle(params, false);
}

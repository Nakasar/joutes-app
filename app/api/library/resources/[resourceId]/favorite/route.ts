import { NextRequest, NextResponse } from "next/server";

import { setFavorite } from "@/lib/db/library-resources";
import { librarySession, libraryErrorResponse, unauthenticated } from "@/lib/api/library";

type Params = { params: Promise<{ resourceId: string }> };

async function toggle(params: Params["params"], on: boolean) {
  const { resourceId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  try {
    return NextResponse.json(await setFavorite(resourceId, userId, on));
  } catch (error) {
    return libraryErrorResponse(error, "Favori en échec");
  }
}

export async function PUT(_request: NextRequest, { params }: Params) {
  return toggle(params, true);
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  return toggle(params, false);
}

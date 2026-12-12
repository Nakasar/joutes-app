import { NextRequest, NextResponse } from "next/server";

import { setCollectionFollow } from "@/lib/db/library-collections";
import { librarySession, libraryErrorResponse, shareKeyOf, unauthenticated } from "@/lib/api/library";

type Params = { params: Promise<{ collectionId: string }> };

async function toggle(params: Params["params"], on: boolean, shareKey?: string) {
  const { collectionId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  try {
    return NextResponse.json(await setCollectionFollow(collectionId, userId, on, shareKey));
  } catch (error) {
    return libraryErrorResponse(error, "Abonnement à une collection en échec");
  }
}

export async function PUT(request: NextRequest, { params }: Params) {
  return toggle(params, true, shareKeyOf(request));
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  return toggle(params, false);
}

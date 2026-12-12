import { NextRequest, NextResponse } from "next/server";

import { setCollectionFollow } from "@/lib/db/library-collections";
import { librarySession, libraryErrorResponse, unauthenticated } from "@/lib/api/library";

type Params = { params: Promise<{ collectionId: string }> };

async function toggle(params: Params["params"], on: boolean) {
  const { collectionId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  try {
    return NextResponse.json(await setCollectionFollow(collectionId, userId, on));
  } catch (error) {
    return libraryErrorResponse(error, "Abonnement à une collection en échec");
  }
}

export async function PUT(_request: NextRequest, { params }: Params) {
  return toggle(params, true);
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  return toggle(params, false);
}

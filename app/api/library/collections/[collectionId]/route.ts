import { NextRequest, NextResponse } from "next/server";

import {
  deleteCollection,
  getCollectionForViewer,
  isFollowingCollection,
  updateCollection,
} from "@/lib/db/library-collections";
import { invalid, librarySession, libraryErrorResponse, shareKeyOf, unauthenticated } from "@/lib/api/library";
import { collectionPatchSchema } from "@/lib/schemas/library.schema";

type Params = { params: Promise<{ collectionId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const { collectionId } = await params;
  const { userId, viewer } = await librarySession(shareKeyOf(request));
  const collection = await getCollectionForViewer(collectionId, viewer);
  if (!collection) return NextResponse.json({ error: "Collection introuvable" }, { status: 404 });
  return NextResponse.json({
    collection,
    following: userId ? await isFollowingCollection(collectionId, userId) : false,
    isOwner: userId === collection.ownerId,
  });
}

/** Modifie la collection ; `items` remplace la liste entière (ordre compris). */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { collectionId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = collectionPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await updateCollection(collectionId, userId, parsed.data));
  } catch (error) {
    return libraryErrorResponse(error, "Modification d'une collection en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { collectionId } = await params;
  const { userId, moderator } = await librarySession();
  if (!userId) return unauthenticated();
  try {
    await deleteCollection(collectionId, userId, { moderator });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return libraryErrorResponse(error, "Suppression d'une collection en échec");
  }
}

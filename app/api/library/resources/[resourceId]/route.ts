import { NextRequest, NextResponse } from "next/server";

import {
  deleteResource,
  getMyReview,
  getResourceForViewer,
  isFavorite,
  updateResource,
} from "@/lib/db/library-resources";
import { invalid, librarySession, libraryErrorResponse, shareKeyOf, unauthenticated } from "@/lib/api/library";
import { resourcePatchSchema } from "@/lib/schemas/library.schema";

type Params = { params: Promise<{ resourceId: string }> };

/** Une ressource, si la personne peut la lire, avec son favori et son avis. */
export async function GET(request: NextRequest, { params }: Params) {
  const { resourceId } = await params;
  const { userId, viewer } = await librarySession(shareKeyOf(request));
  const resource = await getResourceForViewer(resourceId, viewer);
  if (!resource) return NextResponse.json({ error: "Ressource introuvable" }, { status: 404 });
  const [favorite, myReview] = userId
    ? await Promise.all([isFavorite(resourceId, userId), getMyReview(resourceId, userId)])
    : [false, null];
  return NextResponse.json({ resource, favorite, myReview, isAuthor: userId === resource.authorId });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { resourceId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = resourcePatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await updateResource(resourceId, userId, parsed.data));
  } catch (error) {
    return libraryErrorResponse(error, "Modification d'une ressource en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { resourceId } = await params;
  const { userId, moderator } = await librarySession();
  if (!userId) return unauthenticated();
  try {
    await deleteResource(resourceId, userId, { moderator });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return libraryErrorResponse(error, "Suppression d'une ressource en échec");
  }
}

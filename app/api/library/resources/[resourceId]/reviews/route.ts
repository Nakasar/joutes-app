import { NextRequest, NextResponse } from "next/server";

import { deleteReview, getResourceForViewer, listReviews, upsertReview } from "@/lib/db/library-resources";
import { invalid, librarySession, libraryErrorResponse, shareKeyOf, unauthenticated } from "@/lib/api/library";
import { reviewInputSchema } from "@/lib/schemas/library.schema";

type Params = { params: Promise<{ resourceId: string }> };

/** Les avis d'une ressource, paginés (`?page=`). */
export async function GET(request: NextRequest, { params }: Params) {
  const { resourceId } = await params;
  const { viewer } = await librarySession(shareKeyOf(request));
  if (!(await getResourceForViewer(resourceId, viewer))) {
    return NextResponse.json({ error: "Ressource introuvable" }, { status: 404 });
  }
  const page = Number(request.nextUrl.searchParams.get("page") ?? "1") || 1;
  return NextResponse.json(await listReviews(resourceId, { page }));
}

/** Mon avis : le crée ou le remplace. */
export async function PUT(request: NextRequest, { params }: Params) {
  const { resourceId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = reviewInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await upsertReview(resourceId, userId, parsed.data, shareKeyOf(request)));
  } catch (error) {
    return libraryErrorResponse(error, "Avis en échec");
  }
}

/** Retire mon avis ; un modérateur retire celui qu'il désigne (`?reviewId=`). */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { resourceId } = await params;
  const { userId, moderator } = await librarySession();
  if (!userId) return unauthenticated();
  const reviewId = request.nextUrl.searchParams.get("reviewId") ?? undefined;
  try {
    await deleteReview(resourceId, userId, { moderator: moderator && Boolean(reviewId), reviewId });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return libraryErrorResponse(error, "Suppression d'un avis en échec");
  }
}

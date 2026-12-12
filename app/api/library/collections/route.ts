import { NextRequest, NextResponse } from "next/server";

import { createCollection, listPublicCollections } from "@/lib/db/library-collections";
import { invalid, librarySession, libraryErrorResponse, unauthenticated } from "@/lib/api/library";
import { collectionInputSchema } from "@/lib/schemas/library.schema";

/** Les collections publiques (`?gameId=`, `?ownerId=`, `?q=`, `?page=`). */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  return NextResponse.json(
    await listPublicCollections({
      gameId: params.get("gameId") ?? undefined,
      ownerId: params.get("ownerId") ?? undefined,
      q: params.get("q")?.slice(0, 120) ?? undefined,
      page: Number(params.get("page") ?? "1") || 1,
    }),
  );
}

export async function POST(request: NextRequest) {
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = collectionInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await createCollection(userId, parsed.data), { status: 201 });
  } catch (error) {
    return libraryErrorResponse(error, "Création d'une collection en échec");
  }
}

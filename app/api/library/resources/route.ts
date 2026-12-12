import { NextRequest, NextResponse } from "next/server";

import { getGameBySlugOrId } from "@/lib/db/games";
import { createResource, searchResources } from "@/lib/db/library-resources";
import { invalid, librarySession, libraryErrorResponse, unauthenticated } from "@/lib/api/library";
import { resourceInputSchema, resourceSearchSchema } from "@/lib/schemas/library.schema";

/** La librairie publique, filtrée et paginée. Sans compte, sauf le tri « Mes favoris ». */
export async function GET(request: NextRequest) {
  const parsed = resourceSearchSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return invalid(parsed.error.issues);
  const { userId } = parsed.data.sort === "favorites" ? await librarySession() : { userId: undefined };
  if (parsed.data.sort === "favorites" && !userId) return unauthenticated();
  // La fiche d'un produit ne connaît que le slug de son jeu.
  if (parsed.data.gameId && !/^[0-9a-f]{24}$/i.test(parsed.data.gameId)) {
    const game = await getGameBySlugOrId(parsed.data.gameId);
    if (!game) return NextResponse.json({ resources: [], total: 0, page: 1, totalPages: 0 });
    parsed.data.gameId = game.id;
  }
  try {
    return NextResponse.json(await searchResources(parsed.data, userId));
  } catch (error) {
    return libraryErrorResponse(error, "Recherche dans la librairie en échec");
  }
}

/** Crée une ressource (sans fichier : ils se rattachent ensuite, un par un). */
export async function POST(request: NextRequest) {
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = resourceInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await createResource(userId, parsed.data), { status: 201 });
  } catch (error) {
    return libraryErrorResponse(error, "Création d'une ressource en échec");
  }
}

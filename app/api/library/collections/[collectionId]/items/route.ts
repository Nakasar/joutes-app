import { NextRequest, NextResponse } from "next/server";

import { addCollectionItem, removeCollectionItem } from "@/lib/db/library-collections";
import { invalid, librarySession, libraryErrorResponse, unauthenticated } from "@/lib/api/library";
import { collectionItemSchema } from "@/lib/schemas/library.schema";

type Params = { params: Promise<{ collectionId: string }> };

/** Ajoute une ressource ou un produit en fin de collection (ou change sa note). */
export async function POST(request: NextRequest, { params }: Params) {
  const { collectionId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = collectionItemSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await addCollectionItem(collectionId, userId, parsed.data));
  } catch (error) {
    return libraryErrorResponse(error, "Ajout à une collection en échec");
  }
}

/** Retire une entrée (`?type=resource&id=`, ou `?type=product&id=&gameId=` : un produit se désigne avec son jeu). */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { collectionId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const type = request.nextUrl.searchParams.get("type");
  const id = request.nextUrl.searchParams.get("id");
  const gameId = request.nextUrl.searchParams.get("gameId");
  if ((type !== "resource" && type !== "product") || !id || (type === "product" && !gameId)) {
    return invalid([{ message: "Entrée à retirer non précisée" }]);
  }
  try {
    const item = type === "product" ? { type: "product" as const, id, gameId: gameId! } : { type: "resource" as const, id };
    return NextResponse.json(await removeCollectionItem(collectionId, userId, item));
  } catch (error) {
    return libraryErrorResponse(error, "Retrait d'une collection en échec");
  }
}

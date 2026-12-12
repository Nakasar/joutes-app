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

/** Retire une entrée (`?type=resource|product&id=`). */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { collectionId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const type = request.nextUrl.searchParams.get("type");
  const id = request.nextUrl.searchParams.get("id");
  if ((type !== "resource" && type !== "product") || !id) return invalid([{ message: "Entrée à retirer non précisée" }]);
  try {
    return NextResponse.json(await removeCollectionItem(collectionId, userId, type, id));
  } catch (error) {
    return libraryErrorResponse(error, "Retrait d'une collection en échec");
  }
}

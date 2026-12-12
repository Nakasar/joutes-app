import { NextRequest, NextResponse } from "next/server";

import { fileForDownload, removeFile, updateFile } from "@/lib/db/library-resources";
import { invalid, librarySession, libraryErrorResponse, shareKeyOf, unauthenticated } from "@/lib/api/library";
import { fileUpdateSchema } from "@/lib/schemas/library.schema";

type Params = { params: Promise<{ resourceId: string; fileId: string }> };

/**
 * Télécharge un fichier : l'accès se vérifie ici, puis on redirige vers le
 * stockage. Le compteur de téléchargements avance (sauf pour l'auteur).
 */
export async function GET(request: NextRequest, { params }: Params) {
  const { resourceId, fileId } = await params;
  const { viewer } = await librarySession(shareKeyOf(request));
  const file = await fileForDownload(resourceId, fileId, viewer);
  if (!file) return NextResponse.json({ error: "Fichier introuvable" }, { status: 404 });
  // L'app mobile demande l'adresse avec sa session, puis l'ouvre dans le navigateur du téléphone.
  if (request.nextUrl.searchParams.get("format") === "json") {
    return NextResponse.json({ url: file.url, name: file.name }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const response = NextResponse.redirect(file.url, 302);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { resourceId, fileId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = fileUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await updateFile(resourceId, userId, fileId, parsed.data));
  } catch (error) {
    return libraryErrorResponse(error, "Modification d'un fichier en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { resourceId, fileId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  try {
    return NextResponse.json(await removeFile(resourceId, userId, fileId));
  } catch (error) {
    return libraryErrorResponse(error, "Suppression d'un fichier en échec");
  }
}

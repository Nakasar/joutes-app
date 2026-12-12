import { NextRequest, NextResponse } from "next/server";
import { getCharacterVersionValues, restoreCharacterVersion } from "@/lib/db/characters";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ characterId: string; versionId: string }> };

/** Les valeurs d'une version passée. */
export async function GET(_request: NextRequest, { params }: Context) {
  const { characterId, versionId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    const version = await getCharacterVersionValues(characterId, versionId, userId);
    if (!version) return NextResponse.json({ error: "Version introuvable" }, { status: 404 });
    return NextResponse.json(version);
  } catch (error) {
    return sheetErrorResponse(error, "Lecture de la version en échec");
  }
}

/** Restaure une version passée (l'état actuel est gardé dans l'historique). */
export async function POST(_request: NextRequest, { params }: Context) {
  const { characterId, versionId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await restoreCharacterVersion(characterId, versionId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Restauration en échec");
  }
}

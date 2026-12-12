import { NextRequest, NextResponse } from "next/server";
import { upgradeCharacterTemplate } from "@/lib/db/characters";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Passe la fiche à la dernière version de son modèle ; les valeurs suivent par clé. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ characterId: string }> }) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await upgradeCharacterTemplate(characterId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Mise à jour du modèle en échec");
  }
}

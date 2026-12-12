import { NextRequest, NextResponse } from "next/server";
import { copyCharacter } from "@/lib/db/characters";
import { copyCharacterSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** « Copier dans mes fiches » : une copie indépendante, qui garde son origine. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ characterId: string }> }) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = copyCharacterSchema.safeParse((await request.json().catch(() => null)) ?? {});
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const id = await copyCharacter(characterId, userId, { linkToken: parsed.data.token, campaignId: parsed.data.campaignId });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return sheetErrorResponse(error, "Copie de la fiche en échec");
  }
}

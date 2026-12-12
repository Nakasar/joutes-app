import { NextRequest, NextResponse } from "next/server";
import { listCharacterVersions, markCharacterMilestone } from "@/lib/db/characters";
import { milestoneSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ characterId: string }> };

/** L'historique des versions de la fiche (propriétaire seulement). */
export async function GET(_request: NextRequest, { params }: Context) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    return NextResponse.json({ versions: await listCharacterVersions(characterId, userId) });
  } catch (error) {
    return sheetErrorResponse(error, "Lecture de l'historique en échec");
  }
}

/** Marque l'état actuel comme une étape (« Niveau 5 »). */
export async function POST(request: NextRequest, { params }: Context) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = milestoneSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    await markCharacterMilestone(characterId, userId, parsed.data.label);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    return sheetErrorResponse(error, "Enregistrement de l'étape en échec");
  }
}

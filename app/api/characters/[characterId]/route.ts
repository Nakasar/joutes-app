import { NextRequest, NextResponse } from "next/server";
import { applyCharacterOps, deleteCharacter, getCharacterView, updateCharacterSettings } from "@/lib/db/characters";
import { characterOpsSchema, characterSettingsSchema } from "@/lib/schemas/character.schema";
import { invalid, requestLocale, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ characterId: string }> };

/** Une fiche, telle que le lecteur a le droit de la voir (`?token=` : lien de partage). */
export async function GET(request: NextRequest, { params }: Context) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  try {
    const view = await getCharacterView(characterId, userId, { linkToken: request.nextUrl.searchParams.get("token"), locale: await requestLocale() });
    if (!view) return NextResponse.json({ error: "Fiche introuvable" }, { status: 404 });
    return NextResponse.json(view);
  } catch (error) {
    return sheetErrorResponse(error, "Lecture de la fiche en échec");
  }
}

/** Modifie des valeurs : une liste d'opérations, rejouée sur la dernière révision. */
export async function PATCH(request: NextRequest, { params }: Context) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = characterOpsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await applyCharacterOps(characterId, userId, parsed.data.ops));
  } catch (error) {
    return sheetErrorResponse(error, "Modification de la fiche en échec");
  }
}

/** Réglages : partage, groupe, campagne, pré-tiré, archivage, champs ajoutés. */
export async function PUT(request: NextRequest, { params }: Context) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = characterSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    await updateCharacterSettings(characterId, userId, { ...parsed.data, visibility: parsed.data.visibility as never });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Réglages de la fiche en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { characterId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await deleteCharacter(characterId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Suppression de la fiche en échec");
  }
}

import { NextRequest, NextResponse } from "next/server";
import { createCharacter, listMyCharacters, listPregens } from "@/lib/db/characters";
import { createCharacterSchema } from "@/lib/schemas/character.schema";
import { invalid, requestLocale, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Mes personnages (`?archived=1` : les archivés), ou les pré-tirés (`?pregens=1&gameId=`). */
export async function GET(request: NextRequest) {
  const userId = await sessionUserId();
  const params = request.nextUrl.searchParams;
  const locale = await requestLocale();
  try {
    if (params.get("pregens")) {
      return NextResponse.json({ characters: await listPregens(params.get("gameId") ?? undefined, userId, locale) });
    }
    if (!userId) return unauthorized();
    return NextResponse.json({ characters: await listMyCharacters(userId, { archived: params.get("archived") === "1", locale }) });
  } catch (error) {
    return sheetErrorResponse(error, "Lecture des personnages en échec");
  }
}

/** Crée un personnage à partir d'un modèle. */
export async function POST(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = createCharacterSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const id = await createCharacter(userId, { ...parsed.data, visibility: parsed.data.visibility as never, locale: await requestLocale() });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return sheetErrorResponse(error, "Création du personnage en échec");
  }
}

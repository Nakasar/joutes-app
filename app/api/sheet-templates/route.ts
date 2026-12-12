import { NextRequest, NextResponse } from "next/server";
import { createTemplate, listMyTemplates, listTemplatesForCreation } from "@/lib/db/sheet-templates";
import { createTemplateSchema } from "@/lib/schemas/character.schema";
import { invalid, requestLocale, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Les modèles proposés à la création (`?gameId=`), ou les miens (`?mine=1`). */
export async function GET(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const params = request.nextUrl.searchParams;
  try {
    const templates = params.get("mine")
      ? await listMyTemplates(userId)
      : await listTemplatesForCreation(userId, await requestLocale(), params.get("gameId") ?? undefined);
    return NextResponse.json({ templates });
  } catch (error) {
    return sheetErrorResponse(error, "Lecture des modèles en échec");
  }
}

/** Crée un modèle, vide ou copié d'un autre. */
export async function POST(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = createTemplateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const id = await createTemplate(userId, { ...parsed.data, locale: await requestLocale() });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return sheetErrorResponse(error, "Création du modèle en échec");
  }
}

import { NextRequest, NextResponse } from "next/server";
import {
  deleteTemplate,
  getLatestTemplateVersion,
  getTemplateBody,
  getTemplateDraft,
  getTemplateInfo,
  saveTemplateDraft,
} from "@/lib/db/sheet-templates";
import { officialLocale } from "@/lib/sheets/templates";
import { saveTemplateSchema } from "@/lib/schemas/character.schema";
import { invalid, requestLocale, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ templateId: string }> };

/**
 * Un modèle. Son auteur reçoit le brouillon (`draft`) ; les autres, la
 * dernière version publiée ou celle demandée (`?version=`).
 */
export async function GET(request: NextRequest, { params }: Context) {
  const { templateId } = await params;
  const userId = await sessionUserId();
  const locale = await requestLocale();
  try {
    if (userId && !request.nextUrl.searchParams.get("version")) {
      const draft = await getTemplateDraft(templateId, userId);
      if (draft) return NextResponse.json(draft);
    }
    const info = await getTemplateInfo(templateId, userId, locale);
    if (!info || !info.version) return NextResponse.json({ error: "Modèle introuvable" }, { status: 404 });
    const asked = Number(request.nextUrl.searchParams.get("version"));
    const body = asked
      ? await getTemplateBody({ id: templateId, version: asked, ...(info.official ? { locale: officialLocale(locale) } : {}) })
      : (await getLatestTemplateVersion(templateId, info.official ? officialLocale(locale) : undefined))?.body;
    if (!body) return NextResponse.json({ error: "Version introuvable" }, { status: 404 });
    return NextResponse.json({ ...info, body });
  } catch (error) {
    return sheetErrorResponse(error, "Lecture du modèle en échec");
  }
}

/** Enregistre le brouillon (et le nom, la description, le jeu, la visibilité). */
export async function PUT(request: NextRequest, { params }: Context) {
  const { templateId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = saveTemplateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await saveTemplateDraft(templateId, userId, parsed.data));
  } catch (error) {
    return sheetErrorResponse(error, "Enregistrement du modèle en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { templateId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await deleteTemplate(templateId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Suppression du modèle en échec");
  }
}

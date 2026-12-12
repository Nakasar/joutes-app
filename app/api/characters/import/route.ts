import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { cleanValues } from "@/lib/db/characters";
import { getLatestTemplateVersion, getTemplateInfo } from "@/lib/db/sheet-templates";
import { officialLocale } from "@/lib/sheets/templates";
import { readSheetValues, SheetImportError } from "@/lib/sheets/ai-import";
import { deleteImportFiles, importFilesSchema, importGate, loadImportFiles } from "@/lib/api/sheet-import";
import { invalid, requestLocale, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

export const maxDuration = 120;

const schema = z.object({ templateId: z.string().min(1).max(80), files: importFilesSchema });

/**
 * Lit une fiche remplie (photo ou PDF) dans un modèle et rend les valeurs
 * trouvées, sans rien enregistrer : la création se fait ensuite, après relecture.
 */
export async function POST(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  const urls = parsed.data.files.map((file) => file.url);
  const gate = await importGate(request, userId);
  if (gate) {
    await deleteImportFiles(urls, userId);
    return gate;
  }

  try {
    const locale = await requestLocale();
    const info = await getTemplateInfo(parsed.data.templateId, userId, locale);
    const latest = info ? await getLatestTemplateVersion(info.id, info.official ? officialLocale(locale) : undefined) : null;
    if (!latest) return NextResponse.json({ error: "Modèle introuvable" }, { status: 404 });
    const read = await readSheetValues(latest.body, await loadImportFiles(urls, userId));
    const values = cleanValues(latest.body, read.values);
    return NextResponse.json({ values, found: Object.keys(values).length, unplaced: read.unplaced });
  } catch (error) {
    if (error instanceof SheetImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    return sheetErrorResponse(error, "Import de fiche par IA en échec");
  } finally {
    await deleteImportFiles(urls, userId);
  }
}

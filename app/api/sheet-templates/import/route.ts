import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createTemplate, saveTemplateDraft } from "@/lib/db/sheet-templates";
import { readSheetTemplate, SheetImportError } from "@/lib/sheets/ai-import";
import { deleteImportFiles, importFilesSchema, importGate, loadImportFiles } from "@/lib/api/sheet-import";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

export const maxDuration = 180;

const schema = z.object({ files: importFilesSchema, gameId: z.string().regex(/^[a-f\d]{24}$/i).optional() });

/** Crée un modèle (brouillon) depuis une fiche vierge lue par l'IA ; l'éditeur l'ouvre ensuite. */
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
    const read = await readSheetTemplate(await loadImportFiles(urls, userId));
    const id = await createTemplate(userId, { name: read.name, gameId: parsed.data.gameId });
    const { issues } = await saveTemplateDraft(id, userId, { draft: read.body });
    return NextResponse.json({ id, issues }, { status: 201 });
  } catch (error) {
    if (error instanceof SheetImportError) return NextResponse.json({ error: error.message }, { status: error.status });
    return sheetErrorResponse(error, "Import de modèle par IA en échec");
  } finally {
    await deleteImportFiles(urls, userId);
  }
}

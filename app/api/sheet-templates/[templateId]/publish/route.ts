import { NextRequest, NextResponse } from "next/server";
import { publishTemplate } from "@/lib/db/sheet-templates";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Publie le brouillon : une nouvelle version figée, proposée aux fiches qui suivent ce modèle. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  const { templateId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    return NextResponse.json(await publishTemplate(templateId, userId));
  } catch (error) {
    return sheetErrorResponse(error, "Publication du modèle en échec");
  }
}

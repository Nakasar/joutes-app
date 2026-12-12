import { NextRequest, NextResponse } from "next/server";
import { closeCampaignSession } from "@/lib/db/characters";
import { closeSessionSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Fin de séance (MJ) : distribue l'expérience et garde une version « Séance N » de chaque fiche. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ playGroupId: string; campaignId: string }> }) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = closeSessionSchema.safeParse((await request.json().catch(() => null)) ?? {});
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await closeCampaignSession(campaignId, userId, parsed.data));
  } catch (error) {
    return sheetErrorResponse(error, "Fin de séance en échec");
  }
}

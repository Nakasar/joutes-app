import { NextRequest, NextResponse } from "next/server";
import { clearCampaignNextSession, setCampaignNextSession } from "@/lib/db/campaigns";
import { nextSessionSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ campaignId: string }> };

/**
 * Fixe ou déplace la prochaine séance : le MJ, ou un administrateur du groupe
 * pour une campagne de groupe. Les joueurs sont prévenus, sauf `notify: false`.
 */
export async function PUT(request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = nextSessionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await setCampaignNextSession(campaignId, userId, parsed.data));
  } catch (error) {
    return sheetErrorResponse(error, "Prochaine séance en échec");
  }
}

/** Efface la date de la prochaine séance. */
export async function DELETE(_request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    return NextResponse.json(await clearCampaignNextSession(campaignId, userId));
  } catch (error) {
    return sheetErrorResponse(error, "Prochaine séance en échec");
  }
}

import { NextRequest, NextResponse } from "next/server";
import { remindCampaignInvitation } from "@/lib/db/campaigns";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Relance un invité (une fois par jour au plus). */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ campaignId: string; invitationId: string }> }) {
  const { campaignId, invitationId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await remindCampaignInvitation(campaignId, invitationId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Relance en échec");
  }
}

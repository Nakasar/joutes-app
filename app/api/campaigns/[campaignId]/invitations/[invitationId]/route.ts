import { NextRequest, NextResponse } from "next/server";
import { cancelCampaignInvitation } from "@/lib/db/campaigns";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Annule une invitation en attente (le MJ, ou qui l'a envoyée). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ campaignId: string; invitationId: string }> }) {
  const { campaignId, invitationId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await cancelCampaignInvitation(campaignId, invitationId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Annulation de l'invitation en échec");
  }
}

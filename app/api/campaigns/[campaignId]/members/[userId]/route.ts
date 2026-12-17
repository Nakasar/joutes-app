import { NextRequest, NextResponse } from "next/server";
import { removeCampaignMember } from "@/lib/db/campaigns";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Quitter la campagne (soi-même), ou en retirer un joueur (le MJ). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ campaignId: string; userId: string }> }) {
  const { campaignId, userId: memberId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await removeCampaignMember(campaignId, userId, memberId === "me" ? userId : memberId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Départ de la campagne en échec");
  }
}

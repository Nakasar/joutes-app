import { NextRequest, NextResponse } from "next/server";
import { inviteToCampaign } from "@/lib/db/campaigns";
import { campaignInviteSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Invite des joueurs (identifiant ou pseudo#1234) ; rend ceux invités et ceux refusés, avec la raison. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = campaignInviteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await inviteToCampaign(campaignId, userId, parsed.data.invitees, parsed.data.message));
  } catch (error) {
    return sheetErrorResponse(error, "Invitation en échec");
  }
}

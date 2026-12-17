import { NextRequest, NextResponse } from "next/server";
import { disableCampaignInviteLink, renewCampaignInviteLink } from "@/lib/db/campaigns";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ campaignId: string }> };

/** Crée un nouveau lien d'invitation (sept jours) ; l'ancien cesse de marcher. */
export async function POST(_request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    return NextResponse.json(await renewCampaignInviteLink(campaignId, userId));
  } catch (error) {
    return sheetErrorResponse(error, "Création du lien en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await disableCampaignInviteLink(campaignId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Désactivation du lien en échec");
  }
}

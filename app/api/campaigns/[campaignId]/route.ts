import { NextRequest, NextResponse } from "next/server";
import { deleteCampaign, updateCampaign } from "@/lib/db/campaigns";
import { loadCampaignPage } from "@/lib/campaigns/page-data";
import { friendsCampaignUpdateSchema } from "@/lib/schemas/character.schema";
import { invalid, requestLocale, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ campaignId: string }> };

/** Une campagne telle que je la vois : sa tablée, ses invitations, son lien ; ou mon invitation si je n'en suis pas encore. */
export async function GET(_request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    const data = await loadCampaignPage(campaignId, userId, await requestLocale());
    if (!data) return NextResponse.json({ error: "Campagne introuvable" }, { status: 404 });
    return NextResponse.json(data);
  } catch (error) {
    return sheetErrorResponse(error, "Lecture de la campagne en échec");
  }
}

/** Le MJ modifie la campagne, la termine ou la rouvre, ou passe son rôle à un joueur. */
export async function PUT(request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = friendsCampaignUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await updateCampaign(campaignId, userId, parsed.data));
  } catch (error) {
    return sheetErrorResponse(error, "Modification de la campagne en échec");
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    await deleteCampaign(campaignId, userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return sheetErrorResponse(error, "Suppression de la campagne en échec");
  }
}

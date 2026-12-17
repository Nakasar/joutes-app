import { NextRequest, NextResponse } from "next/server";
import { deleteCampaign, getCampaign, isCampaignMember, updateCampaign, withSessionFor } from "@/lib/db/campaigns";
import { listCampaignCharacters } from "@/lib/db/characters";
import { campaignSchema } from "@/lib/schemas/character.schema";
import { invalid, requestLocale, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ playGroupId: string; campaignId: string }> };

/** Une campagne et la tablée de ses personnages. */
export async function GET(_request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    const campaign = await getCampaign(campaignId);
    if (!campaign || !(await isCampaignMember(campaign, userId))) {
      return NextResponse.json({ error: "Campagne introuvable" }, { status: 404 });
    }
    const characters = await listCampaignCharacters(campaignId, userId, await requestLocale());
    const [visible] = await withSessionFor([campaign], userId);
    return NextResponse.json({ campaign: visible, characters: characters.map(({ character: _character, body: _body, ...summary }) => summary) });
  } catch (error) {
    return sheetErrorResponse(error, "Lecture de la campagne en échec");
  }
}

export async function PUT(request: NextRequest, { params }: Context) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = campaignSchema.partial().safeParse(await request.json().catch(() => null));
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

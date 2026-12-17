import { NextRequest, NextResponse } from "next/server";
import { findCampaignByInviteToken, joinCampaignByLink } from "@/lib/db/campaigns";
import { updateCharacterSettings } from "@/lib/db/characters";
import { previewOf } from "@/lib/campaigns/page-data";
import { campaignJoinSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ token: string }> };

/** Ce que montre un lien d'invitation avant d'entrer ; `member` si j'en suis déjà. */
export async function GET(_request: NextRequest, { params }: Context) {
  const { token } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const campaign = await findCampaignByInviteToken(token);
  if (!campaign || campaign.status !== "active") return NextResponse.json({ error: "Ce lien d'invitation n'est plus valable." }, { status: 404 });
  return NextResponse.json({ campaign: previewOf(campaign), member: Boolean(campaign.members?.some((member) => member.userId === userId)) });
}

/** Rejoint la campagne par son lien, et y pose une fiche au besoin. */
export async function POST(request: NextRequest, { params }: Context) {
  const { token } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = campaignJoinSchema.safeParse((await request.json().catch(() => null)) ?? {});
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const campaign = await joinCampaignByLink(token, userId);
    const attached = parsed.data.characterId
      ? await updateCharacterSettings(parsed.data.characterId, userId, { campaignId: campaign.id }).then(() => true, () => false)
      : false;
    return NextResponse.json({ campaign: { id: campaign.id }, attached });
  } catch (error) {
    return sheetErrorResponse(error, "Entrée dans la campagne en échec");
  }
}

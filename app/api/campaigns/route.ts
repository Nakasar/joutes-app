import { NextRequest, NextResponse } from "next/server";
import { createFriendsCampaign, inviteToCampaign, listCampaignsForUser, listMyCampaignInvitations, renewCampaignInviteLink } from "@/lib/db/campaigns";
import { friendsCampaignSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Mes campagnes (entre amis et dans mes groupes, terminées comprises) et mes invitations en attente. */
export async function GET() {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    const [campaigns, invitations] = await Promise.all([listCampaignsForUser(userId, { includeEnded: true }), listMyCampaignInvitations(userId)]);
    return NextResponse.json({ campaigns, invitations });
  } catch (error) {
    return sheetErrorResponse(error, "Lecture des campagnes en échec");
  }
}

/** Crée une campagne entre amis (sans groupe), invite ses joueurs et, si demandé, ouvre un lien d'invitation. */
export async function POST(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = friendsCampaignSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const { invitees, message, link, ...input } = parsed.data;
    const campaign = await createFriendsCampaign(userId, input);
    const outcome = invitees?.length ? await inviteToCampaign(campaign.id, userId, invitees, message) : { invited: [], refused: [] };
    const created = link ? await renewCampaignInviteLink(campaign.id, userId) : null;
    return NextResponse.json({ campaign, ...outcome, link: created }, { status: 201 });
  } catch (error) {
    return sheetErrorResponse(error, "Création de la campagne en échec");
  }
}

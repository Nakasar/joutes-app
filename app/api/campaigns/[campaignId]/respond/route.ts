import { NextRequest, NextResponse } from "next/server";
import { respondToCampaignInvitation } from "@/lib/db/campaigns";
import { updateCharacterSettings } from "@/lib/db/characters";
import { campaignRespondSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Accepte (`accept: true`, avec une fiche à poser au besoin) ou refuse mon invitation. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = campaignRespondSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const accept = parsed.data.accept === true;
    const campaign = await respondToCampaignInvitation(campaignId, userId, accept);
    // La fiche se pose une fois entré : la campagne vérifie alors que j'en suis.
    // Une fiche refusée n'annule pas l'entrée : on le dit, et le joueur la posera plus tard.
    let attached = false;
    if (accept && parsed.data.characterId) {
      attached = await updateCharacterSettings(parsed.data.characterId, userId, { campaignId: campaign.id }).then(() => true, () => false);
    }
    // Un refus ne dit rien de plus de la campagne à qui n'y entre pas.
    if (!accept) return NextResponse.json({ joined: false });
    return NextResponse.json({ campaign: { id: campaign.id }, joined: true, attached });
  } catch (error) {
    return sheetErrorResponse(error, "Réponse à l'invitation en échec");
  }
}

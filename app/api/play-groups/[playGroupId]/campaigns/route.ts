import { NextRequest, NextResponse } from "next/server";
import { createCampaign, listCampaigns, withSessionFor } from "@/lib/db/campaigns";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";
import { campaignSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

type Context = { params: Promise<{ playGroupId: string }> };

/** Les campagnes du groupe (membres seulement). */
export async function GET(_request: NextRequest, { params }: Context) {
  const { playGroupId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const group = await getPlayGroupByIdAndUser(playGroupId, userId);
  if (!group) return NextResponse.json({ error: "Groupe introuvable" }, { status: 404 });
  try {
    return NextResponse.json({ campaigns: await withSessionFor(await listCampaigns(group.id), userId) });
  } catch (error) {
    return sheetErrorResponse(error, "Lecture des campagnes en échec");
  }
}

/** Crée une campagne ; son créateur en est le MJ. */
export async function POST(request: NextRequest, { params }: Context) {
  const { playGroupId } = await params;
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = campaignSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await createCampaign(playGroupId, userId, parsed.data), { status: 201 });
  } catch (error) {
    return sheetErrorResponse(error, "Création de la campagne en échec");
  }
}

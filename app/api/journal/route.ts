import { NextRequest, NextResponse } from "next/server";
import { addJournalNote, getCampaignJournal, getCharacterNotebook } from "@/lib/db/journal";
import { journalNoteSchema } from "@/lib/schemas/character.schema";
import { invalid, sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Le carnet d'un personnage (`?characterId=`) ou le journal d'une campagne (`?campaignId=`). */
export async function GET(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const params = request.nextUrl.searchParams;
  try {
    const campaignId = params.get("campaignId");
    if (campaignId) return NextResponse.json(await getCampaignJournal(campaignId, userId));
    const characterId = params.get("characterId");
    if (characterId) return NextResponse.json(await getCharacterNotebook(characterId, userId));
    return invalid([{ message: "Indiquez un personnage ou une campagne." }]);
  } catch (error) {
    return sheetErrorResponse(error, "Lecture du journal en échec");
  }
}

/** Écrit une note dans un carnet ou dans le journal d'une campagne. */
export async function POST(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  const parsed = journalNoteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json({ note: await addJournalNote(userId, parsed.data) }, { status: 201 });
  } catch (error) {
    return sheetErrorResponse(error, "Écriture de la note en échec");
  }
}

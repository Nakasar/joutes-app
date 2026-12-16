import { NextRequest, NextResponse } from "next/server";
import { listJournalChoices } from "@/lib/db/journal";
import { sessionUserId, sheetErrorResponse, unauthorized } from "@/lib/api/sheet-errors";

/** Ce qu'on peut ouvrir à côté d'une fiche (`?characterId=`) : son carnet et les journaux des campagnes de mes groupes. */
export async function GET(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();
  try {
    return NextResponse.json(await listJournalChoices(userId, request.nextUrl.searchParams.get("characterId") ?? undefined));
  } catch (error) {
    return sheetErrorResponse(error, "Lecture des journaux en échec");
  }
}

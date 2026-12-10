import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { returnEntry, type LoanOwner } from "@/lib/db/loans";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";
import { returnEntrySchema } from "@/lib/schemas/loan.schema";
import { loanErrorResponse } from "@/lib/api/loan-errors";

/** Rend un exemplaire désigné par lui-même : le bouton « Rendu » des fiches carte et produit. */
export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const parsed = returnEntrySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Données invalides" }, { status: 400 });

  let owner: LoanOwner = { type: "user", id: session.user.id };
  if (parsed.data.playGroupId) {
    const group = await getPlayGroupByIdAndUser(parsed.data.playGroupId, session.user.id);
    if (!group) return NextResponse.json({ error: "Groupe introuvable" }, { status: 404 });
    owner = { type: "playGroup", id: group.id };
  }

  try {
    const done = await returnEntry(owner, parsed.data.itemType, parsed.data.entryId);
    if (!done) return NextResponse.json({ error: "Exemplaire introuvable" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return loanErrorResponse(error, "Retour en échec");
  }
}

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { resolveLoanForUser, returnEntry } from "@/lib/db/loans";
import { loanErrorResponse } from "@/lib/api/loan-errors";

/** L'exemplaire est revenu : le prêt passe à l'historique. */
export async function POST(_request: Request, { params }: { params: Promise<{ loanId: string }> }) {
  const { loanId } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const resolved = await resolveLoanForUser(session.user.id, decodeURIComponent(loanId));
  if (!resolved) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 });

  try {
    const done = await returnEntry(resolved.owner, resolved.itemType, resolved.entryId);
    if (!done) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return loanErrorResponse(error, "Retour du prêt en échec");
  }
}

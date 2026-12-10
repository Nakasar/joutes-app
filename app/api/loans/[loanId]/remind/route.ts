import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { remindBorrower, resolveLoanForUser } from "@/lib/db/loans";
import { loanErrorResponse } from "@/lib/api/loan-errors";

/** Relance l'emprunteur par une notification (une fois par jour au plus). */
export async function POST(_request: Request, { params }: { params: Promise<{ loanId: string }> }) {
  const { loanId } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const resolved = await resolveLoanForUser(session.user.id, loanId);
  if (!resolved?.loanId) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 });

  try {
    await remindBorrower(resolved.owner, resolved.loanId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return loanErrorResponse(error, "Relance en échec");
  }
}

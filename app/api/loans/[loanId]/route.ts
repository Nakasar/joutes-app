import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { resolveLoanForUser, updateLoan } from "@/lib/db/loans";
import { loanPatchSchema } from "@/lib/schemas/loan.schema";
import { loanErrorResponse } from "@/lib/api/loan-errors";

/** Retour prévu, note, rappel d'un prêt en cours. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ loanId: string }> }) {
  const { loanId } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const parsed = loanPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  }

  const resolved = await resolveLoanForUser(session.user.id, loanId);
  if (!resolved?.loanId) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 });

  try {
    const loan = await updateLoan(resolved.owner, resolved.loanId, parsed.data);
    if (!loan) return NextResponse.json({ error: "Prêt introuvable" }, { status: 404 });
    return NextResponse.json(loan);
  } catch (error) {
    return loanErrorResponse(error, "Modification du prêt en échec");
  }
}

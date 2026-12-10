import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { acceptLoanRequest, cancelLoanRequest, declineLoanRequest } from "@/lib/db/loans";
import { loanRequestActionSchema } from "@/lib/schemas/loan.schema";
import { loanErrorResponse } from "@/lib/api/loan-errors";

/**
 * Répondre à une demande : le propriétaire accepte (le prêt est créé) ou
 * refuse ; le demandeur peut l'annuler.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const parsed = loanRequestActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Données invalides" }, { status: 400 });

  try {
    const body = parsed.data;
    if (body.action === "accept") {
      const { action: _action, ...options } = body;
      void _action;
      return NextResponse.json(await acceptLoanRequest(session.user.id, requestId, options));
    }
    if (body.action === "decline") {
      await declineLoanRequest(session.user.id, requestId);
      return NextResponse.json({ success: true });
    }
    const cancelled = await cancelLoanRequest(session.user.id, requestId);
    if (!cancelled) return NextResponse.json({ error: "Demande introuvable" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    return loanErrorResponse(error, "Réponse à la demande d'emprunt en échec");
  }
}

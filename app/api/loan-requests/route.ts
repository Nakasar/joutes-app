import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { createLoanRequest } from "@/lib/db/loans";
import { getGameBySlugOrId } from "@/lib/db/games";
import { loanRequestSchema } from "@/lib/schemas/loan.schema";
import { loanErrorResponse } from "@/lib/api/loan-errors";

/** Demande à un ami (ou un membre d'un groupe commun) de prêter une carte ou un produit. */
export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const parsed = loanRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  }
  const { gameSlug, ...input } = parsed.data;
  const game = gameSlug ? await getGameBySlugOrId(gameSlug) : null;

  try {
    const created = await createLoanRequest({ ...input, gameId: game?.id, requesterId: session.user.id });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return loanErrorResponse(error, "Demande d'emprunt en échec");
  }
}

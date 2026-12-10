import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getLoansOverview, lendEntry, type LoanOwner } from "@/lib/db/loans";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";
import { getGameBySlugOrId } from "@/lib/db/games";
import { lendSchema } from "@/lib/schemas/loan.schema";
import { loanErrorResponse } from "@/lib/api/loan-errors";

/** Mes prêts, mes emprunts, les demandes en attente et l'historique. */
export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  try {
    return NextResponse.json(await getLoansOverview(session.user.id));
  } catch (error) {
    return loanErrorResponse(error, "Lecture des prêts en échec");
  }
}

/** Prête un exemplaire de ma collection, ou de celle d'un de mes groupes. */
export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const parsed = lendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  }
  const { playGroupId, gameSlug, ...input } = parsed.data;

  let owner: LoanOwner = { type: "user", id: session.user.id };
  if (playGroupId) {
    const group = await getPlayGroupByIdAndUser(playGroupId, session.user.id);
    if (!group) return NextResponse.json({ error: "Groupe introuvable" }, { status: 404 });
    owner = { type: "playGroup", id: group.id };
  }
  const game = gameSlug ? await getGameBySlugOrId(gameSlug) : null;

  try {
    const loan = await lendEntry({ ...input, owner, lentByUserId: session.user.id, gameId: game?.id });
    return NextResponse.json(loan, { status: 201 });
  } catch (error) {
    return loanErrorResponse(error, "Prêt en échec");
  }
}

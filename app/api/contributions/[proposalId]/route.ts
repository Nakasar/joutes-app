import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { withdrawProposal } from "@/lib/contributions/service";

/** Retirer une de ses propositions encore en attente (app mobile). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ proposalId: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const { proposalId } = await params;
  const result = await withdrawProposal(session.user.id, proposalId);
  return result.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: result.error }, { status: 400 });
}

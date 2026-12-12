import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { reviewPendingResource } from "@/lib/db/library-resources";
import { invalid, librarySession, libraryErrorResponse } from "@/lib/api/library";

const decisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reason: z.string().trim().max(500).optional(),
});

/** Le verdict d'un modérateur sur une ressource en relecture. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = await params;
  const { moderator } = await librarySession();
  if (!moderator) return NextResponse.json({ error: "Réservé aux modérateurs" }, { status: 403 });
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await reviewPendingResource(resourceId, parsed.data.decision, parsed.data.reason));
  } catch (error) {
    return libraryErrorResponse(error, "Relecture d'une ressource en échec");
  }
}

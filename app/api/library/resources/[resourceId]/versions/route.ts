import { NextRequest, NextResponse } from "next/server";

import { publishVersion } from "@/lib/db/library-resources";
import { invalid, librarySession, libraryErrorResponse, unauthenticated } from "@/lib/api/library";
import { newVersionSchema } from "@/lib/schemas/library.schema";

/** Publie une nouvelle version ; ceux qui ont la ressource en favori sont prévenus. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = newVersionSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    return NextResponse.json(await publishVersion(resourceId, userId, parsed.data), { status: 201 });
  } catch (error) {
    return libraryErrorResponse(error, "Nouvelle version en échec");
  }
}

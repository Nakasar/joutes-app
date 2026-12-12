import { NextRequest, NextResponse } from "next/server";

import { attachFile } from "@/lib/db/library-resources";
import { invalid, librarySession, libraryErrorResponse, unauthenticated } from "@/lib/api/library";
import { quotaFor } from "@/lib/library/model";
import { attachFileSchema } from "@/lib/schemas/library.schema";
import { plansForUserId } from "@/lib/subscriptions/access";

/** Rattache un fichier que le navigateur vient de déposer avec le jeton de `/api/library/upload`. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = await params;
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  const parsed = attachFileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  try {
    const quota = quotaFor(await plansForUserId(userId));
    return NextResponse.json(await attachFile(resourceId, userId, parsed.data, quota), { status: 201 });
  } catch (error) {
    return libraryErrorResponse(error, "Rattachement d'un fichier en échec");
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { RATE_LIMITS, rateLimitResponse } from "@/lib/net/rate-limit";
import { MAX_IMPORT_FILES } from "@/lib/sheets/ai-import";

export const importFilesSchema = z.array(z.object({ dataUrl: z.string().startsWith("data:") })).min(1).max(MAX_IMPORT_FILES);

/** L'import par IA est réservé à Joutes Expert, et plafonné par jour. Rend la réponse de refus, ou rien. */
export async function importGate(request: Request, userId: string): Promise<NextResponse | null> {
  if (!(await userHasEntitlement(userId, "sub:sheet-import"))) {
    return NextResponse.json({ error: "L'import par IA est réservé à Joutes Expert.", code: "expert" }, { status: 403 });
  }
  return (await rateLimitResponse(request, RATE_LIMITS.sheetImportDaily, `user:${userId}`)) ?? null;
}

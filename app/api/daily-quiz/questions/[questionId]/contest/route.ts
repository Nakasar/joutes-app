import { NextResponse } from "next/server";
import { errorResponse, sessionUserId, unauthorized } from "@/lib/daily-quiz/http";
import { dailyContestSchema } from "@/lib/daily-quiz/schema";
import { contest } from "@/lib/daily-quiz/service";

type Params = { params: Promise<{ questionId: string }> };

/**
 * Conteste la réponse : `{ reason, proposed? }`. Ouvert à tous ceux qui ont
 * répondu, une fois par question. L'équipe tranche dans l'admin.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const parsed = dailyContestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Données invalides", details: parsed.error.flatten() }, { status: 400 });
    const { questionId } = await params;
    return NextResponse.json(await contest(questionId, userId, parsed.data));
  } catch (error) {
    return errorResponse(error, "contestation");
  }
}

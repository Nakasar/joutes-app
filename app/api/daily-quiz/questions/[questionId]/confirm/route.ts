import { NextResponse } from "next/server";
import { errorResponse, sessionUserId, unauthorized } from "@/lib/daily-quiz/http";
import { confirm } from "@/lib/daily-quiz/service";

type Params = { params: Promise<{ questionId: string }> };

/** « Je confirme ce ruling », après avoir répondu. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const { questionId } = await params;
    return NextResponse.json(await confirm(questionId, userId));
  } catch (error) {
    return errorResponse(error, "confirmation");
  }
}

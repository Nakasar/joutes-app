import { NextResponse } from "next/server";
import { errorResponse, readLang, sessionUserId, unauthorized } from "@/lib/daily-quiz/http";
import { dailyAnswerSchema } from "@/lib/daily-quiz/schema";
import { answerQuestion } from "@/lib/daily-quiz/service";
import { questionMentions } from "@/lib/daily-quiz/mentions";

type Params = { params: Promise<{ questionId: string }> };

/**
 * Répond à une question : `{ answers: { [sousQuestion]: valeur } }`. Une seule
 * réponse par question ; la corrige, rend l'explication, la série à jour et
 * les cartes à montrer. Rejouer une question passée ne compte pas pour la série.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const parsed = dailyAnswerSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Données invalides", details: parsed.error.flatten() }, { status: 400 });
    const { questionId } = await params;
    const result = await answerQuestion(questionId, userId, parsed.data.answers, readLang(request));
    // L'explication n'apparaît qu'après la réponse : ses cartes citées aussi.
    const { cardIdByName } = await questionMentions(result.question.gameId, [result.question]);
    return NextResponse.json({ ...result, cardIdByName });
  } catch (error) {
    return errorResponse(error, "réponse");
  }
}

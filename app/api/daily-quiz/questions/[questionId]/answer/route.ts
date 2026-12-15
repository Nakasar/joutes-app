import { NextResponse } from "next/server";
import { errorResponse, readLang, sessionUserId, unauthorized } from "@/lib/daily-quiz/http";
import { dailyAnswerSchema } from "@/lib/daily-quiz/schema";
import { answerQuestion } from "@/lib/daily-quiz/service";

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
    return NextResponse.json(await answerQuestion(questionId, userId, parsed.data.answers, readLang(request)));
  } catch (error) {
    return errorResponse(error, "réponse");
  }
}

import { NextResponse } from "next/server";
import { errorResponse, readLang, sessionUserId } from "@/lib/daily-quiz/http";
import { getQuestionView } from "@/lib/daily-quiz/service";
import { questionMentions } from "@/lib/daily-quiz/mentions";

type Params = { params: Promise<{ questionId: string }> };

/** Une question déjà posée (archives), avec la réponse du joueur s'il en a donné une. */
export async function GET(request: Request, { params }: Params) {
  try {
    const { questionId } = await params;
    const data = await getQuestionView(questionId, await sessionUserId(), readLang(request));
    const { cardIdByName } = await questionMentions(data.question.gameId, [data.question]);
    return NextResponse.json({ ...data, cardIdByName });
  } catch (error) {
    return errorResponse(error, "lecture d'une question");
  }
}

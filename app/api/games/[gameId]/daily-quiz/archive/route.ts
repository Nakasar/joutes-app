import { NextResponse } from "next/server";
import { errorResponse, quizGame, readLang, sessionUserId } from "@/lib/daily-quiz/http";
import { decodeCursor } from "@/lib/daily-quiz/cursor";
import { dayOf } from "@/lib/daily-quiz/days";
import { listArchive } from "@/lib/db/daily-quiz";
import { getAnswersFor, isExpert } from "@/lib/daily-quiz/service";
import { localizeQuestion, successRate } from "@/lib/daily-quiz/view";

type Params = { params: Promise<{ gameId: string }> };

/**
 * Les questions déjà posées d'un jeu, plus récentes d'abord, par curseur :
 * `?after=` (page suivante) ou `?before=` (page précédente), `limit` jusqu'à 50.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    const { gameId } = await params;
    const game = await quizGame(gameId);
    const userId = await sessionUserId();
    const lang = readLang(request);
    const search = new URL(request.url).searchParams;
    const limit = Math.min(50, Math.max(1, Number(search.get("limit")) || 20));
    const page = await listArchive(
      game.id,
      { today: dayOf(), includeExpert: await isExpert(userId) },
      { limit, after: decodeCursor(search.get("after")), before: decodeCursor(search.get("before")) }
    );
    const mine = userId ? await getAnswersFor(userId, page.items.map((question) => question.id)) : new Map();
    return NextResponse.json({
      items: page.items.map((question) => {
        const localized = localizeQuestion(question, lang);
        const answer = mine.get(question.id);
        return {
          id: question.id,
          title: localized.title,
          day: question.usedOn,
          difficulty: question.difficulty,
          expertOnly: question.expertOnly,
          successRate: successRate(question.stats),
          answered: question.stats.answered,
          mine: answer ? { found: answer.found } : null,
        };
      }),
      next: page.next,
      prev: page.prev,
      total: page.total,
    });
  } catch (error) {
    return errorResponse(error, "archives");
  }
}

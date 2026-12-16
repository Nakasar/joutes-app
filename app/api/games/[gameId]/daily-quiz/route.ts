import { NextResponse } from "next/server";
import { errorResponse, quizGame, readLang, sessionUserId } from "@/lib/daily-quiz/http";
import { getToday } from "@/lib/daily-quiz/service";
import { questionMentions } from "@/lib/daily-quiz/mentions";

type Params = { params: Promise<{ gameId: string }> };

/**
 * Le quiz du jour d'un jeu : la question du jour (sans la réponse tant que le
 * joueur n'a pas répondu), la question bonus Joutes Expert, la série du
 * joueur et son abonnement. Ouvert aux visiteurs, qui voient la question.
 * `cardIdByName` relie les cartes citées entre crochets à leur fiche (app mobile).
 */
export async function GET(request: Request, { params }: Params) {
  try {
    const { gameId } = await params;
    const game = await quizGame(gameId);
    const userId = await sessionUserId();
    const today = await getToday(game.id, userId, readLang(request));
    const bonus = today.expert && !today.expert.locked ? today.expert.question : null;
    const views = [today.question, bonus].filter((view) => !!view);
    const { cardIdByName } = await questionMentions(game.id, views);
    return NextResponse.json({ game: { id: game.id, slug: game.slug, name: game.name, icon: game.icon }, ...today, cardIdByName });
  } catch (error) {
    return errorResponse(error, "lecture du jour");
  }
}

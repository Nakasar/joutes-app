import { NextResponse } from "next/server";
import { errorResponse, readLang, sessionUserId, unauthorized } from "@/lib/daily-quiz/http";
import { getPendingToday } from "@/lib/daily-quiz/service";

/**
 * Les quiz du jour que le joueur n'a pas encore faits, pour ses abonnements :
 * un élément par jeu, avec la question du jour et, pour un abonné Expert, la
 * question bonus. L'accueil (site et application) les met en avant.
 */
export async function GET(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    return NextResponse.json(await getPendingToday(userId, readLang(request)));
  } catch (error) {
    return errorResponse(error, "quiz à faire");
  }
}

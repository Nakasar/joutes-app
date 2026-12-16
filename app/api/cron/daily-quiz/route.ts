import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/api/cron";
import { deliverDailyQuiz } from "@/lib/daily-quiz/delivery";

/**
 * Chaque heure : la question du jour aux abonnés dont l'heure d'envoi est
 * venue (notification de l'application et message privé Discord).
 */
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json(await deliverDailyQuiz());
  } catch (error) {
    console.error("Cron du quiz du jour en échec", error);
    return NextResponse.json({ error: "Erreur lors de l'envoi du quiz du jour" }, { status: 500 });
  }
}

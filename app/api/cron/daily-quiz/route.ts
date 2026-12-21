import { NextResponse } from "next/server";
import { cronRoute } from "@/lib/api/cron-route";
import { deliverDailyQuiz } from "@/lib/daily-quiz/delivery";

/**
 * Chaque heure : la question du jour aux abonnés dont l'heure d'envoi est
 * venue (notification de l'application et message privé Discord).
 */
export const GET = cronRoute("daily-quiz", async () => {
  try {
    return NextResponse.json(await deliverDailyQuiz());
  } catch (error) {
    console.error("Cron du quiz du jour en échec", error);
    return NextResponse.json({ error: "Erreur lors de l'envoi du quiz du jour" }, { status: 500 });
  }
});

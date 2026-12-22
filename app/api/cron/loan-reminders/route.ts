import { NextResponse } from "next/server";
import { cronRoute } from "@/lib/api/cron-route";
import { sendLoanReminders } from "@/lib/db/loans";

/** Rappel la veille du retour prévu d'un prêt, au prêteur et à l'emprunteur. */
export const GET = cronRoute("loan-reminders", async () => {
  try {
    return NextResponse.json({ reminded: await sendLoanReminders() });
  } catch (error) {
    console.error("Cron des rappels de prêt en échec", error);
    return NextResponse.json({ error: "Erreur lors des rappels de prêt" }, { status: 500 });
  }
});

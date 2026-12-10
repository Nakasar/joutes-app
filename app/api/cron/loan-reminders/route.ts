import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/api/cron";
import { sendLoanReminders } from "@/lib/db/loans";

/** Rappel la veille du retour prévu d'un prêt, au prêteur et à l'emprunteur. */
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json({ reminded: await sendLoanReminders() });
  } catch (error) {
    console.error("Cron des rappels de prêt en échec", error);
    return NextResponse.json({ error: "Erreur lors des rappels de prêt" }, { status: 500 });
  }
}

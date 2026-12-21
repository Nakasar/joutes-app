import { batchOk } from "@/lib/api/cron-outcome";
import { NextResponse } from "next/server";

import { refreshGameLives } from "@/lib/streams/game-lives";
import { cronRoute } from "@/lib/api/cron-route";

/**
 * Les directs des éditeurs, toutes les heures.
 *
 * Un cron à part de `streams-refresh`, qui tourne toutes les cinq minutes pour
 * les chaînes liées à un compte. Les deux ne suivent ni les mêmes chaînes ni le
 * même rythme, et les fondre ferait payer douze fois par heure un sondage dont
 * personne n'attend cette fraîcheur : un direct d'éditeur est annoncé des jours
 * à l'avance, et le voir apparaître dans l'heure est le contrat.
 *
 * La séparation a un second effet, plus utile encore : un quota YouTube épuisé
 * par ce sondage ne peut pas éteindre les directs des membres, et
 * réciproquement.
 *
 * Rien ici ne jette : `refreshGameLives` traite chaque chaîne à part, et
 * l'échec de l'une n'empêche pas les autres.
 */
export const maxDuration = 300;

export const GET = cronRoute("game-lives", async () => {
  const report = await refreshGameLives();

  return NextResponse.json({ ok: batchOk({ done: report.channels - report.failed, failed: report.failed }), ...report });
});

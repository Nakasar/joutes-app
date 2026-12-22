import "server-only";

import { NextResponse } from "next/server";
import { reportIncident } from "@/lib/alerts/report";
import { isCronAuthorized } from "@/lib/api/cron";

type CronHandler = (request: Request) => Promise<Response>;

/**
 * La porte commune des tâches planifiées : elle vérifie l'appelant et prévient
 * quand la tâche échoue. Un échec, c'est une exception, une réponse 5xx ou un
 * corps `ok: false`.
 *
 * `threshold` : le nombre d'échecs dans l'heure avant de prévenir. Une tâche
 * quotidienne se signale au premier ; une tâche lancée toutes les cinq minutes
 * a droit à un accident.
 */
export function cronRoute(name: string, handler: CronHandler, { threshold = 1 }: { threshold?: number } = {}): CronHandler {
  return async (request) => {
    if (!isCronAuthorized(request)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      const response = await handler(request);
      const failure = await failureOf(response);
      if (failure) await reportIncident({ kind: "cron", where: name, message: failure, threshold });
      return response;
    } catch (error) {
      console.error(`Tâche planifiée ${name} en échec :`, error);
      await reportIncident({ kind: "cron", where: name, message: error instanceof Error ? error.message : String(error), threshold });
      return NextResponse.json({ ok: false, error: "Tâche en échec" }, { status: 500 });
    }
  };
}

/** Ce que la réponse dit de l'échec, ou `null` si tout va bien. */
export async function failureOf(response: Response): Promise<string | null> {
  const text = await response.clone().text().catch(() => "");
  if (response.status >= 500) return text || `Réponse ${response.status}`;
  try {
    return (JSON.parse(text) as { ok?: unknown }).ok === false ? text : null;
  } catch {
    return null;
  }
}

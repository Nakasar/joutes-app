import "server-only";

import { after } from "next/server";
import type { AchievementTopic } from "./metrics-catalog";

/**
 * Annonce au moteur des succès qu'un compte vient d'agir sur un sujet.
 *
 * **Synchrone, sans retour, et ne lève jamais.** L'évaluation part après la
 * réponse (`after()`) : ajouter une carte n'attend pas le moteur, et un moteur
 * en panne n'empêche jamais d'ajouter une carte. Hors d'une requête (un
 * script), `after()` lève : on évalue alors tout de suite, sans attendre.
 *
 * Le moteur est chargé à la demande : les modules de `lib/db` qui appellent
 * cette fonction sont aussi ceux que le moteur lit, et un import direct les
 * ferait s'importer l'un l'autre.
 */
export function queueAchievementCheck(
  userIds: string | readonly (string | null | undefined)[],
  topic: AchievementTopic | readonly AchievementTopic[],
): void {
  const ids = [...new Set((typeof userIds === "string" ? [userIds] : userIds).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return;
  const topics = typeof topic === "string" ? [topic] : [...topic];

  const run = async () => {
    try {
      const { checkAchievements } = await import("./engine");
      for (const id of ids) {
        await checkAchievements(id, topics).catch((error) => {
          console.error("[succès] évaluation impossible", id, topics, error);
        });
      }
    } catch (error) {
      console.error("[succès] moteur indisponible", error);
    }
  };

  try {
    after(run);
  } catch {
    void run();
  }
}

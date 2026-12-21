import type { Instrumentation } from "next";

import { isExpectedError, PAGE_ERROR_THRESHOLD } from "@/lib/alerts/policy";
import { reportIncident } from "@/lib/alerts/report";

/**
 * Chaque erreur que Next n'a pas su rattraper, page, route ou action.
 *
 * L'adresse demandée n'est pas gardée, seulement le modèle de la route : elle
 * peut porter un jeton ou un identifiant.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (isExpectedError(error)) return;
  await reportIncident({
    kind: "page",
    where: context.routePath,
    message: error instanceof Error ? error.message : String(error),
    threshold: PAGE_ERROR_THRESHOLD,
  });
};

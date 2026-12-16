import { getOfficialTemplate } from "../templates/index.ts";
import { TE_DEUM_TEMPLATE_ID } from "./te-deum/sheet.ts";

/**
 * Les assistants de création par jeu : un parcours guidé qui remplit la fiche
 * officielle. Seul Te Deum en a un pour l'instant (questionnaires du livre).
 */
export type WizardId = "te-deum";

export function wizardForGame(slug: string | undefined | null): WizardId | null {
  if (!slug) return null;
  return getOfficialTemplate(TE_DEUM_TEMPLATE_ID)?.gameSlugs?.includes(slug) ? "te-deum" : null;
}

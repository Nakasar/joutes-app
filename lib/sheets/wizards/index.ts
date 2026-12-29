import { getOfficialTemplate } from "../templates/index.ts";
import { TE_DEUM_TEMPLATE_ID } from "./te-deum/sheet.ts";
import { VAMPIRE_TEMPLATE_ID } from "./vampire/sheet.ts";

/**
 * Les assistants de création par jeu : un parcours guidé qui remplit la fiche
 * officielle. Te Deum suit les questionnaires du livre, Vampire le tutoriel
 * « Crée ton vampire ».
 */
export type WizardId = "te-deum" | "vampire";

const WIZARDS: { id: WizardId; templateId: string }[] = [
  { id: "te-deum", templateId: TE_DEUM_TEMPLATE_ID },
  { id: "vampire", templateId: VAMPIRE_TEMPLATE_ID },
];

export function wizardForGame(slug: string | undefined | null): WizardId | null {
  if (!slug) return null;
  return WIZARDS.find((wizard) => getOfficialTemplate(wizard.templateId)?.gameSlugs?.includes(slug))?.id ?? null;
}

import {
  BookOpenText,
  Compass,
  FileText,
  LayoutTemplate,
  ListChecks,
  Map,
  ScrollText,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { ResourceKind } from "@/lib/library/model";

/** Une icône par type de ressource, la même partout (carte, filtre, fiche). */
export const KIND_ICONS: Record<ResourceKind, LucideIcon> = {
  scenario: Compass,
  aid: FileText,
  guide: BookOpenText,
  houseRules: ScrollText,
  maps: Map,
  pregens: Users,
  sheetTemplate: LayoutTemplate,
  mission: ListChecks,
};

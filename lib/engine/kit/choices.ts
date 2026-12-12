/**
 * Les choix du moteur rangés pour la table : ceux qu'une carte, un dé ou un
 * joueur de la table porte (on clique dessus), et les autres (des boutons).
 */

import type { KitChoice, KitPrompt } from "@/lib/engine/kit/solo";

export type ChoiceGroups<A> = {
  /** Les choix portés par un élément de la table, par clé. */
  bySubject: Map<string, KitChoice<A>[]>;
  /** Les autres : boutons de la barre, ou cartes hors de la table (deck regardé, défausse). */
  loose: KitChoice<A>[];
};

export function groupKitChoices<A>(
  prompt: KitPrompt<A> | null,
  subjectOf: (action: A) => string | null,
  onTable: Set<string>,
): ChoiceGroups<A> {
  const bySubject = new Map<string, KitChoice<A>[]>();
  const loose: KitChoice<A>[] = [];
  for (const choice of prompt?.choices ?? []) {
    const subject = subjectOf(choice.action);
    if (subject === null || !onTable.has(subject)) {
      loose.push(choice);
      continue;
    }
    const list = bySubject.get(subject) ?? [];
    list.push(choice);
    bySubject.set(subject, list);
  }
  return { bySubject, loose };
}

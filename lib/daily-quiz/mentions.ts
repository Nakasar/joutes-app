import "server-only";

import { ObjectId } from "mongodb";
import { resolveCardMentions } from "@/lib/game-content-cards";
import type { DailyQuestionView } from "./view";

/** Les cartes nommées entre crochets dans des questions, pour annoter leur Markdown. */
export async function questionMentions(gameId: string, views: DailyQuestionView[]) {
  if (!ObjectId.isValid(gameId)) return { cardIdByName: {}, cardsById: {} };
  const texts = views.flatMap((view) => [
    view.situation,
    view.reveal?.explanation ?? "",
    ...view.parts.flatMap((part) => [part.prompt, ...(part.options ?? []).map((option) => option.text)]),
  ]);
  return resolveCardMentions(new ObjectId(gameId), texts);
}

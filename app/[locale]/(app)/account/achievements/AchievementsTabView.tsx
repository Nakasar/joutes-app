import { Trophy } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { AchievementBoard } from "@/components/achievements/AchievementBoard.tsx";
import { readAchievementBoard } from "@/lib/achievements/board-data.ts";
import { getAchievementShowcase } from "@/lib/db/achievements.ts";
import type { User } from "@/lib/types/User";
import { saveAchievementShowcaseAction } from "./actions.ts";

/**
 * L'onglet « Succès » de l'espace personnel : tout le catalogue, vu par le
 * joueur lui-même — ses médailles, sa progression, ses succès secrets (sans
 * leur nom), et le choix de sa vitrine.
 */
export default async function AchievementsTabView({ user }: { user: User }) {
  const [board, chosen, t] = await Promise.all([
    readAchievementBoard(user.id, "owner"),
    getAchievementShowcase(user.id),
    getTranslations("Account.achievements"),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <h2 className="flex items-center gap-2 text-2xl font-bold">
          <Trophy className="h-6 w-6 text-yellow-500" aria-hidden />
          {t("title")}
        </h2>
        <p className="text-muted-foreground">{t("description")}</p>
      </div>

      <AchievementBoard board={board} viewer="owner" showcase={{ chosen, save: saveAchievementShowcaseAction }} />
    </div>
  );
}

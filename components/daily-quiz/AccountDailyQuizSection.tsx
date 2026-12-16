import { getTranslations } from "next-intl/server";
import { Lightbulb } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { getAllGames } from "@/lib/db/games";
import { listUserSubscriptions } from "@/lib/db/content-subscriptions";
import { currentStreak, listStreaks } from "@/lib/db/daily-quiz";
import { dayOf } from "@/lib/daily-quiz/days";
import SubscribeControl from "./SubscribeControl";

/**
 * « Quiz et mini-jeux » dans Mon compte › Notifications : un abonnement par
 * jeu, avec ses canaux et son heure. Les futurs rendez-vous (mots fléchés…)
 * viendront s'y ranger.
 */
export default async function AccountDailyQuizSection({ userId, hasDiscord }: { userId: string; hasDiscord: boolean }) {
  const [t, games, subscriptions, streaks] = await Promise.all([
    getTranslations("DailyQuiz.account"),
    getAllGames(),
    listUserSubscriptions(userId, "daily-rules-quiz"),
    listStreaks(userId),
  ]);
  const quizGames = games.filter((game) => game.features?.quizz);
  if (!quizGames.length) return null;
  const today = dayOf();
  // Les jeux suivis d'abord, puis les autres.
  const currents = new Map(
    await Promise.all(streaks.map(async (streak) => [streak.gameId, await currentStreak(streak, today)] as const))
  );
  const ordered = [...quizGames].sort((a, b) => Number(subscriptions.some((s) => s.gameId === b.id)) - Number(subscriptions.some((s) => s.gameId === a.id)));

  return (
    <Card className="border-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5" aria-hidden />
          {t("title")}
        </CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col divide-y">
        {!hasDiscord && <p className="pb-3 text-sm text-muted-foreground">{t("discordHint")}</p>}
        {ordered.map((game) => {
          const subscription = subscriptions.find((entry) => entry.gameId === game.id);
          const current = currents.get(game.id) ?? 0;
          return (
            <div key={game.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <Link href={`/games/${game.slug ?? game.id}/quizz/du-jour`} className="font-medium hover:underline">
                  {t("gameLine", { gameName: game.name })}
                </Link>
                {current > 0 && <div className="text-xs text-muted-foreground">{t("streak", { count: current })}</div>}
              </div>
              <SubscribeControl
                gameId={game.id}
                signedIn
                compact
                initial={subscription ? { channels: subscription.channels, hour: subscription.hour } : null}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

import { NextResponse } from "next/server";
import { errorResponse, quizGame, sessionUserId, unauthorized } from "@/lib/daily-quiz/http";
import { subscriptionInputSchema } from "@/lib/daily-quiz/schema";
import { deleteSubscription, listUserSubscriptions, upsertSubscription } from "@/lib/db/content-subscriptions";
import { currentStreak, listStreaks } from "@/lib/db/daily-quiz";
import { getGameSummariesByIds } from "@/lib/db/games";
import { dayOf } from "@/lib/daily-quiz/days";
import { isSubscriptionKind } from "@/lib/daily-quiz/subscriptions";

/**
 * Les abonnements du joueur aux rendez-vous (quiz du jour…), avec le jeu et la
 * série en cours. `PUT` crée ou modifie, `DELETE ?kind=&gameId=` désabonne.
 */
export async function GET() {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const [subscriptions, streaks] = await Promise.all([listUserSubscriptions(userId), listStreaks(userId)]);
    const games = await getGameSummariesByIds([...new Set(subscriptions.map((subscription) => subscription.gameId))]);
    const today = dayOf();
    return NextResponse.json({
      items: await Promise.all(subscriptions.map(async (subscription) => {
        const game = games.find((entry) => entry.id === subscription.gameId);
        const streak = streaks.find((entry) => entry.gameId === subscription.gameId);
        return {
          kind: subscription.kind,
          gameId: subscription.gameId,
          game: game ? { id: game.id, slug: game.slug, name: game.name, icon: game.icon } : null,
          channels: subscription.channels,
          hour: subscription.hour,
          streak: streak ? { current: await currentStreak(streak, today), best: streak.best } : null,
        };
      })),
    });
  } catch (error) {
    return errorResponse(error, "abonnements");
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const parsed = subscriptionInputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Données invalides", details: parsed.error.flatten() }, { status: 400 });
    const game = await quizGame(parsed.data.gameId);
    const subscription = await upsertSubscription(userId, { ...parsed.data, gameId: game.id });
    return NextResponse.json({ subscription });
  } catch (error) {
    return errorResponse(error, "abonnement");
  }
}

export async function DELETE(request: Request) {
  try {
    const userId = await sessionUserId();
    if (!userId) return unauthorized();
    const search = new URL(request.url).searchParams;
    const kind = search.get("kind") ?? "daily-rules-quiz";
    const gameId = search.get("gameId") ?? "";
    if (!isSubscriptionKind(kind) || !/^[0-9a-f]{24}$/i.test(gameId)) {
      return NextResponse.json({ error: "Données invalides" }, { status: 400 });
    }
    return NextResponse.json({ deleted: await deleteSubscription(userId, kind, gameId) });
  } catch (error) {
    return errorResponse(error, "désabonnement");
  }
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { GameToolHeaderSkeleton } from "@/components/games/GameToolSkeletons.tsx";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar.tsx";
import { GameTimers } from "@/components/timers/GameTimers.tsx";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { timersForGame } from "@/lib/timers/presets.ts";

type Props = { params: Promise<{ gameSlugOrId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([readGameBySlugOrId(gameSlugOrId), getTranslations("Games")]);
  if (!game?.features?.timers) return { title: t("detail.metadata.notFoundTitle") };

  return {
    alternates: await pageAlternates(`/games/${game.slug ?? gameSlugOrId}/timers`),
    title: t("Timers.title", { gameName: game.name }),
    description: t("Timers.description"),
  };
}

export default function GameTimersPage({ params }: Props) {
  return (
    <div className="container mx-auto max-w-5xl px-4 py-8">
      <Suspense fallback={<GameToolHeaderSkeleton />}>
        <Timers params={params} />
      </Suspense>
    </div>
  );
}

async function Timers({ params }: Props) {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([readGameBySlugOrId(gameSlugOrId), getTranslations("Games.Timers")]);
  // Le fanion ferme la page autant que son entrée dans les menus.
  if (!game?.features?.timers) notFound();

  const slug = game.slug ?? game.id;
  return (
    <>
      <GameToolsNavBar gameSlug={slug} currentTab="timers" />
      <div className="mb-6 space-y-1">
        <h1 className="text-3xl font-bold tracking-tight">{t("title", { gameName: game.name })}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">{t("description")}</p>
      </div>
      <GameTimers gameSlug={slug} config={timersForGame(game.slug, game.type)} />
    </>
  );
}

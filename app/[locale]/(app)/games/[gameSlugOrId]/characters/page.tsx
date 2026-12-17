import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { listMyCharacters, listPregens } from "@/lib/db/characters";
import { listCampaignsForUser } from "@/lib/db/campaigns";
import { listTemplatesForCreation } from "@/lib/db/sheet-templates";
import { getPlayGroupsForUser } from "@/lib/db/play-groups";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar";
import { GameToolsNavBarSkeleton } from "@/components/games/GameToolSkeletons";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import { wizardForGame } from "@/lib/sheets/wizards";
import CharactersClient from "@/app/[locale]/(app)/characters/CharactersClient";

type Params = Promise<{ gameSlugOrId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([readGameBySlugOrId(gameSlugOrId), getTranslations("Characters.list")]);
  return { title: game ? t("gameTitle", { game: game.name }) : t("title"), robots: { index: false } };
}

/**
 * Les personnages d'un jeu : la page « Mes personnages » réduite à ce jeu, sous
 * son fil d'Ariane. Ouverte par le fanion `characters` du jeu.
 */
export default function GameCharactersPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="container mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <Suspense fallback={<GameToolsNavBarSkeleton />}>
        <NavBar params={params} />
      </Suspense>
      <Suspense fallback={<CollectionSkeleton tiles={6} label="Chargement des personnages" />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NavBar({ params }: { params: Params }) {
  const { gameSlugOrId } = await params;
  return <GameToolsNavBar gameSlug={gameSlugOrId} currentTab="characters" />;
}

async function Content({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ gameSlugOrId }, query] = await Promise.all([params, searchParams]);
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game || !game.features?.characters) notFound();

  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  const creating = query.new === "1";
  if (!session?.user?.id) {
    redirect(`/login?redirect=${encodeURIComponent(`/games/${game.slug ?? game.id}/characters${creating ? "?new=1" : ""}`)}`);
  }
  const userId = session.user.id;
  const locale = await getLocale();

  const [characters, archived, templates, campaigns, groups, pregens, canImport] = await Promise.all([
    listMyCharacters(userId, { locale }),
    listMyCharacters(userId, { archived: true, locale }),
    listTemplatesForCreation(userId, locale, game.id),
    listCampaignsForUser(userId),
    getPlayGroupsForUser(userId),
    listPregens(game.id, userId, locale),
    userHasEntitlement(userId, "sub:sheet-import"),
  ]);
  const ofGame = <T extends { gameId?: string }>(list: T[]) => list.filter((item) => item.gameId === game.id);

  return (
    <CharactersClient
      userId={userId}
      characters={ofGame(characters)}
      archived={ofGame(archived)}
      templates={templates}
      campaigns={campaigns.filter((campaign) => !campaign.gameId || campaign.gameId === game.id).map((campaign) => ({ id: campaign.id, name: campaign.name, playGroupName: campaign.playGroupName, gameId: campaign.gameId, status: campaign.status }))}
      groups={groups.map((group) => ({ id: group.id, name: group.name }))}
      pregens={pregens}
      canImport={canImport}
      game={{ name: game.name }}
      initialCreating={creating}
      initialCampaignId={typeof query.campaign === "string" ? query.campaign : undefined}
      wizardHref={wizardForGame(game.slug) ? `/games/${game.slug ?? game.id}/characters/wizard` : undefined}
    />
  );
}

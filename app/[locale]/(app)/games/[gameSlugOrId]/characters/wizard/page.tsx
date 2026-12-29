import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { listCampaignsForUser } from "@/lib/db/campaigns";
import { wizardForGame } from "@/lib/sheets/wizards";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar";
import { GameToolsNavBarSkeleton } from "@/components/games/GameToolSkeletons";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import { TeDeumWizard } from "@/components/characters/wizard/TeDeumWizard";
import { VampireWizard } from "@/components/characters/wizard/VampireWizard";

type Params = Promise<{ gameSlugOrId: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([readGameBySlugOrId(gameSlugOrId), getTranslations("Characters.wizard")]);
  return { title: game ? `${t("title")} · ${game.name}` : t("title"), robots: { index: false } };
}

/**
 * L'assistant de création d'un jeu qui en a un (Te Deum : les questionnaires
 * du livre ; Vampire : le tutoriel « Crée ton vampire »). Il aboutit à une fiche du modèle officiel, sous le fil d'Ariane
 * des personnages du jeu.
 */
export default function GameCharacterWizardPage({ params }: { params: Params }) {
  return (
    <div className="container mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <Suspense fallback={<GameToolsNavBarSkeleton />}>
        <NavBar params={params} />
      </Suspense>
      <Suspense fallback={<CollectionSkeleton tiles={6} label="Chargement de l'assistant" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}

async function NavBar({ params }: { params: Params }) {
  const { gameSlugOrId } = await params;
  return <GameToolsNavBar gameSlug={gameSlugOrId} currentTab="characters" />;
}

async function Content({ params }: { params: Params }) {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const wizard = wizardForGame(game?.slug);
  if (!game || !game.features?.characters || !wizard) notFound();

  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect(`/login?redirect=${encodeURIComponent(`/games/${game.slug ?? game.id}/characters/wizard`)}`);

  const [campaigns, tc] = await Promise.all([listCampaignsForUser(session.user.id), getTranslations("Campaigns")]);
  const Wizard = wizard === "vampire" ? VampireWizard : TeDeumWizard;
  return (
    <Wizard
      userId={session.user.id}
      gameId={game.id}
      charactersHref={`/games/${game.slug ?? game.id}/characters`}
      campaigns={campaigns
        .filter((campaign) => campaign.status !== "ended" && (!campaign.gameId || campaign.gameId === game.id))
        .map((campaign) => ({ id: campaign.id, name: `${campaign.name} · ${campaign.playGroupName || tc("friends")}` }))}
    />
  );
}

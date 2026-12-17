import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { Plus, ScrollText, UsersRound } from "lucide-react";
import { auth } from "@/lib/auth";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { readGameBySlugOrId } from "@/lib/db/games-cached";
import { listCampaignsForUser } from "@/lib/db/campaigns";
import { campaignHref } from "@/lib/campaigns/table";
import { getPlayGroupsForUser } from "@/lib/db/play-groups";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar";
import { GameToolsNavBarSkeleton } from "@/components/games/GameToolSkeletons";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";

type Params = Promise<{ gameSlugOrId: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([readGameBySlugOrId(gameSlugOrId), getTranslations("Games.detail.campaignsPage")]);
  return { title: t("title", { game: game?.name ?? "" }), robots: { index: false } };
}

/**
 * Les campagnes d'un jeu dans mes groupes. La campagne vit dans son groupe de
 * jeu (tablée, journal, séances) : cette page les rassemble et y mène, et dit
 * où en lancer une. Ouverte par le fanion `campaigns` du jeu.
 */
export default function GameCampaignsPage({ params }: { params: Params }) {
  return (
    <div className="container mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <Suspense fallback={<GameToolsNavBarSkeleton />}>
        <NavBar params={params} />
      </Suspense>
      <Suspense fallback={<CollectionSkeleton tiles={3} label="Chargement des campagnes" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}

async function NavBar({ params }: { params: Params }) {
  const { gameSlugOrId } = await params;
  return <GameToolsNavBar gameSlug={gameSlugOrId} currentTab="campaigns" />;
}

async function Content({ params }: { params: Params }) {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game || !game.features?.campaigns) notFound();

  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    redirect(`/login?redirect=${encodeURIComponent(`/games/${game.slug ?? game.id}/campaigns`)}`);
  }
  const userId = session.user.id;
  const t = await getTranslations("Games.detail.campaignsPage");
  const tm = await getTranslations("Games.detail.myTable");
  const tc = await getTranslations("Campaigns");

  const [campaigns, groups] = await Promise.all([listCampaignsForUser(userId), getPlayGroupsForUser(userId)]);
  const ours = campaigns.filter((campaign) => campaign.gameId === game.id);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">{t("title", { game: game.name })}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      {ours.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <ScrollText className="mx-auto size-10 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">{t("empty")}</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {ours.map((campaign) => (
            <li key={campaign.id}>
              <Link
                href={campaignHref(campaign)}
                className="flex h-full flex-col gap-2 rounded-xl border bg-card p-4 transition hover:border-primary/50"
              >
                <span className="font-semibold">{campaign.name}</span>
                <span className="text-sm text-muted-foreground">
                  {[campaign.playGroupName || tc("friends"), campaign.gmName ? tm("gm", { name: campaign.gmName }) : null].filter(Boolean).join(" · ")}
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <Badge variant="secondary">{tm("sessions", { count: campaign.sessionCount })}</Badge>
                  {campaign.product && <Badge variant="outline">{campaign.product.name}</Badge>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("startTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("startHelp")}</p>
        <ul className="flex flex-wrap gap-2">
          <li>
            <Button asChild>
              <Link href={`/campaigns?new=1&game=${game.id}`}>
                <Plus /> {tc("newFriends")}
              </Link>
            </Button>
          </li>
          {groups.map((group) => (
            <li key={group.id}>
              <Button asChild variant="outline">
                <Link href={`/play-groups/${group.id}?view=characters`}>
                  <UsersRound /> {group.name}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { campaignPlayerLimit, listCampaignsForUser, listMyCampaignInvitations } from "@/lib/db/campaigns";
import { getPlayGroupsForUser } from "@/lib/db/play-groups";
import { readAllGames } from "@/lib/db/games-cached";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import CampaignsHome from "@/components/campaigns/CampaignsHome";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Campaigns");
  return { title: t("title"), robots: { index: false } };
}

type SearchParams = Promise<{ new?: string; game?: string }>;

async function Content({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect(`/login?redirect=${encodeURIComponent("/campaigns")}`);
  const userId = session.user.id;
  const query = await searchParams;
  const [campaigns, invitations, groups, games, maxPlayers] = await Promise.all([
    listCampaignsForUser(userId, { includeEnded: true }),
    listMyCampaignInvitations(userId),
    getPlayGroupsForUser(userId),
    readAllGames(),
    campaignPlayerLimit(userId),
  ]);
  const roleplaying = games.filter((game) => game.type === "RolePlaying").map((game) => ({ id: game.id, name: game.name }));
  return (
    <CampaignsHome
      userId={userId}
      campaigns={campaigns}
      invitations={invitations}
      games={roleplaying}
      groups={groups.map((group) => ({ id: group.id, name: group.name }))}
      maxPlayers={maxPlayers}
      openNew={query.new === "1"}
      defaultGameId={roleplaying.some((game) => game.id === query.game) ? query.game : undefined}
    />
  );
}

/**
 * Mes campagnes de jeu de rôle : celles entre amis (sans groupe, page à elles)
 * et celles de mes groupes (qui mènent au groupe), plus les invitations reçues.
 */
export default function CampaignsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="container mx-auto max-w-6xl p-4 sm:p-6">
      <Suspense fallback={<CollectionSkeleton tiles={4} label="Chargement des campagnes" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

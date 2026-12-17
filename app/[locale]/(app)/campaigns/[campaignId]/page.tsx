import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { loadCampaignPage } from "@/lib/campaigns/page-data";
import { campaignHref } from "@/lib/campaigns/table";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import { CampaignClient } from "@/components/campaigns/CampaignClient";
import { JoinCard } from "@/components/campaigns/JoinCard";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Campaigns");
  return { title: t("title"), robots: { index: false } };
}

type Params = Promise<{ campaignId: string }>;
type SearchParams = Promise<{ tab?: string }>;

async function Content({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  await connection();
  const { campaignId } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect(`/login?redirect=${encodeURIComponent(`/campaigns/${campaignId}`)}`);
  if (!/^[a-f0-9]{24}$/.test(campaignId)) notFound();
  const userId = session.user.id;
  const data = await loadCampaignPage(campaignId, userId, await getLocale());
  if (!data) notFound();
  if (data.kind === "invited") return <JoinCard campaign={data.invitation.campaign} invitation={data.invitation} />;
  // Une campagne de groupe se tient dans son groupe.
  if (!data.campaign.friends) redirect(campaignHref(data.campaign));
  const { tab } = await searchParams;
  const pane = tab === "journal" || tab === "players" ? tab : undefined;
  return <CampaignClient data={data} userId={userId} initialPane={pane} />;
}

/** La page d'une campagne entre amis, ou l'invitation qui y mène. */
export default function CampaignPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <div className="container mx-auto max-w-6xl p-4 sm:p-6">
      <Suspense fallback={<CollectionSkeleton tiles={3} label="Chargement de la campagne" />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

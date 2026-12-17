import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { findCampaignByInviteToken } from "@/lib/db/campaigns";
import { previewOf } from "@/lib/campaigns/page-data";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import { JoinCard } from "@/components/campaigns/JoinCard";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Campaigns");
  return { title: t("title"), robots: { index: false } };
}

type Params = Promise<{ token: string }>;

async function Content({ params }: { params: Params }) {
  await connection();
  const { token } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect(`/login?redirect=${encodeURIComponent(`/campaigns/join/${token}`)}`);
  const campaign = await findCampaignByInviteToken(token);
  if (!campaign || campaign.status !== "active") {
    const t = await getTranslations("Campaigns.join");
    return (
      <div className="mx-auto max-w-md space-y-3 rounded-2xl border bg-card p-6 text-center">
        <h1 className="text-lg font-semibold">{t("expired")}</h1>
        <p className="text-sm text-muted-foreground">{t("expiredHelp")}</p>
        <Button asChild variant="outline">
          <Link href="/campaigns">{t("myCampaigns")}</Link>
        </Button>
      </div>
    );
  }
  if (campaign.members?.some((member) => member.userId === session.user.id)) redirect(`/campaigns/${campaign.id}`);
  return <JoinCard campaign={previewOf(campaign)} token={token} />;
}

/** Un lien d'invitation à une campagne entre amis : la campagne, et la fiche à amener. */
export default function JoinCampaignPage({ params }: { params: Params }) {
  return (
    <div className="container mx-auto max-w-6xl p-4 sm:p-6">
      <Suspense fallback={<CollectionSkeleton tiles={1} label="Chargement de l'invitation" />}>
        <Content params={params} />
      </Suspense>
    </div>
  );
}

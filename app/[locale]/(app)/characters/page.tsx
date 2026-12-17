import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { listMyCharacters, listPregens } from "@/lib/db/characters";
import { listCampaignsForUser } from "@/lib/db/campaigns";
import { listTemplatesForCreation } from "@/lib/db/sheet-templates";
import { getPlayGroupsForUser } from "@/lib/db/play-groups";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import CharactersClient from "./CharactersClient";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Characters.list");
  return { title: t("title"), robots: { index: false } };
}

async function CharactersContent({ searchParams }: { searchParams: Promise<{ new?: string; campaign?: string }> }) {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const locale = await getLocale();
  const query = await searchParams;

  const [characters, archived, templates, campaigns, groups, pregens, canImport] = await Promise.all([
    listMyCharacters(userId, { locale }),
    listMyCharacters(userId, { archived: true, locale }),
    listTemplatesForCreation(userId, locale),
    listCampaignsForUser(userId),
    getPlayGroupsForUser(userId),
    listPregens(undefined, userId, locale),
    userHasEntitlement(userId, "sub:sheet-import"),
  ]);
  return (
    <CharactersClient
      userId={userId}
      characters={characters}
      archived={archived}
      templates={templates}
      campaigns={campaigns.map((campaign) => ({ id: campaign.id, name: campaign.name, playGroupName: campaign.playGroupName, gameId: campaign.gameId, status: campaign.status }))}
      groups={groups.map((group) => ({ id: group.id, name: group.name }))}
      pregens={pregens}
      canImport={canImport}
      initialCreating={query.new === "1"}
      initialCampaignId={query.campaign}
    />
  );
}

/** Mes personnages de jeu de rôle : leurs fiches, la création, les pré-tirés. */
export default function CharactersPage({ searchParams }: { searchParams: Promise<{ new?: string; campaign?: string }> }) {
  return (
    <div className="container mx-auto max-w-6xl p-4 sm:p-6">
      <Suspense fallback={<CollectionSkeleton tiles={6} label="Chargement des personnages" />}>
        <CharactersContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { getCharacterView } from "@/lib/db/characters";
import { listCampaignsForUser } from "@/lib/db/campaigns";
import { getPlayGroupsForUser } from "@/lib/db/play-groups";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import CharacterClient from "./CharacterClient";

type Props = { params: Promise<{ characterId: string }>; searchParams: Promise<{ token?: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Characters.list");
  return { title: t("title"), robots: { index: false } };
}

async function CharacterContent({ params, searchParams }: Props) {
  await connection();
  const [{ characterId }, { token }] = await Promise.all([params, searchParams]);
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id ?? null;
  const locale = await getLocale();
  const view = await getCharacterView(characterId, userId, { linkToken: token ?? null, locale }).catch(() => null);
  if (!view) notFound();
  const [campaigns, groups] = view.access.isOwner && userId
    ? await Promise.all([listCampaignsForUser(userId), getPlayGroupsForUser(userId)])
    : [[], []];
  return (
    <CharacterClient
      initialView={view}
      signedIn={Boolean(userId)}
      linkToken={token ?? null}
      campaigns={campaigns.map((campaign) => ({ id: campaign.id, name: campaign.name, playGroupName: campaign.playGroupName, gameId: campaign.gameId, status: campaign.status }))}
      groups={groups.map((group) => ({ id: group.id, name: group.name }))}
    />
  );
}

/** Une fiche de personnage : lecture, saisie, mode séance, partage, historique. */
export default function CharacterPage(props: Props) {
  return (
    <div className="container mx-auto max-w-6xl p-4 sm:p-6">
      <Suspense fallback={<CollectionSkeleton tiles={6} label="Chargement de la fiche" />}>
        <CharacterContent {...props} />
      </Suspense>
    </div>
  );
}

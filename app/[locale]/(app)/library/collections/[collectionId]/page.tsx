import type { Metadata } from "next";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { CollectionView } from "@/components/library/CollectionView";
import { auth } from "@/lib/auth";
import { isAdminSession } from "@/lib/admin/second-factor";
import { getCollectionForViewer, isFollowingCollection } from "@/lib/db/library-collections";
import { viewerFor } from "@/lib/db/library-resources";
import { markdownToText } from "@/lib/rich-text/markdown";

type Params = Promise<{ collectionId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** La clé `?k=` du lien de partage, si elle a la bonne forme. */
function shareKeyFrom(query: Record<string, string | string[] | undefined>): string | undefined {
  const key = typeof query.k === "string" ? query.k.trim() : "";
  return /^[a-f0-9]{32}$/.test(key) ? key : undefined;
}

async function load(collectionId: string, shareKey?: string) {
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id;
  const moderator = await isAdminSession(session);
  const viewer = await viewerFor(userId, moderator);
  const collection = await getCollectionForViewer(collectionId, { ...viewer, ...(shareKey ? { shareKey } : {}) });
  return { userId, moderator, collection };
}

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: SearchParams }): Promise<Metadata> {
  const { collection } = await load((await params).collectionId, shareKeyFrom(await searchParams));
  if (!collection) return { title: "Collection" };
  return {
    alternates: await pageAlternates(`/library/collections/${collection.id}`),
    title: collection.title,
    description: collection.description ? markdownToText(collection.description) : undefined,
    robots: collection.visibility === "public" ? undefined : { index: false },
  };
}

export default async function LibraryCollectionPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { collectionId } = await params;
  const shareKey = shareKeyFrom(await searchParams);
  const { userId, moderator, collection } = await load(collectionId, shareKey);
  if (!collection) notFound();
  const following = userId ? await isFollowingCollection(collection.id, userId) : false;
  return (
    <CollectionView
      key={collection.updatedAt}
      collection={collection}
      following={following}
      isOwner={userId === collection.ownerId}
      moderator={moderator}
      signedIn={Boolean(userId)}
      shareKey={shareKey}
    />
  );
}

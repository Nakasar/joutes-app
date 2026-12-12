import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { CollectionView } from "@/components/library/CollectionView";
import { auth } from "@/lib/auth";
import { isAdmin } from "@/lib/config/admins";
import { getCollectionForViewer, isFollowingCollection } from "@/lib/db/library-collections";
import { viewerFor } from "@/lib/db/library-resources";

type Params = Promise<{ collectionId: string }>;

async function load(collectionId: string) {
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id;
  const moderator = isAdmin(session?.user?.email);
  const collection = await getCollectionForViewer(collectionId, await viewerFor(userId, moderator));
  return { userId, moderator, collection };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { collection } = await load((await params).collectionId);
  if (!collection) return { title: "Collection" };
  return {
    title: collection.title,
    description: collection.description ?? undefined,
    robots: collection.visibility === "public" ? undefined : { index: false },
  };
}

export default async function LibraryCollectionPage({ params }: { params: Params }) {
  const { collectionId } = await params;
  const { userId, moderator, collection } = await load(collectionId);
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
    />
  );
}

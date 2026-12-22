import type { Metadata } from "next";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ObjectId } from "mongodb";

import { ResourceEditor, type EditorGame } from "@/components/library/ResourceEditor";
import { ResourceView, type LinkedProduct } from "@/components/library/ResourceView";
import { auth } from "@/lib/auth";
import { isAdminSession } from "@/lib/admin/second-factor";
import { getAllGames } from "@/lib/db/games";
import {
  getMyReview,
  getResourceForViewer,
  isFavorite,
  listReviews,
  quotaState,
  recordView,
  searchResources,
  viewerFor,
} from "@/lib/db/library-resources";
import { getPlayGroupsForUser } from "@/lib/db/play-groups";
import { getProductSummariesByIds } from "@/lib/db/products";
import { getCommunityStats, getTracking } from "@/lib/db/product-tracking";
import { isPlayableKind, libraryTrackingKey, quotaFor, type LibraryResource } from "@/lib/library/model";
import { plansForUserId } from "@/lib/subscriptions/access";

type Params = Promise<{ locale: string; resourceId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** La clé `?k=` du lien de partage, si elle a la bonne forme. */
function shareKeyFrom(query: Record<string, string | string[] | undefined>): string | undefined {
  const key = typeof query.k === "string" ? query.k.trim() : "";
  return /^[a-f0-9]{32}$/.test(key) ? key : undefined;
}

async function sessionAndViewer(shareKey?: string) {
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id;
  const moderator = await isAdminSession(session);
  const viewer = await viewerFor(userId, moderator);
  return { userId, moderator, viewer: { ...viewer, ...(shareKey ? { shareKey } : {}) } };
}

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: SearchParams }): Promise<Metadata> {
  const { resourceId } = await params;
  if (resourceId === "new") return { title: "Publier une ressource", robots: { index: false } };
  const { viewer } = await sessionAndViewer(shareKeyFrom(await searchParams));
  const resource = await getResourceForViewer(resourceId, viewer);
  if (!resource) return { title: "Librairie" };
  const listed = resource.visibility === "public" && resource.status === "published";
  return {
    alternates: await pageAlternates(`/library/${resourceId}`),
    title: resource.title,
    description: resource.summary ?? undefined,
    robots: listed ? undefined : { index: false },
  };
}

async function editorProps(userId: string) {
  const [games, groups, plans] = await Promise.all([
    getAllGames(),
    getPlayGroupsForUser(userId),
    plansForUserId(userId),
  ]);
  const quota = await quotaState(userId, quotaFor(plans));
  return {
    userId,
    games: games
      .map<EditorGame>((game) => ({ id: game.id, name: game.name, slug: game.slug, products: Boolean(game.features?.products) }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    groups: groups.map((group) => ({ id: group.id, name: group.name })),
    quota,
    subscriber: plans.includes("pro") || plans.includes("expert"),
  };
}

async function productsOf(resource: LibraryResource) {
  if (!resource.gameId || resource.productIds.length === 0) return [];
  return getProductSummariesByIds(new ObjectId(resource.gameId), resource.productIds);
}

export default async function LibraryResourcePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const [{ locale, resourceId }, query] = await Promise.all([params, searchParams]);
  const shareKey = shareKeyFrom(query);
  const { userId, moderator, viewer } = await sessionAndViewer(shareKey);

  if (resourceId === "new") {
    if (!userId) redirect(`/${locale}/login`);
    const initialGameId = typeof query.gameId === "string" ? query.gameId.slice(0, 64) : undefined;
    return <ResourceEditor {...await editorProps(userId)} linkedProducts={[]} initialGameId={initialGameId} />;
  }

  const resource = await getResourceForViewer(resourceId, viewer);
  if (!resource) notFound();
  const isAuthor = userId === resource.authorId;

  if (query.edit !== undefined && isAuthor && userId) {
    const products = await productsOf(resource);
    return (
      <ResourceEditor
        key={resource.updatedAt}
        resource={resource}
        {...await editorProps(userId)}
        linkedProducts={products.map((product) => ({ id: product.id, name: product.name }))}
      />
    );
  }

  const playable = isPlayableKind(resource.kind) && Boolean(resource.gameId);
  const gameObjectId = resource.gameId ? new ObjectId(resource.gameId) : null;
  const key = libraryTrackingKey(resource.id);

  const [favorite, myReview, reviews, products, others, tracking, community] = await Promise.all([
    userId ? isFavorite(resource.id, userId) : Promise.resolve(false),
    userId ? getMyReview(resource.id, userId) : Promise.resolve(null),
    listReviews(resource.id, { limit: 20 }),
    productsOf(resource),
    searchResources({ authorId: resource.authorId, sort: "popular", page: 1, limit: 4 }),
    playable && userId && gameObjectId ? getTracking(userId, gameObjectId, key) : Promise.resolve(null),
    playable && gameObjectId
      ? getCommunityStats(gameObjectId, [key]).then((stats) => stats.get(key) ?? null)
      : Promise.resolve(null),
    recordView(resource.id, userId),
  ]);

  const gameSlug = resource.game?.slug ?? resource.gameId;
  const linkedProducts: LinkedProduct[] = products.map((product) => ({
    id: product.id,
    name: product.name,
    image: product.image,
    href: `/games/${gameSlug}/products?product=${encodeURIComponent(product.id)}`,
  }));

  return (
    <ResourceView
      resource={resource}
      favorite={favorite}
      myReview={myReview}
      reviews={reviews}
      isAuthor={isAuthor}
      moderator={moderator}
      signedIn={Boolean(userId)}
      products={linkedProducts}
      authorOthers={others.resources.filter((other) => other.id !== resource.id).slice(0, 3)}
      tracking={tracking}
      community={community}
      shareKey={shareKey}
    />
  );
}

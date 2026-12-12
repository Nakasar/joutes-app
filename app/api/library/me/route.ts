import { NextRequest, NextResponse } from "next/server";

import {
  listFavoriteResources,
  listGroupResources,
  listMyResources,
  quotaState,
} from "@/lib/db/library-resources";
import { listFollowedCollections, listMyCollections } from "@/lib/db/library-collections";
import { librarySession, unauthenticated } from "@/lib/api/library";
import { quotaFor } from "@/lib/library/model";
import { plansForUserId } from "@/lib/subscriptions/access";

/** Mon espace dans la librairie : mes ressources, favoris, groupes, collections et l'espace utilisé. */
export async function GET(request: NextRequest) {
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();
  // « Ajouter à une collection » n'a besoin que de mes collections.
  if (request.nextUrl.searchParams.get("only") === "collections") {
    return NextResponse.json({ collections: await listMyCollections(userId) });
  }
  const [mine, favorites, groups, collections, followed, quota] = await Promise.all([
    listMyResources(userId),
    listFavoriteResources(userId),
    listGroupResources(userId),
    listMyCollections(userId),
    listFollowedCollections(userId),
    plansForUserId(userId).then((plans) => quotaState(userId, quotaFor(plans))),
  ]);
  return NextResponse.json({ mine, favorites, groups, collections, followed, quota });
}

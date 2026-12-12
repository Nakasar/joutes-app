import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";

import { getResourceForViewer } from "@/lib/db/library-resources";
import { TrackingError } from "@/lib/db/product-tracking";
import { librarySession, unauthenticated } from "@/lib/api/library";
import { isPlayableKind, libraryTrackingKey } from "@/lib/library/model";

/**
 * Le suivi d'un scénario maison : le même que celui des scénarios du commerce
 * (statut, parties jouées ou menées, durée réelle), rangé sous la clé
 * `library:<id>` du jeu de la ressource. « Sur Joutes » (durée constatée,
 * joué par N membres) se calcule donc de la même façon, et l'écran
 * `ProductTracking` sert tel quel.
 */
export async function libraryTrackingTarget(resourceId: string, options: { requireUser: boolean; shareKey?: string }) {
  const { userId, viewer } = await librarySession(options.shareKey);
  if (options.requireUser && !userId) return { response: unauthenticated() };
  const resource = await getResourceForViewer(resourceId, viewer);
  if (!resource) return { response: NextResponse.json({ error: "Ressource introuvable" }, { status: 404 }) };
  if (!resource.gameId || !isPlayableKind(resource.kind)) {
    return {
      response: NextResponse.json({ error: "Seuls les scénarios et missions d'un jeu se suivent" }, { status: 400 }),
    };
  }
  return { userId, gameId: new ObjectId(resource.gameId), key: libraryTrackingKey(resource.id) };
}

export function trackingErrorResponse(error: unknown, context: string) {
  if (error instanceof TrackingError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(`${context}:`, error);
  return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
}

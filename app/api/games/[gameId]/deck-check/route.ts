import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canAnalyzeDeckListImages } from "@/lib/games/deck-image-access";
import { getGameBySlugOrId } from "@/lib/db/games";
import { DECK_CHECK_MAX_PHOTOS, isDeckCheckGame } from "@/lib/deck-check/games";

/**
 * Le deck check par photo est-il ouvert à l'appelant pour ce jeu ? L'app ne
 * montre l'outil qu'à qui pourra s'en servir : la règle reste ici, pas dans l'app.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  const game = await getGameBySlugOrId(gameId);
  const supported = !!game && isDeckCheckGame(game.slug);
  const session = supported ? await auth.api.getSession({ headers: await headers() }) : null;
  return NextResponse.json({
    supported,
    allowed: supported && canAnalyzeDeckListImages(session?.user?.email),
    maxPhotos: DECK_CHECK_MAX_PHOTOS,
  });
}

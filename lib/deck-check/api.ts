import "server-only";

import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canAnalyzeDeckListImages } from "@/lib/games/deck-image-access";
import { RATE_LIMITS, rateLimitResponse } from "@/lib/net/rate-limit";
import { DeckCheckError } from "./service";

/**
 * Les routes du deck check pour l'app mobile : même règle d'accès que les
 * actions du site (admins seulement, modèle facturé à l'appel), même service.
 */
/** `message` à plat : c'est là que le client de l'app lit le motif d'un refus. */
function refusal(message: string, status: number): NextResponse {
  return NextResponse.json({ message, error: { message } }, { status });
}

export async function deckCheckRoute(
  request: Request,
  run: (body: Record<string, unknown>) => Promise<unknown>
): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return refusal("Connexion requise", 401);
  }
  if (!canAnalyzeDeckListImages(session.user.email)) {
    return refusal("Réservé aux administrateurs", 403);
  }
  const limited = await rateLimitResponse(request, RATE_LIMITS.deckCheck, `user:${session.user.id}`);
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return refusal("Corps JSON attendu", 400);
  }

  try {
    return NextResponse.json(await run(body));
  } catch (error) {
    if (error instanceof DeckCheckError) {
      return refusal(error.message, error.status);
    }
    console.error("Deck check", error);
    return refusal("Le deck check a échoué", 500);
  }
}

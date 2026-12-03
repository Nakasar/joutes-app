import {NextRequest, NextResponse} from "next/server";
import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {getGameBySlugOrId} from "@/lib/db/games";
import {
  countErratasByGameId,
  ErrataInputError,
  getErratasByCardId,
  getErratasByGameId,
} from "@/lib/db/erratas";
import {createErrataSchema} from "@/lib/schemas/errata.schema";
import {submitErrata} from "@/lib/contributions/service";

export async function GET(request: NextRequest, {params}: { params: Promise<{ gameId: string }> }) {
  const {gameId} = await params;

  const game = await getGameBySlugOrId(gameId);
  if (!game) {
    return NextResponse.json({error: "Game not found"}, {status: 404});
  }

  const session = await auth.api.getSession({headers: await headers()});
  const userId = session?.user?.id;

  const searchParams = new URL(request.url).searchParams;
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const limit = Math.max(1, Math.min(100, Number.parseInt(searchParams.get("limit") ?? "20", 10) || 20));
  const offset = (page - 1) * limit;

  const [erratas, totalCount] = await Promise.all([
    getErratasByGameId({gameId: game.id, offset, limit, userId}),
    countErratasByGameId(game.id),
  ]);

  return NextResponse.json(erratas, {
    headers: {
      'x-page': page.toString(),
      'x-page-size': limit.toString(),
      'x-count': totalCount.toString(),
    },
  });
}

/**
 * Création d'un errata, ouverte à tout utilisateur connecté : les erratas sont
 * un contenu communautaire, arbitré par les votes et les signalements.
 */
export async function POST(request: NextRequest, {params}: { params: Promise<{ gameId: string }> }) {
  const {gameId} = await params;

  const game = await getGameBySlugOrId(gameId);
  if (!game) {
    return NextResponse.json({error: "Game not found"}, {status: 404});
  }

  const session = await auth.api.getSession({headers: await headers()});
  if (!session?.user?.id) {
    return NextResponse.json({error: "Non authentifié"}, {status: 401});
  }

  const parsed = createErrataSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {error: parsed.error.issues[0]?.message || "Données invalides"},
      {status: 400},
    );
  }

  try {
    // Relu par la communauté, sauf pour un admin, un modérateur ou un
    // contributeur en confiance (lib/contributions/service.ts).
    const result = await submitErrata(session.user.id, {
      ...parsed.data,
      originalLang: parsed.data.originalLang,
      errataDate: parsed.data.errataDate ?? new Date(),
      gameId: game.id,
    });
    if (!result.ok) {
      return NextResponse.json({error: result.error}, {status: 400});
    }
    if (result.value.status !== "published" || !result.value.errataId) {
      return NextResponse.json(
        {pending: true, proposalId: result.value.id, message: "Errata envoyé en relecture."},
        {status: 202},
      );
    }
    const id = result.value.errataId;
    const cardIds = parsed.data.cardIds;

    // L'errata créé est relu par carte plutôt que renvoyé tel quel : l'appelant
    // récupère ainsi la même forme (`votes`, cartes jointes) que sur les
    // lectures, sans avoir à recharger la fiche.
    const created = (await getErratasByCardId(cardIds[0], session.user.id)).find((e) => e.id === id);

    return NextResponse.json(created ?? {id}, {status: 201});
  } catch (error) {
    if (error instanceof ErrataInputError) {
      return NextResponse.json({error: error.message}, {status: 400});
    }
    console.error("Erreur lors de la création de l'errata:", error);
    return NextResponse.json({error: "Erreur lors de la création de l'errata"}, {status: 500});
  }
}

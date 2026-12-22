import { NextRequest, NextResponse } from "next/server";
import { searchDecks, createDeck, type SearchDecksOptions } from "@/lib/db/decks";
import type { DeckVisibility } from "@/lib/types/Deck";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { deckSchema } from "@/lib/schemas/deck.schema";

export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    const { searchParams } = new URL(request.url);

    const playerId = searchParams.get("playerId");
    const gameId = searchParams.get("gameId");
    // Plusieurs valeurs sont acceptées : l'onglet « En cours » de « Mes decks »
    // demande à la fois le privé et le non répertorié.
    const visibilities = searchParams.getAll("visibility") as DeckVisibility[];
    const visibility = visibilities.length > 1 ? visibilities : (visibilities[0] ?? null);
    const search = searchParams.get("search");
    const sortBy = searchParams.get("sortBy") as SearchDecksOptions["sortBy"] | null;
    const sortOrder = searchParams.get("sortOrder") as "asc" | "desc" | null;
    const page = Math.max(1, parseInt(searchParams.get("page") || "1") || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20") || 20));
    const scope = searchParams.get("scope") as "mine" | "all" | "public" | null;
    const favoritesOnly = searchParams.get("favoritesOnly") === "true";
    const format = searchParams.get("format");
    const legendCardId = searchParams.get("legendCardId");
    const domains = searchParams.getAll("domain").filter(Boolean);

    // Une liste accessible par lien ne se demande pas en lot : on l'ouvre par
    // son adresse, jamais par une recherche — pas même par son auteur, qui la
    // retrouve dans ses decks via `scope=mine`.
    if (visibilities.includes("unlisted") && scope !== "mine") {
      return NextResponse.json(
        { error: "Les decks non répertoriés ne sont pas listables" },
        { status: 400 }
      );
    }

    // Si on demande les decks privés d'un joueur, il faut être ce joueur
    if (visibilities.includes("private") && playerId && session?.user?.id !== playerId) {
      return NextResponse.json(
        { error: "Vous n'avez pas l'autorisation de voir ces decks" },
        { status: 403 }
      );
    }

    // Si aucun playerId n'est spécifié et qu'on demande private, on retourne les decks de l'utilisateur connecté
    let effectivePlayerId = playerId;
    if (!playerId && visibilities.includes("private") && session?.user?.id) {
      effectivePlayerId = session.user.id;
    }

    // Si on ne spécifie pas de playerId et pas de visibilité, on ne retourne que les decks publics
    let effectiveVisibility = visibility;
    if (!effectivePlayerId && visibilities.length === 0 && !scope) {
      effectiveVisibility = "public";
    }

    const result = await searchDecks({
      playerId: effectivePlayerId || undefined,
      gameId: gameId || undefined,
      visibility: effectiveVisibility || undefined,
      search: search || undefined,
      sortBy: sortBy || undefined,
      sortOrder: sortOrder || undefined,
      page,
      limit,
      scope: scope || undefined,
      viewerId: session?.user?.id,
      // Garde commune à toutes les combinaisons de filtres : `playerId` seul, ou
      // `scope=mine` sans session, rendaient les decks privés des autres.
      readerId: session?.user?.id ?? null,
      favoritesOnly,
      format: format || undefined,
      legendCardId: legendCardId || undefined,
      domains: domains.length > 0 ? domains : undefined,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("Error fetching decks:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des decks" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
    }

    const body = await request.json();

    const validationResult = deckSchema.safeParse(body);
    if (!validationResult.success) {
      return NextResponse.json(
        { error: validationResult.error.issues[0]?.message || "Données invalides" },
        { status: 400 }
      );
    }

    const deckData = validationResult.data;

    const deck = await createDeck({
      playerId: session.user.id,
      gameId: deckData.gameId,
      name: deckData.name,
      url: deckData.url,
      description: deckData.description,
      // La liste collée à la création part avec le deck : la perdre obligerait
      // à la recoller dans l'éditeur juste après.
      decklist: deckData.decklist,
      // Et son contenu structuré, quand la fenêtre a su apparier la liste au
      // catalogue : le deck s'ouvre déjà rempli dans l'éditeur.
      cards: deckData.cards,
      format: deckData.format,
      visibility: deckData.visibility,
    });

    revalidatePath("/decks");
    return NextResponse.json(deck, { status: 201 });
  } catch (error) {
    console.error("Error creating deck:", error);
    if (error instanceof Error && error.message.includes("existe déjà")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

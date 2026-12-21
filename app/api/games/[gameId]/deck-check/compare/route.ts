import { deckCheckRoute } from "@/lib/deck-check/api";
import { runDeckCheckComparison } from "@/lib/deck-check/service";

/**
 * Compare la liste aux cartes lues : `{ list, seen }` → le résultat. Rejouée à
 * chaque correction de l'arbitre, rien n'est enregistré.
 */
export async function POST(request: Request, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  return deckCheckRoute(request, (body) => runDeckCheckComparison(gameId, body.list, body.seen));
}

import { deckCheckRoute } from "@/lib/deck-check/api";
import { readDeckCheckSpreadPhoto } from "@/lib/deck-check/service";

export const maxDuration = 60;

/** Lit une photo des cartes étalées : `{ image }` (data URL) → `{ cards, total }`. */
export async function POST(request: Request, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  return deckCheckRoute(request, (body) => readDeckCheckSpreadPhoto(gameId, body.image), { paid: true });
}

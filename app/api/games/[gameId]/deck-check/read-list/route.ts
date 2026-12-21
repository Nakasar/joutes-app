import { deckCheckRoute } from "@/lib/deck-check/api";
import { readDeckCheckListPhoto } from "@/lib/deck-check/service";

export const maxDuration = 60;

/** Lit une photo de la liste de deck : `{ image }` (data URL) → `{ text }`. */
export async function POST(request: Request, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  return deckCheckRoute(request, (body) => readDeckCheckListPhoto(gameId, body.image), { paid: true });
}

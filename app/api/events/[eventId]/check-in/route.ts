import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getEventById } from "@/lib/db/events";
import type { Event } from "@/lib/types/Event";
import {
  checkInByCode,
  checkInParticipant,
  readCheckInBoard,
  undoCheckIn,
  viewerCanCheckIn,
} from "@/lib/events/check-in-service";
import { normalizeTicketCode } from "@/lib/events/tickets";

type Params = { params: Promise<{ eventId: string }> };

/**
 * L'accueil d'un événement (onglet « Accueil » du site, scanner de l'app
 * mobile). Réservé à qui peut pointer : organisation, juges, propriétaires du
 * lieu (`canCheckInEvent`).
 *
 * - `GET` : les participants et leur pointage, avec le compteur.
 * - `POST { code }` : un billet scanné ou tapé ; pointé s'il est valide.
 * - `POST { participantId, approve? }` : pointage à la main ; `approve`
 *   valide d'abord une pré-inscription.
 * - `DELETE ?participantId=` : annule un pointage.
 */
async function readStaffRequest(
  eventId: string
): Promise<{ staffId: string; event: Event } | { response: NextResponse }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return { response: NextResponse.json({ error: "Non authentifié" }, { status: 401 }) };
  }
  const event = await getEventById(eventId);
  if (!event) {
    return { response: NextResponse.json({ error: "Événement introuvable" }, { status: 404 }) };
  }
  if (!(await viewerCanCheckIn(event, session.user.id))) {
    return { response: NextResponse.json({ error: "Réservé à l'organisation de l'événement" }, { status: 403 }) };
  }
  return { staffId: session.user.id, event };
}

export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const { eventId } = await params;
    const context = await readStaffRequest(eventId);
    if ("response" in context) return context.response;
    return NextResponse.json(await readCheckInBoard(context.event));
  } catch (error) {
    console.error("Error reading check-in board:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

const bodySchema = z.union([
  z.object({ code: z.string().min(1).max(500) }),
  z.object({ participantId: z.string().min(1).max(100), approve: z.boolean().optional() }),
]);

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const { eventId } = await params;
    const context = await readStaffRequest(eventId);
    if ("response" in context) return context.response;

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });

    let outcome;
    if ("code" in parsed.data) {
      const code = normalizeTicketCode(parsed.data.code);
      outcome = code ? await checkInByCode(context.event, code, context.staffId) : { kind: "unknown" as const };
    } else {
      outcome = await checkInParticipant(context.event, parsed.data.participantId, context.staffId, "manual", {
        approve: parsed.data.approve,
      });
    }
    if (outcome.kind === "checked-in") revalidatePath(`/events/${eventId}`);
    return NextResponse.json({ outcome });
  } catch (error) {
    console.error("Error checking in:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { eventId } = await params;
    const context = await readStaffRequest(eventId);
    if ("response" in context) return context.response;

    const participantId = request.nextUrl.searchParams.get("participantId");
    if (!participantId) return NextResponse.json({ error: "participantId manquant" }, { status: 400 });
    const cleared = await undoCheckIn(context.event, participantId);
    revalidatePath(`/events/${eventId}`);
    return NextResponse.json({ success: true, cleared });
  } catch (error) {
    console.error("Error undoing check-in:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

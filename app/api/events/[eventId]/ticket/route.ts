import { NextRequest, NextResponse } from "next/server";
import { readMyTicket } from "@/lib/events/check-in-service";
import { readWaitlistRequest } from "../waitlist/access";

type Params = { params: Promise<{ eventId: string }> };

/**
 * Le billet de la personne connectée pour cet événement (site et app
 * mobile) : code, statut, titulaire. Créé au premier affichage. `404` sans
 * inscription ni pré-inscription : pas de billet pour la liste d'attente ni
 * pour un exclu.
 */
export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const { eventId } = await params;
    const context = await readWaitlistRequest(eventId);
    if ("response" in context) return context.response;

    const ticket = await readMyTicket(context.event, context.userId);
    if (!ticket) return NextResponse.json({ error: "Pas de billet pour cet événement" }, { status: 404 });
    return NextResponse.json({ ticket });
  } catch (error) {
    console.error("Error reading ticket:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** Régénère le billet : l'ancien QR (capture partagée, perdue…) ne vaut plus rien. */
export async function POST(_request: NextRequest, { params }: Params) {
  try {
    const { eventId } = await params;
    const context = await readWaitlistRequest(eventId);
    if ("response" in context) return context.response;

    const ticket = await readMyTicket(context.event, context.userId, { regenerate: true });
    if (!ticket) return NextResponse.json({ error: "Pas de billet pour cet événement" }, { status: 404 });
    return NextResponse.json({ ticket });
  } catch (error) {
    console.error("Error regenerating ticket:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

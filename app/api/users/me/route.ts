import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { deleteAccount } from "@/lib/account/delete-account";
import { auth } from "@/lib/auth";

export const maxDuration = 300;

const bodySchema = z.strictObject({ confirm: z.literal(true) });

/**
 * Supprime le compte connecté, pour de bon (site et app mobile).
 *
 * La session du navigateur ou de l'app seulement : une clé d'API ou un jeton
 * d'assistant ne doit jamais pouvoir effacer la personne qui l'a créé.
 */
export async function DELETE(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentification requise" }, { status: 401 });
  }
  if (!bodySchema.safeParse(await request.json().catch(() => null)).success) {
    return NextResponse.json({ error: "Confirmation manquante" }, { status: 400 });
  }

  try {
    const result = await deleteAccount(session.user.id);
    if (!result.ok) {
      return result.code === "ADMIN"
        ? NextResponse.json({ error: "Un compte d'administration ne se supprime pas d'ici", code: "ADMIN" }, { status: 403 })
        : NextResponse.json({ error: "Compte introuvable", code: "NOT_FOUND" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("Suppression de compte interrompue :", error);
    return NextResponse.json({ error: "La suppression n'a pas abouti" }, { status: 500 });
  }
}

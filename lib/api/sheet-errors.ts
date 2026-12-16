import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { CharacterError } from "@/lib/db/characters";
import { CampaignError } from "@/lib/db/campaigns";
import { JournalError } from "@/lib/db/journal";
import { SheetTemplateError } from "@/lib/db/sheet-templates";
import { SheetOpError } from "@/lib/sheets/ops";

/** Un refus (fiche, modèle, campagne, journal) rendu avec son statut ; toute autre erreur est une 500 journalisée. */
export function sheetErrorResponse(error: unknown, context: string): NextResponse {
  if (error instanceof SheetTemplateError) {
    return NextResponse.json({ error: error.message, issues: error.issues }, { status: error.status });
  }
  if (error instanceof CharacterError || error instanceof CampaignError || error instanceof JournalError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof SheetOpError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  console.error(context, error);
  return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
}

export async function sessionUserId(): Promise<string | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
}

/**
 * La langue du lecteur, pour les libellés des modèles officiels : l'en-tête
 * `x-joutes-locale` (le client le passe), sinon la première langue annoncée par le navigateur.
 * Les routes d'API sont hors du segment `[locale]` : `getLocale()` y rendrait
 * toujours le français.
 */
export async function requestLocale(): Promise<string> {
  const list = await headers();
  const fromUrl = list.get("x-joutes-locale");
  if (fromUrl) return fromUrl.slice(0, 5);
  const accepted = list.get("accept-language")?.split(",")[0]?.trim().slice(0, 2).toLowerCase();
  return accepted || "fr";
}

export const unauthorized = () => NextResponse.json({ error: "Non authentifié" }, { status: 401 });

export function invalid(issues: { message: string }[] | undefined): NextResponse {
  return NextResponse.json({ error: issues?.[0]?.message ?? "Données invalides" }, { status: 400 });
}

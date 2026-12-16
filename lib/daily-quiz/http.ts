import "server-only";

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import { getGameBySlugOrId } from "@/lib/db/games";
import type { Game } from "@/lib/types/Game";
import { DailyQuizError } from "./service";

/** Outils communs des routes REST du quiz du jour (site et application). */

export async function sessionUserId(): Promise<string | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
}

export function readLang(request: Request): Locale {
  const lang = new URL(request.url).searchParams.get("lang");
  return (locales as readonly string[]).includes(lang ?? "") ? (lang as Locale) : defaultLocale;
}

/** Le jeu, s'il existe et a le quiz activé. */
export async function quizGame(slugOrId: string): Promise<Game> {
  const game = await getGameBySlugOrId(slugOrId);
  if (!game || !game.features?.quizz) throw new DailyQuizError("Jeu introuvable", 404, "game-not-found");
  return game;
}

export function errorResponse(error: unknown, context: string) {
  if (error instanceof DailyQuizError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error(`Quiz du jour : ${context}`, error);
  return NextResponse.json({ error: "Erreur du quiz du jour" }, { status: 500 });
}

export function unauthorized() {
  return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
}

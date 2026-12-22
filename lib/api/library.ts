import "server-only";

import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { isAdminSession } from "@/lib/admin/second-factor";
import { LibraryError, viewerFor } from "@/lib/db/library-resources";
import type { ResourceViewer } from "@/lib/library/model";

/** La session de la requête, et ce qu'elle a le droit de voir dans la librairie. */
export async function librarySession(shareKey?: string | null): Promise<{
  userId?: string;
  moderator: boolean;
  viewer: ResourceViewer;
}> {
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id;
  const moderator = await isAdminSession(session);
  const viewer = await viewerFor(userId, moderator);
  return { ...(userId ? { userId } : {}), moderator, viewer: { ...viewer, ...(shareKey ? { shareKey } : {}) } };
}

/** La clé `?k=` d'un lien de partage, telle que la requête la porte. */
export function shareKeyOf(request: { nextUrl: URL }): string | undefined {
  const key = request.nextUrl.searchParams.get("k")?.trim();
  return key && /^[a-f0-9]{32}$/.test(key) ? key : undefined;
}

export function unauthenticated() {
  return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
}

export function invalid(issues: { message: string }[]) {
  return NextResponse.json({ error: issues[0]?.message ?? "Données invalides" }, { status: 400 });
}

/** Un refus de la librairie rendu avec son statut ; toute autre erreur est une 500 journalisée. */
export function libraryErrorResponse(error: unknown, context: string): NextResponse {
  if (error instanceof LibraryError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(context, error);
  return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
}

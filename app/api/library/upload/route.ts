import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";

import { quotaState } from "@/lib/db/library-resources";
import { librarySession, unauthenticated } from "@/lib/api/library";
import { ALLOWED_CONTENT_TYPES, blobFolderFor, quotaFor } from "@/lib/library/model";
import { plansForUserId } from "@/lib/subscriptions/access";

/**
 * Le jeton d'un dépôt direct depuis le navigateur vers le stockage.
 *
 * Un PDF de scénario dépasse vite les 4,5 Mo qu'une fonction Vercel accepte
 * en corps de requête : le fichier part donc du navigateur, avec un jeton qui
 * ne vaut que pour le dossier du compte, les formats acceptés et l'espace qui
 * lui reste. Le rattachement à la ressource (`POST …/files`) revérifie tout
 * sur le blob lui-même.
 *
 * Pas de `onUploadCompleted` : aucun rappel non authentifié de Vercel Blob
 * n'atterrit ici, d'où le contrôle de session en tête.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const { userId } = await librarySession();
  if (!userId) return unauthenticated();

  try {
    const body = (await request.json()) as HandleUploadBody;
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const segments = pathname.split("/");
        const traverses = segments.some((segment) => segment === "" || segment === "." || segment === "..");
        if (!pathname.startsWith(blobFolderFor(userId)) || traverses || segments.length !== 3) {
          throw new Error("Chemin de dépôt refusé");
        }
        const { allowed } = await quotaState(userId, quotaFor(await plansForUserId(userId)), { strict: true });
        if (allowed <= 0) throw new Error("Espace de stockage plein");
        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: allowed,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Dépôt refusé" }, { status: 400 });
  }
}

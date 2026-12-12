import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";
import { sessionUserId, unauthorized } from "@/lib/api/sheet-errors";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { IMPORT_CONTENT_TYPES, MAX_IMPORT_BYTES, importFolderFor } from "@/lib/sheets/import-upload";

/**
 * Le jeton d'un dépôt direct depuis le navigateur pour l'import par IA d'une
 * fiche ou d'un modèle (photo ou PDF). Passer par la fonction renvoyait une 413
 * au-delà de 4,5 Mo. Le jeton ne vaut que pour le dossier d'import du compte,
 * les formats lus par l'IA et 12 Mo ; la route d'import revérifie tout sur le
 * blob lui-même, puis l'efface.
 *
 * Pas de `onUploadCompleted` : aucun rappel non authentifié de Vercel Blob
 * n'atterrit ici, d'où le contrôle de session en tête.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const userId = await sessionUserId();
  if (!userId) return unauthorized();

  try {
    const body = (await request.json()) as HandleUploadBody;
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const segments = pathname.split("/");
        const traverses = segments.some((segment) => segment === "" || segment === "." || segment === "..");
        if (!pathname.startsWith(importFolderFor(userId)) || traverses || segments.length !== 3) {
          throw new Error("Chemin de dépôt refusé");
        }
        if (!(await userHasEntitlement(userId, "sub:sheet-import"))) {
          throw new Error("L'import par IA est réservé à Joutes Expert.");
        }
        return {
          allowedContentTypes: [...IMPORT_CONTENT_TYPES],
          maximumSizeInBytes: MAX_IMPORT_BYTES,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Dépôt refusé" }, { status: 400 });
  }
}

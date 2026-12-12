import { NextResponse } from "next/server";
import { z } from "zod";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { RATE_LIMITS, rateLimitResponse } from "@/lib/net/rate-limit";
import { del, head } from "@vercel/blob";
import { MAX_IMPORT_FILES, SheetImportError, type ImportFile } from "@/lib/sheets/ai-import";
import { IMPORT_CONTENT_TYPES, MAX_IMPORT_BYTES, importFolderFor } from "@/lib/sheets/import-upload";

/** Les adresses des fichiers déposés dans le stockage par le navigateur (`/api/sheet-import/upload`). */
export const importFilesSchema = z.array(z.object({ url: z.string().url().max(500) })).min(1).max(MAX_IMPORT_FILES);

/** L'import par IA est réservé à Joutes Expert, et plafonné par jour. Rend la réponse de refus, ou rien. */
export async function importGate(request: Request, userId: string): Promise<NextResponse | null> {
  if (!(await userHasEntitlement(userId, "sub:sheet-import"))) {
    return NextResponse.json({ error: "L'import par IA est réservé à Joutes Expert.", code: "expert" }, { status: 403 });
  }
  const limited = await rateLimitResponse(request, RATE_LIMITS.sheetImportDaily, `user:${userId}`);
  if (!limited) return null;
  // Le corps générique (`{ error: { message } }`) s'afficherait « [object Object] » : les routes des fiches rendent une phrase.
  return NextResponse.json(
    { error: "Vous avez atteint la limite d'imports par IA pour aujourd'hui. Réessayez demain.", code: "rate_limited" },
    { status: 429, headers: { "Retry-After": limited.headers.get("Retry-After") ?? "86400" } },
  );
}

/** Le format réel d'un fichier, lu dans ses premiers octets : le type annoncé vient du navigateur. */
function sniff(bytes: Uint8Array): (typeof IMPORT_CONTENT_TYPES)[number] | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

/**
 * Relit les fichiers déposés pour un import et les rend en URL data:, pour l'IA.
 * Chaque adresse doit être dans le dossier d'import du compte : elle vient du navigateur.
 */
export async function loadImportFiles(urls: string[], userId: string): Promise<ImportFile[]> {
  const blobs = await Promise.all(
    urls.map(async (url) => {
      try {
        return await head(url);
      } catch {
        throw new SheetImportError("Fichier introuvable : déposez-le à nouveau.", 404);
      }
    }),
  );
  if (blobs.some((blob) => !blob.pathname.startsWith(importFolderFor(userId)))) {
    throw new SheetImportError("Ce fichier n'appartient pas à votre compte.", 403);
  }
  if (blobs.reduce((sum, blob) => sum + blob.size, 0) > MAX_IMPORT_BYTES) {
    throw new SheetImportError("Les fichiers sont trop volumineux (12 Mo au plus).", 413);
  }
  return Promise.all(
    blobs.map(async (blob) => {
      const response = await fetch(blob.url, { cache: "no-store" });
      if (!response.ok) throw new SheetImportError("Fichier illisible : déposez-le à nouveau.", 502);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const type = sniff(bytes);
      if (!type) throw new SheetImportError("Formats acceptés : JPG, PNG, WebP ou PDF.");
      return { dataUrl: `data:${type};base64,${Buffer.from(bytes).toString("base64")}` };
    }),
  );
}

/** Les fichiers d'un import ne servent qu'une fois : effacés après lecture, réussie ou non. */
export async function deleteImportFiles(urls: string[], userId: string): Promise<void> {
  const own = urls.filter((url) => {
    try {
      return new URL(url).pathname.slice(1).startsWith(importFolderFor(userId));
    } catch {
      return false;
    }
  });
  if (!own.length) return;
  await del(own).catch((error) => console.error("Effacement des fichiers d'import en échec", error));
}

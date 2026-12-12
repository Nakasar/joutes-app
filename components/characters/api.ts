"use client";

import { upload } from "@vercel/blob/client";
import { MAX_IMPORT_BYTES, importFileName, importFolderFor } from "@/lib/sheets/import-upload";

/** Un appel aux routes des fiches : la langue suit (libellés des modèles officiels), l'erreur remonte en message. */
export async function sheetFetch<T = unknown>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const locale = typeof document !== "undefined" ? document.documentElement.lang || "fr" : "fr";
  const response = await fetch(url, {
    ...rest,
    headers: { "x-joutes-locale": locale, ...(json !== undefined ? { "content-type": "application/json" } : {}), ...rest.headers },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const raw = (data as { error?: string | { message?: string } }).error;
    const message = typeof raw === "string" ? raw : (raw?.message ?? `Erreur ${response.status}`);
    const error = new Error(message) as Error & { status?: number; data?: unknown };
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data as T;
}

export async function uploadSheetImage(file: File): Promise<{ url: string; name: string }> {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch("/api/characters/images", { method: "POST", body: form });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string }).error ?? "Dépôt en échec");
  return data as { url: string; name: string };
}

/**
 * Dépose les fichiers d'un import par IA directement dans le stockage et rend
 * leurs adresses : une photo de téléphone dépasse vite ce qu'une requête vers le
 * serveur accepte (413). La route d'import les relit puis les efface.
 */
export async function uploadImportFiles(userId: string, files: File[]): Promise<{ url: string }[]> {
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_IMPORT_BYTES) {
    throw new Error("Les fichiers sont trop volumineux (12 Mo au plus).");
  }
  return Promise.all(
    files.map(async (file) => {
      const blob = await upload(`${importFolderFor(userId)}${importFileName(file.name)}`, file, {
        access: "public",
        handleUploadUrl: "/api/sheet-import/upload",
        contentType: file.type || undefined,
      });
      return { url: blob.url };
    }),
  );
}

export const FIELD_COLOR_CLASSES: Record<string, { bar: string; dot: string; text: string }> = {
  green: { bar: "bg-emerald-500", dot: "border-emerald-500 bg-emerald-500", text: "text-emerald-400" },
  red: { bar: "bg-red-500", dot: "border-red-500 bg-red-500", text: "text-red-400" },
  amber: { bar: "bg-amber-500", dot: "border-amber-500 bg-amber-500", text: "text-amber-400" },
  violet: { bar: "bg-violet-500", dot: "border-violet-400 bg-violet-400", text: "text-violet-300" },
  cyan: { bar: "bg-cyan-500", dot: "border-primary bg-primary", text: "text-primary" },
  slate: { bar: "bg-slate-400", dot: "border-slate-400 bg-slate-400", text: "text-slate-300" },
};

export function colorClasses(color: string | undefined, fallback = "cyan") {
  return FIELD_COLOR_CLASSES[color ?? fallback] ?? FIELD_COLOR_CLASSES[fallback];
}

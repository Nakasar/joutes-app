/**
 * Le dépôt des fichiers de l'import par IA, lu par le navigateur et par le serveur.
 *
 * Une photo de téléphone ou un PDF dépasse vite les 4,5 Mo qu'une fonction
 * Vercel accepte en corps de requête (erreur 413) : les fichiers partent donc du
 * navigateur vers le stockage, dans un dossier propre au compte, et la route
 * d'import ne reçoit que leurs adresses. Elle les relit, puis les efface.
 */

export const IMPORT_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
/** Par fichier, et pour l'ensemble d'un import. */
export const MAX_IMPORT_BYTES = 12 * 1024 * 1024;

export function importFolderFor(userId: string): string {
  return `sheet-imports/${userId}/`;
}

/** Un nom de fichier sans chemin ni caractère exotique, pour l'adresse du blob. */
export function importFileName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(-80);
  return cleaned || "fiche";
}

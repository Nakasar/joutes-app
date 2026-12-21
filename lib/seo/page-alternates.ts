import { getLocale } from "next-intl/server";
import { localizedAlternates } from "@/lib/seo/alternates.ts";

/**
 * Les balises canoniques d'une page publique, dans la langue affichée.
 *
 * À poser dans le `generateMetadata` de toute page qu'un moteur peut indexer.
 * Pas dans le layout : `alternates` s'hérite, et une page qui l'oublierait se
 * déclarerait copie de l'accueil. Une page privée n'en a pas besoin.
 */
export async function pageAlternates(path: string) {
  return localizedAlternates(path, await getLocale());
}

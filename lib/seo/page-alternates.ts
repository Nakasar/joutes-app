import { getLocale } from "next-intl/server";
import { localizedAlternates } from "@/lib/seo/alternates.ts";

/**
 * Les balises canoniques d'une page publique, dans la langue affichée.
 *
 * À poser dans le `generateMetadata` de toute page qu'un moteur peut indexer.
 * Pas dans le layout : `alternates` s'hérite, et une page qui l'oublierait se
 * déclarerait copie de l'accueil. Une page privée n'en a pas besoin.
 */
export async function pageAlternates(path: string, translated?: readonly string[]) {
  return localizedAlternates(path, await getLocale(), translated);
}

/** L'adresse d'une page d'une liste : la première n'a pas de paramètre, les suivantes sont des pages à part entière. */
export function pagedPath(path: string, page: string | string[] | undefined): string {
  const number = Number(Array.isArray(page) ? page[0] : page);
  return Number.isInteger(number) && number > 1 ? `${path}?page=${number}` : path;
}

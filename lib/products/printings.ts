/**
 * Les autres impressions d'un ouvrage, vues depuis l'une d'elles : les
 * **versions** sont dans la même langue (le collector du livre standard, et
 * inversement), les **traductions** dans une autre. Sans langue connue, une
 * impression compte comme une version : rien ne dit qu'elle est traduite.
 */
export function splitPrintings<T extends { lang?: string }>(
  printings: T[],
  lang: string | undefined
): { versions: T[]; translations: T[] } {
  const same = (other: T) => !other.lang || !lang || other.lang.toUpperCase() === lang.toUpperCase();
  return {
    versions: printings.filter(same),
    translations: printings.filter((other) => !same(other)),
  };
}

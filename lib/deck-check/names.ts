/**
 * Comparer deux noms de carte lus à des endroits différents : une liste tapée
 * ou photographiée d'un côté, le bandeau imprimé d'une carte de l'autre.
 *
 * Les deux ne s'écrivent jamais tout à fait pareil : accents oubliés,
 * apostrophes typographiques, sous-titre séparé par une virgule, un tiret ou
 * une barre selon le site qui a exporté la liste. On ramène tout à une forme
 * commune, minuscule, sans accents ni ponctuation, avant de comparer.
 */

/** La forme commune d'un nom : minuscules, sans accents, mots séparés par une espace. */
export function normalizeCardName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    // « Boba Fett's Rancor » et « Boba Fett’s Rancor » : l'apostrophe colle
    // les deux morceaux d'un mot, elle ne les sépare pas.
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Le nom sans son sous-titre : « Luke Skywalker, Faithful Friend » donne
 * « Luke Skywalker ». Sur une carte étalée, le sous-titre est souvent trop petit
 * pour être lu ; le titre seul doit pouvoir la désigner.
 */
export function cardTitleOf(name: string): string {
  const cut = name.split(/\s*(?:,|\s-\s|\s–\s|\s—\s|\|)\s*/)[0];
  return cut?.trim() ?? name.trim();
}

/** Distance d'édition entre deux chaînes (insertion, suppression, substitution). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current.push(Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost));
    }
    previous = current;
  }
  return previous[b.length];
}

/** Ressemblance de deux noms déjà normalisés, de 0 (rien en commun) à 1 (identiques). */
export function nameSimilarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return 1 - editDistance(a, b) / longest;
}

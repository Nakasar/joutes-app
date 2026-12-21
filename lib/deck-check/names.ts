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
/**
 * Distance d'édition (Levenshtein). Avec `max`, s'arrête dès qu'elle le
 * dépasse forcément et rend alors `max + 1` : comparer un titre à tout un
 * catalogue n'a besoin de savoir que si deux noms sont assez proches.
 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > max) return max + 1;

  let previous = new Uint16Array(b.length + 1);
  let current = new Uint16Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) previous[j] = j;
  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      current[j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return max + 1;
    [previous, current] = [current, previous];
  }
  return previous[b.length];
}

/**
 * Ressemblance de deux noms déjà normalisés, de 0 (rien en commun) à 1
 * (identiques). Avec `atLeast`, rend 0 dès qu'elle ne peut plus l'atteindre.
 */
export function nameSimilarity(a: string, b: string, atLeast = 0): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  const max = Math.floor(longest * (1 - atLeast));
  const distance = editDistance(a, b, max);
  return distance > max ? 0 : 1 - distance / longest;
}

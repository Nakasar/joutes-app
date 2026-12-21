import { KEYWORD_GLOSSARY_FIELD, RULES_TERM_GLOSSARY_FIELD, type CardGlossaryEntry } from "@/lib/cards/translations";

/**
 * Le vocabulaire imposé à une traduction par IA (quiz du jour, rulings
 * convertis) : les mots-clés, types, domaines et termes de règles d'un jeu
 * dans les deux langues, pour que l'IA écrive « Épuiser » et non « Fatiguer »,
 * « Agonie » et non « Glas ».
 *
 * Le glossaire d'un jeu est rangé par terme anglais (`en` → traduction) : une
 * traduction entre deux autres langues passe par l'anglais (`fr` → `en` → `de`).
 */

const RULES_GLOSSARY_FIELD = RULES_TERM_GLOSSARY_FIELD;

/** Un terme anglais et sa traduction officielle, venus d'ailleurs que du glossaire (règles importées). */
export type VocabularySeed = { en: string; value: string };

export type VocabularyPair = {
  /** Le terme dans la langue d'origine. */
  from: string;
  /** Le terme à employer dans la langue cible. */
  to: string;
  /** `keyword`, `rulesTerm` ou l'attribut de carte (`type`, `domain`…). */
  field: string;
};

/** Un glossaire d'une langue : terme anglais → traduction, par catégorie. */
type Side = Map<string, Map<string, string>>;

function side(entries: readonly CardGlossaryEntry[], seeds: readonly VocabularySeed[]): Side {
  const result: Side = new Map();
  const put = (field: string, en: string, value: string) => {
    const term = en.trim();
    const translated = value.trim();
    if (!term || !translated) return;
    if (!result.has(field)) result.set(field, new Map());
    result.get(field)!.set(term, translated);
  };
  // Les règles importées d'abord : ce qu'un admin a saisi au glossaire les remplace.
  for (const seed of seeds) put(RULES_GLOSSARY_FIELD, seed.en, seed.value);
  for (const entry of entries) put(entry.field, entry.en, entry.value);
  return result;
}

/** L'ordre des catégories dans la liste : mots-clés, termes de règles, puis attributs. */
function fieldRank(field: string): number {
  if (field === KEYWORD_GLOSSARY_FIELD) return 0;
  if (field === RULES_GLOSSARY_FIELD) return 1;
  return 2;
}

/**
 * Les paires de termes « langue d'origine → langue cible ».
 *
 * `glossaries` donne, par langue autre que l'anglais, les entrées du glossaire
 * du jeu ; `seeds` les termes tirés des règles officielles importées. Un terme
 * absent d'une des deux langues n'est pas proposé : mieux vaut laisser l'IA
 * chercher que lui souffler un mot anglais au milieu d'une phrase allemande.
 * Un terme identique des deux côtés est gardé (« Tank » → « Tank ») : il dit à
 * l'IA de ne pas le traduire.
 */
export function vocabularyPairs(
  source: string,
  target: string,
  glossaries: Partial<Record<string, readonly CardGlossaryEntry[]>>,
  seeds: Partial<Record<string, readonly VocabularySeed[]>> = {}
): VocabularyPair[] {
  if (source === target) return [];
  const sides = new Map<string, Side>();
  const sideOf = (lang: string) => {
    if (!sides.has(lang)) sides.set(lang, side(glossaries[lang] ?? [], seeds[lang] ?? []));
    return sides.get(lang)!;
  };
  // L'anglais est le pivot : chaque terme se traduit par lui-même.
  const termIn = (lang: string, field: string, en: string): string | undefined =>
    lang === "en" ? en : sideOf(lang).get(field)?.get(en);

  // Les termes connus : ceux de la langue qui n'est pas l'anglais, ou des deux.
  const known = new Map<string, Set<string>>();
  for (const lang of [source, target]) {
    if (lang === "en") continue;
    for (const [field, terms] of sideOf(lang)) {
      if (!known.has(field)) known.set(field, new Set());
      for (const en of terms.keys()) known.get(field)!.add(en);
    }
  }

  const pairs: VocabularyPair[] = [];
  const seen = new Set<string>();
  const fields = [...known.keys()].sort((a, b) => fieldRank(a) - fieldRank(b) || a.localeCompare(b));
  for (const field of fields) {
    for (const en of [...known.get(field)!].sort((a, b) => a.localeCompare(b))) {
      const from = termIn(source, field, en);
      const to = termIn(target, field, en);
      if (!from || !to) continue;
      // Un même mot sous deux attributs (`type` et `types`) n'est listé qu'une fois.
      const key = `${from.toLowerCase()}\u0000${to.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ from, to, field });
    }
  }
  return pairs;
}

/** Au-delà, la liste coûte plus qu'elle ne rapporte : les mots-clés et termes de règles passent d'abord. */
export const MAX_VOCABULARY_PAIRS = 400;

/**
 * Le paragraphe à joindre à la consigne de traduction, ou une chaîne vide.
 * `languages` nomme les deux langues (« Français », « English »).
 */
export function vocabularyInstructions(pairs: readonly VocabularyPair[], languages: { source: string; target: string }): string {
  if (pairs.length === 0) return "";
  const lines = pairs.slice(0, MAX_VOCABULARY_PAIRS).map((pair) => `${pair.from} => ${pair.to}`);
  return [
    `Official game vocabulary (${languages.source} => ${languages.target}). These are the printed names of keywords, card types, domains and rules terms in each language. Whenever the source uses one of these terms or one of its forms (plural, conjugated verb, past participle, noun or adjective of the same term), use the given target term with the matching grammar, never a synonym or a literal translation. A term given unchanged must stay unchanged. Keywords keep their bracket notation and their value ("[Assault 2]").`,
    ...lines,
  ].join("\n");
}

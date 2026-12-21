/**
 * Le cœur du deck check : rattacher les noms de la liste et les titres lus sur
 * la table à des cartes du catalogue, puis compter les écarts.
 *
 * Module pur : le catalogue arrive déjà réduit à ses noms (`catalog.ts`), la
 * lecture des photos à une liste de titres (`vision.ts`). Tout se teste sans
 * base ni modèle.
 */

import { cardTitleOf, nameSimilarity, normalizeCardName } from "./names";
import type { DeckCheckListLine } from "./list";

/**
 * Une carte du catalogue telle que le deck check la voit : une clé, un nom à
 * afficher, et tous les noms sous lesquels elle peut se présenter (anglais,
 * traductions, nom imprimé dans la langue du catalogue). Les rééditions d'une
 * même carte partagent sa clé.
 */
export type DeckCheckIdentity = {
  key: string;
  name: string;
  aliases: string[];
};

/** Une carte vue sur une photo des cartes étalées : une entrée par carte physique. */
export type DeckCheckSeenCard = {
  /** Le titre tel que lu, dans la langue de la carte. */
  title: string;
  subtitle?: string | null;
  /** Photo d'origine, à partir de 1. */
  photo: number;
  /** Colonne dans la photo, à partir de 1, si le modèle l'a donnée. */
  column?: number | null;
  /** Faux quand le titre est en partie caché ou flou : il ne se rattache pas tout seul. */
  legible: boolean;
  /** La carte choisie par l'arbitre pour cette lecture, qui remplace le rattachement. */
  forcedKey?: string | null;
};

export type DeckCheckRow = {
  key: string;
  name: string;
  listed: number;
  seen: number;
  status: "ok" | "missing" | "extra";
};

export type DeckCheckDoubt = {
  /** Position de la carte dans la liste des cartes vues, pour la corriger. */
  index: number;
  read: string;
  photo: number;
  column?: number | null;
  candidates: { key: string; name: string }[];
};

export type DeckCheckResult = {
  rows: DeckCheckRow[];
  doubts: DeckCheckDoubt[];
  /** Cartes rattachées sous un autre nom que celui de la liste (autre langue, sous-titre…). */
  renamed: { read: string; name: string }[];
  /** Noms de la liste que le catalogue ne connaît pas : comparés tels quels. */
  unknownListNames: string[];
  listedTotal: number;
  seenTotal: number;
  missing: number;
  extra: number;
  conform: boolean;
};

type Index = {
  identities: Map<string, DeckCheckIdentity>;
  full: Map<string, Set<string>>;
  short: Map<string, Set<string>>;
};

function addTo(map: Map<string, Set<string>>, alias: string, key: string) {
  if (!alias) return;
  const set = map.get(alias) ?? new Set<string>();
  set.add(key);
  map.set(alias, set);
}

function addIdentity(index: Index, identity: DeckCheckIdentity) {
  const existing = index.identities.get(identity.key);
  if (existing) {
    existing.aliases.push(...identity.aliases);
  } else {
    index.identities.set(identity.key, { ...identity, aliases: [...identity.aliases] });
  }
  for (const alias of [identity.name, ...identity.aliases]) {
    addTo(index.full, normalizeCardName(alias), identity.key);
    addTo(index.short, normalizeCardName(cardTitleOf(alias)), identity.key);
  }
}

export function buildDeckCheckIndex(identities: DeckCheckIdentity[]): Index {
  const index: Index = { identities: new Map(), full: new Map(), short: new Map() };
  for (const identity of identities) addIdentity(index, identity);
  return index;
}

/** Clé d'une ligne de la liste qui ne désigne pas une seule carte du catalogue. */
const LIST_KEY = "list:";

type Resolution = { key: string; fuzzy: boolean } | { candidates: string[] } | null;

function bestFuzzy(
  map: Map<string, Set<string>>,
  query: string,
  threshold: number,
  allow?: Set<string>
): string[] {
  let best = threshold;
  let keys: string[] = [];
  for (const [alias, set] of map) {
    const candidates = allow ? [...set].filter((k) => allow.has(k)) : [...set];
    if (!candidates.length) continue;
    // Une longueur trop différente ne peut pas atteindre le seuil : inutile de calculer.
    if (Math.abs(alias.length - query.length) > query.length * (1 - threshold) + 1) continue;
    const score = nameSimilarity(alias, query, best);
    if (score > best) {
      best = score;
      keys = candidates;
    } else if (score === best && score > threshold) {
      keys = [...new Set([...keys, ...candidates])];
    }
  }
  return keys;
}

/**
 * Rattache un nom à une carte. Ordre de confiance : nom complet exact, titre
 * exact (sous-titre illisible ou absent), puis ressemblance — d'abord parmi
 * les cartes de la liste, plus tolérante, ensuite dans tout le catalogue.
 */
function resolve(index: Index, text: string, preferred: Set<string>): Resolution {
  const query = normalizeCardName(text);
  if (!query) return null;

  const pick = (keys: Set<string> | string[] | undefined, fuzzy: boolean): Resolution => {
    const list = keys ? [...keys] : [];
    if (!list.length) return null;
    if (list.length === 1) return { key: list[0], fuzzy };
    const inList = list.filter((k) => preferred.has(k));
    if (inList.length === 1) return { key: inList[0], fuzzy };
    return { candidates: inList.length ? inList : list };
  };

  // Lu en entier mais rattaché à une carte absente de la liste, alors qu'une
  // ligne de la liste ne nomme que ce titre (sans sous-titre, donc sans carte
  // précise) : c'est elle. Une ligne qui nomme une autre carte complète ne
  // compte pas : « Mace Windu, Party Crasher » sur la table n'est pas le
  // « Mace Windu, Vaapad Form Master » de la liste.
  const exact = pick(index.full.get(query), false);
  if (exact && "key" in exact && !preferred.has(exact.key)) {
    const byTitle = [...(index.short.get(normalizeCardName(cardTitleOf(text))) ?? [])].filter(
      (k) => preferred.has(k) && k.startsWith(LIST_KEY)
    );
    if (byTitle.length === 1) return { key: byTitle[0], fuzzy: false };
  }

  return (
    exact ??
    pick(index.short.get(query), false) ??
    pick(bestFuzzy(index.full, query, 0.8, preferred), true) ??
    pick(bestFuzzy(index.short, query, 0.85, preferred), true) ??
    pick(bestFuzzy(index.full, query, 0.9), true)
  );
}

/** Les cartes de la liste dont un nom commence par ce qui a pu être lu. */
function prefixCandidates(index: Index, partial: string, preferred: Set<string>): string[] {
  const query = normalizeCardName(partial.replace(/[.…]+\s*$/, ""));
  if (query.length < 2) return [...preferred];
  const found = new Set<string>();
  for (const map of [index.full, index.short]) {
    for (const [alias, keys] of map) {
      if (!alias.startsWith(query)) continue;
      for (const key of keys) if (preferred.has(key)) found.add(key);
    }
  }
  return found.size ? [...found] : [...preferred];
}

function readOf(card: DeckCheckSeenCard): string {
  return card.subtitle ? `${card.title}, ${card.subtitle}` : card.title;
}

export function compareDeckCheck(
  identities: DeckCheckIdentity[],
  list: DeckCheckListLine[],
  seen: DeckCheckSeenCard[]
): DeckCheckResult {
  const index = buildDeckCheckIndex(identities);
  const listedCount = new Map<string, number>();
  const listedName = new Map<string, string>();
  const unknownListNames: string[] = [];

  // La liste d'abord. Un nom inconnu du catalogue devient sa propre carte :
  // la table peut toujours le confirmer en le lisant à l'identique.
  for (const line of list) {
    const resolution = resolve(index, line.name, new Set());
    let key: string;
    if (resolution && "key" in resolution) {
      key = resolution.key;
    } else if (resolution && resolution.candidates.length) {
      // Plusieurs cartes portent ce nom (titre sans sous-titre) : la ligne
      // devient sa propre carte, que la table confirmera par son titre.
      key = `${LIST_KEY}${normalizeCardName(line.name)}`;
    } else {
      key = `${LIST_KEY}${normalizeCardName(line.name)}`;
      unknownListNames.push(line.name);
    }
    // Le nom de la liste devient un nom de plus de la carte : sur la table, il
    // se lira peut-être exactement ainsi.
    addIdentity(index, { key, name: index.identities.get(key)?.name ?? line.name, aliases: [line.name] });
    listedCount.set(key, (listedCount.get(key) ?? 0) + line.quantity);
    if (!listedName.has(key)) listedName.set(key, line.name);
  }

  const preferred = new Set(listedCount.keys());
  const seenCount = new Map<string, number>();
  const doubts: (Omit<DeckCheckDoubt, "candidates"> & { candidates: string[] })[] = [];
  const renamed = new Map<string, { read: string; name: string }>();
  const ambiguous: { index: number; card: DeckCheckSeenCard; candidates: string[] }[] = [];

  const count = (key: string, card: DeckCheckSeenCard) => {
    seenCount.set(key, (seenCount.get(key) ?? 0) + 1);
    const name = listedName.get(key) ?? index.identities.get(key)?.name ?? key;
    const read = readOf(card);
    if (normalizeCardName(read) !== normalizeCardName(name) && normalizeCardName(card.title) !== normalizeCardName(cardTitleOf(name))) {
      renamed.set(`${normalizeCardName(read)}|${key}`, { read, name });
    }
  };

  seen.forEach((card, i) => {
    if (card.forcedKey) {
      if (!index.identities.has(card.forcedKey) && !preferred.has(card.forcedKey)) return;
      seenCount.set(card.forcedKey, (seenCount.get(card.forcedKey) ?? 0) + 1);
      return;
    }
    if (!card.legible) {
      doubts.push({ index: i, read: card.title, photo: card.photo, column: card.column, candidates: [] });
      return;
    }
    const resolution = resolve(index, readOf(card), preferred) ?? resolve(index, card.title, preferred);
    if (resolution && "key" in resolution) {
      count(resolution.key, card);
    } else if (resolution) {
      ambiguous.push({ index: i, card, candidates: resolution.candidates });
    } else {
      doubts.push({ index: i, read: readOf(card), photo: card.photo, column: card.column, candidates: [] });
    }
  });

  // Un titre seul partagé par deux cartes de la liste (même nom, sous-titres
  // différents) va à celle qui en manque encore, si une seule en manque.
  for (const { index: i, card, candidates } of ambiguous) {
    const short = candidates.filter((k) => (seenCount.get(k) ?? 0) < (listedCount.get(k) ?? 0));
    if (short.length === 1) {
      count(short[0], card);
    } else {
      doubts.push({ index: i, read: readOf(card), photo: card.photo, column: card.column, candidates });
    }
  }

  const nameOf = (key: string) => listedName.get(key) ?? index.identities.get(key)?.name ?? key;
  for (const doubt of doubts) {
    if (!doubt.candidates.length) {
      doubt.candidates = prefixCandidates(index, doubt.read, preferred);
    }
  }

  const keys = [...new Set([...listedCount.keys(), ...seenCount.keys()])];
  const rows: DeckCheckRow[] = keys.map((key) => {
    const listed = listedCount.get(key) ?? 0;
    const seenN = seenCount.get(key) ?? 0;
    return {
      key,
      name: nameOf(key),
      listed,
      seen: seenN,
      status: seenN === listed ? "ok" : seenN < listed ? "missing" : "extra",
    };
  });

  const missing = rows.reduce((sum, r) => sum + Math.max(0, r.listed - r.seen), 0);
  const extra = rows.reduce((sum, r) => sum + Math.max(0, r.seen - r.listed), 0);

  return {
    rows,
    doubts: doubts
      .sort((a, b) => a.index - b.index)
      .map((d) => ({
        ...d,
        candidates: d.candidates
          .map((key) => ({ key, name: nameOf(key) }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      })),
    renamed: [...renamed.values()],
    unknownListNames,
    listedTotal: [...listedCount.values()].reduce((a, b) => a + b, 0),
    seenTotal: seen.length,
    missing,
    extra,
    conform: missing === 0 && extra === 0 && doubts.length === 0,
  };
}

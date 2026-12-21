/**
 * Lire une liste de deck tapée ou collée, quel que soit le site qui l'a
 * exportée, pour en tirer ce que le deck check compare : des noms et des
 * quantités.
 *
 * Les sections (Leader, Base, Legend, Sideboard…) sont gardées pour
 * l'affichage, mais le contrôle compte les cartes toutes sections confondues :
 * sur la table, l'arbitre fait étaler tout ce que le joueur a déclaré.
 */

export type DeckCheckListLine = {
  name: string;
  quantity: number;
  section?: string;
};

// Intitulés de section reconnus, tous jeux confondus. Une ligne qui n'en est
// pas un et ne porte pas de quantité est une carte en un exemplaire.
const SECTION_WORDS = new Set([
  "leader",
  "leaders",
  "base",
  "bases",
  "deck",
  "main",
  "maindeck",
  "main deck",
  "main-deck",
  "sideboard",
  "side",
  "reserve",
  "réserve",
  "legend",
  "legends",
  "légende",
  "légendes",
  "champion",
  "champions",
  "chosen champion",
  "runes",
  "rune pool",
  "battlefield",
  "battlefields",
  "champs de bataille",
  "gigs",
  "units",
  "unités",
  "gear",
  "programs",
  "events",
  "évènements",
  "événements",
  "upgrades",
  "améliorations",
]);

function sectionOf(text: string): string | null {
  const word = text
    .trim()
    .replace(/:$/, "")
    // « Deck (50) », « Sideboard - 10 » : le total de la section n'est pas une carte.
    .replace(/\s*[([]?\s*\d+\s*[)\]]?\s*$/, "")
    .replace(/\s*[-–—]\s*$/, "")
    .trim()
    .toLowerCase();
  return SECTION_WORDS.has(word) ? word : null;
}

/** Sépare une ligne en quantité et nom : « 3 Nom », « 3x Nom », « x3 Nom », « Nom x3 ». */
function quantityAndName(line: string): { quantity: number; name: string } {
  const leading = line.match(/^[-*•]?\s*[xX]?(\d{1,2})\s*[xX]?\s+(.+)$/);
  if (leading) {
    return { quantity: Number.parseInt(leading[1], 10), name: leading[2].trim() };
  }
  const trailing = line.match(/^(.+?)\s+[xX×]\s*(\d{1,2})$/) ?? line.match(/^(.+?)\s+\((\d{1,2})\)$/);
  if (trailing) {
    return { quantity: Number.parseInt(trailing[2], 10), name: trailing[1].trim() };
  }
  return { quantity: 1, name: line.replace(/^[-*•]\s*/, "").trim() };
}

/**
 * Une ligne par carte, sections retenues. Deux lignes d'un même nom dans la
 * même section s'additionnent : chacune garde sa propre quantité.
 */
export function parseDeckCheckList(text: string): DeckCheckListLine[] {
  const lines: DeckCheckListLine[] = [];
  let section: string | undefined;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("//") || line.startsWith("#")) continue;

    const header = sectionOf(line);
    if (header) {
      section = header;
      continue;
    }

    // « Leader : Luke Skywalker » : l'intitulé et la carte sur la même ligne.
    const inline = line.match(/^([^:]+):\s*(.+)$/);
    let content = line;
    let lineSection = section;
    if (inline) {
      const inlineSection = sectionOf(inline[1]);
      if (inlineSection) {
        lineSection = inlineSection;
        content = inline[2];
      }
    }

    const { quantity, name } = quantityAndName(content);
    if (!name || quantity <= 0) continue;

    const existing = lines.find((l) => l.name === name && l.section === lineSection);
    if (existing) {
      existing.quantity += quantity;
    } else {
      lines.push({ name, quantity, ...(lineSection ? { section: lineSection } : {}) });
    }
  }

  return lines;
}

/** La liste remise en texte, une carte par ligne, section par section. */
export function stringifyDeckCheckList(lines: DeckCheckListLine[]): string {
  const out: string[] = [];
  let section: string | undefined;
  for (const line of lines) {
    if (line.section !== section) {
      if (out.length) out.push("");
      if (line.section) out.push(`${line.section.charAt(0).toUpperCase()}${line.section.slice(1)}:`);
      section = line.section;
    }
    out.push(`${line.quantity} ${line.name}`);
  }
  return out.join("\n");
}

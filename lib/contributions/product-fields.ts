/**
 * Les champs qu'un joueur peut corriger sur une fiche de produit, et la
 * conversion entre leur saisie et leur valeur stockée.
 *
 * Module pur : le formulaire de proposition (navigateur) et le serveur s'en
 * servent tous deux. Les champs de base (nom, type, gamme, image) ont leur
 * propre saisie ; ceux-ci sont des attributs.
 *
 * La liste part des attributs utiles au profil du jeu (livres ou figurines),
 * puis ajoute ceux que la fiche porte déjà et ceux que le jeu emploie : tout
 * ce qui est affiché peut être corrigé, sans figer une liste par jeu.
 */

import type { FieldValue, ProductSnapshot } from "./proposals.ts";

export type ProposalFieldType = "string" | "number" | "boolean" | "list" | "text";

export type ProposalField = {
  key: string;
  type: ProposalFieldType;
  /** Valeurs déjà employées par le jeu, proposées à la saisie. */
  suggestions?: string[];
  /** Code-barres : saisi en chiffres, montré en police à chasse fixe. */
  barcode?: boolean;
};

type GameAttributeField = { key: string; type: "string" | "number" | "boolean" | "list"; suggestions?: string[] };

const NUMBER_KEYS = new Set(["pages", "playersMin", "playersMax", "sessionsMin", "sessionsMax", "hoursMin", "hoursMax"]);
const LIST_KEYS = new Set(["authors", "themes", "scenarios"]);
const TEXT_KEYS = new Set(["summary", "gmSummary"]);
const BARCODE_KEYS = new Set(["ean", "isbn"]);

/** Ce qui ne se corrige pas par proposition : l'identifiant de titre est une affaire d'admin. */
const HIDDEN_KEYS = new Set(["work"]);

const BOOK_KEYS = [
  "isbn",
  "ean",
  "language",
  "category",
  "publisher",
  "releaseDate",
  "pages",
  "authors",
  "playersMin",
  "playersMax",
  "summary",
];
const MINIATURE_KEYS = ["ean"];

/** Au-delà, les attributs du jeu ne sont plus des champs mais un annuaire. */
const MAX_GAME_FIELDS = 12;

function typeOfValue(value: FieldValue): ProposalFieldType {
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  if (Array.isArray(value)) return "list";
  return "string";
}

function curatedType(key: string): ProposalFieldType {
  if (NUMBER_KEYS.has(key)) return "number";
  if (LIST_KEYS.has(key)) return "list";
  if (TEXT_KEYS.has(key)) return "text";
  return "string";
}

export function proposalFieldsFor(
  profile: "books" | "miniatures",
  gameFields: readonly GameAttributeField[],
  snapshot?: ProductSnapshot
): ProposalField[] {
  const byKey = new Map(gameFields.map((field) => [field.key, field]));
  const fields: ProposalField[] = [];
  const seen = new Set<string>();

  const push = (key: string, type: ProposalFieldType) => {
    if (seen.has(key) || HIDDEN_KEYS.has(key)) return;
    seen.add(key);
    const suggestions = byKey.get(key)?.suggestions;
    fields.push({
      key,
      type,
      ...(suggestions && type !== "text" ? { suggestions } : {}),
      ...(BARCODE_KEYS.has(key) ? { barcode: true } : {}),
    });
  };

  for (const key of profile === "books" ? BOOK_KEYS : MINIATURE_KEYS) {
    push(key, curatedType(key));
  }
  for (const [key, value] of Object.entries(snapshot?.attributes ?? {})) {
    const known = byKey.get(key)?.type;
    push(key, NUMBER_KEYS.has(key) || LIST_KEYS.has(key) || TEXT_KEYS.has(key) ? curatedType(key) : known ?? typeOfValue(value));
  }
  for (const field of gameFields.slice(0, MAX_GAME_FIELDS)) {
    push(field.key, NUMBER_KEYS.has(field.key) || TEXT_KEYS.has(field.key) ? curatedType(field.key) : field.type);
  }
  return fields;
}

/** Une valeur stockée vers sa saisie. */
export function toInput(value: FieldValue | undefined | null): string | boolean {
  if (value === undefined || value === null) return "";
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

/** Une saisie vers la valeur stockée ; `null` pour un champ vidé (ou un nombre illisible). */
export function fromInput(type: ProposalFieldType, raw: string | boolean): FieldValue | null {
  if (type === "boolean") return raw === true || raw === "true" ? true : null;
  const value = String(raw).trim();
  if (!value) return null;
  if (type === "number") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (type === "list") {
    const items = value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return items.length > 0 ? items : null;
  }
  return value;
}

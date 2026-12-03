/**
 * Les propositions de contribution : ce qu'un joueur propose de changer au
 * catalogue, et comment la communauté en décide.
 *
 * Module pur, sans base : les différences champ par champ, le décompte des
 * avis, le barème et le curseur de pagination sont ce qui mérite d'être testé.
 * L'écriture en base est dans `lib/db/contribution-proposals.ts`, l'orchestration
 * (droits, publication, points, notifications) dans `lib/contributions/service.ts`.
 *
 * Les produits (création, correction, couverture, code-barres), les cartes
 * (correction, traduction) et les errata suivent le même cycle.
 */

import { DECISION_THRESHOLD, rankAtLeast, type ContributorRank } from "./reputation.ts";

export const PROPOSAL_KINDS = [
  "product.create",
  "product.edit",
  "product.cover",
  "product.code",
  "card.edit",
  "card.translation",
  "errata",
] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

export function isProposalKind(value: unknown): value is ProposalKind {
  return typeof value === "string" && (PROPOSAL_KINDS as readonly string[]).includes(value);
}

export const PRODUCT_KINDS = ["product.create", "product.edit", "product.cover", "product.code"] as const;
export type ProductProposalKind = (typeof PRODUCT_KINDS)[number];

export function isProductKind(kind: ProposalKind): kind is ProductProposalKind {
  return kind.startsWith("product.");
}

/** Une proposition sur une carte existante : correction ou traduction. */
export function isCardKind(kind: ProposalKind): kind is "card.edit" | "card.translation" {
  return kind === "card.edit" || kind === "card.translation";
}

/** Ce qu'une proposition crée de toutes pièces : pas de colonne « actuellement » dans les différences. */
export function isCreationKind(kind: ProposalKind): boolean {
  return kind === "product.create" || kind === "errata";
}

/** Les points de Réputation versés à la publication. */
export const PROPOSAL_POINTS: Record<ProposalKind, number> = {
  "product.create": 10,
  "product.edit": 3,
  "product.cover": 2,
  "product.code": 2,
  "card.edit": 3,
  "card.translation": 2,
  "errata": 5,
};

export const PROPOSAL_KIND_LABELS_FR: Record<ProposalKind, string> = {
  "product.create": "Nouveau produit",
  "product.edit": "Correction",
  "product.cover": "Couverture",
  "product.code": "Code-barres",
  "card.edit": "Correction de carte",
  "card.translation": "Traduction",
  "errata": "Errata",
};

/**
 * Les filtres des files : un groupe par geste, plutôt qu'un par type technique.
 * « Images » couvre les couvertures, « codes-barres » les EAN et ISBN.
 */
export const PROPOSAL_GROUPS = {
  create: ["product.create"],
  edit: ["product.edit"],
  cover: ["product.cover"],
  code: ["product.code"],
  card: ["card.edit"],
  translation: ["card.translation"],
  errata: ["errata"],
} as const satisfies Record<string, readonly ProposalKind[]>;
export type ProposalGroup = keyof typeof PROPOSAL_GROUPS;

export function isProposalGroup(value: unknown): value is ProposalGroup {
  return typeof value === "string" && Object.hasOwn(PROPOSAL_GROUPS, value);
}

export const PROPOSAL_STATUSES = [
  "pending",
  "changesRequested",
  "published",
  "rejected",
  "reverted",
  "withdrawn",
] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export function isProposalStatus(value: unknown): value is ProposalStatus {
  return typeof value === "string" && (PROPOSAL_STATUSES as readonly string[]).includes(value);
}

/** En attente d'une décision : en relecture, ou renvoyée à son auteur. */
export const OPEN_STATUSES: readonly ProposalStatus[] = ["pending", "changesRequested"];

export const PROPOSAL_STATUS_LABELS_FR: Record<ProposalStatus, string> = {
  pending: "En relecture",
  changesRequested: "À corriger",
  published: "Publiée",
  rejected: "Refusée",
  reverted: "Annulée",
  withdrawn: "Retirée",
};

/** Un refus porte toujours un motif ; « délai dépassé » est le seul que personne ne choisit. */
export const REJECT_REASONS = ["duplicate", "noSource", "wrong", "offTopic", "abuse", "expired"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
export const CHOSEN_REJECT_REASONS = REJECT_REASONS.filter((reason) => reason !== "expired");

export function isRejectReason(value: unknown): value is RejectReason {
  return typeof value === "string" && (REJECT_REASONS as readonly string[]).includes(value);
}

export const REJECT_REASON_LABELS_FR: Record<RejectReason, string> = {
  duplicate: "Doublon",
  noSource: "Source manquante",
  wrong: "Information fausse",
  offTopic: "Hors sujet",
  abuse: "Abus",
  expired: "Délai dépassé",
};

/** Délai laissé à l'auteur pour corriger ; passé, la proposition est refusée d'elle-même. */
export const CHANGES_DEADLINE_DAYS = 14;
/** Sans avis depuis ce délai, une proposition remonte dans la file des admins. */
export const STALE_DAYS = 7;
/** Une publication directe (confiance) reste visible des relecteurs ce temps-là, pour être annulée. */
export const TRUSTED_VISIBLE_DAYS = 7;
/** Une nouvelle retouche de la même fiche par le même joueur dans ce délai rapporte 0 point. */
export const REPEAT_WINDOW_HOURS = 24;

export const SOURCE_MAX_LENGTH = 300;
export const MESSAGE_MAX_LENGTH = 1_000;

/* ------------------------------------------------------------------ */
/* Différences champ par champ                                         */
/* ------------------------------------------------------------------ */

export type FieldValue = string | number | boolean | string[];

/**
 * Une fiche à plat : ce qu'une proposition peut changer. Un produit remplit
 * `kind`, `setCode` et `image` ; une carte, `text` (et `kind` vide) ; une
 * traduction, `name` et `text` seulement.
 */
export type ProductSnapshot = {
  name: string;
  kind: string;
  setCode?: string;
  image?: string;
  text?: string;
  attributes: Record<string, FieldValue>;
};
export type Snapshot = ProductSnapshot;

/** Un champ changé : la valeur lue au moment de la proposition, et la valeur proposée. `null` = vide. */
export type FieldChange = { before: FieldValue | null; after: FieldValue | null };

/**
 * Les changements d'une proposition, par chemin de champ : `name`, `kind`,
 * `setCode`, `image`, `attributes.<clé>`. La valeur d'avant est gardée pour
 * montrer la différence, détecter un conflit et annuler une publication.
 */
export type ProposalChanges = Record<string, FieldChange>;

/** Les champs qui ne sont pas des attributs. Le contenu d'une boîte n'en fait pas partie au lot 1. */
export const CORE_FIELDS = ["name", "kind", "setCode", "image", "text"] as const;
const ATTRIBUTE_PREFIX = "attributes.";

export const BARCODE_ATTRIBUTES = ["isbn", "ean"] as const;

export function attributePath(key: string): string {
  return `${ATTRIBUTE_PREFIX}${key}`;
}

export function attributeKeyOf(path: string): string | null {
  return path.startsWith(ATTRIBUTE_PREFIX) ? path.slice(ATTRIBUTE_PREFIX.length) : null;
}

/** Une valeur vide (chaîne vide, liste vide) ne se distingue pas d'une absence. */
export function normalizeValue(value: unknown): FieldValue | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? true : null;
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item).trim()).filter(Boolean);
    return items.length > 0 ? items : null;
  }
  return null;
}

export function valuesEqual(a: unknown, b: unknown): boolean {
  const left = normalizeValue(a);
  const right = normalizeValue(b);
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }
  return left === right;
}

/** La fiche à plat, chemin par chemin, sans les champs vides. */
export function flattenSnapshot(snapshot: ProductSnapshot): Record<string, FieldValue> {
  const flat: Record<string, FieldValue> = {};
  for (const field of CORE_FIELDS) {
    const value = normalizeValue(snapshot[field]);
    if (value !== null) flat[field] = value;
  }
  for (const [key, raw] of Object.entries(snapshot.attributes ?? {})) {
    const value = normalizeValue(raw);
    if (value !== null) flat[attributePath(key)] = value;
  }
  return flat;
}

/**
 * Ce qui change entre la fiche actuelle et la fiche proposée. Sans fiche
 * actuelle (création), tout champ rempli est un changement depuis le vide.
 */
export function diffProduct(before: ProductSnapshot | null, after: ProductSnapshot): ProposalChanges {
  const from = before ? flattenSnapshot(before) : {};
  const to = flattenSnapshot(after);
  const paths = [...new Set([...Object.keys(from), ...Object.keys(to)])].sort(comparePaths);
  const changes: ProposalChanges = {};
  for (const path of paths) {
    if (!valuesEqual(from[path], to[path])) {
      changes[path] = { before: from[path] ?? null, after: to[path] ?? null };
    }
  }
  return changes;
}

/** Les champs de base d'abord, dans l'ordre de la fiche, puis les attributs par ordre alphabétique. */
export function comparePaths(a: string, b: string): number {
  const rank = (path: string) => {
    const index = (CORE_FIELDS as readonly string[]).indexOf(path);
    return index === -1 ? CORE_FIELDS.length : index;
  };
  return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * Le type d'une correction, d'après ce qu'elle change : l'image seule est une
 * couverture, les codes-barres seuls un code-barres, le reste une correction.
 */
export function editKindOf(changes: ProposalChanges): Exclude<ProductProposalKind, "product.create"> {
  const paths = Object.keys(changes);
  if (paths.length > 0 && paths.every((path) => path === "image")) return "product.cover";
  const barcodePaths = BARCODE_ATTRIBUTES.map(attributePath);
  if (paths.length > 0 && paths.every((path) => barcodePaths.includes(path))) return "product.code";
  return "product.edit";
}

/** Rend la fiche que donnent ces changements appliqués à une fiche (vide pour une création). */
export function applyChanges(current: ProductSnapshot | null, changes: ProposalChanges): ProductSnapshot {
  const next: ProductSnapshot = current
    ? { ...current, attributes: { ...current.attributes } }
    : { name: "", kind: "other", attributes: {} };
  for (const [path, change] of Object.entries(changes)) {
    writeField(next, path, change.after);
  }
  return next;
}

/**
 * Les champs qui ont changé depuis la proposition : leur valeur actuelle n'est
 * plus celle qu'avait lue l'auteur. La relecture les signale ; la publication
 * ne réécrit que les champs proposés.
 */
export function conflictsWith(current: ProductSnapshot | null, changes: ProposalChanges): string[] {
  const flat = current ? flattenSnapshot(current) : {};
  return Object.entries(changes)
    .filter(([path, change]) => !valuesEqual(flat[path], change.before))
    .map(([path]) => path);
}

/**
 * L'annulation d'une publication : remet la valeur d'avant pour chaque champ
 * que personne n'a retouché depuis. Les autres sont rendus à part, pour que
 * l'admin tranche plutôt que d'écraser.
 */
export function revertChanges(
  current: ProductSnapshot,
  changes: ProposalChanges
): { snapshot: ProductSnapshot; restored: string[]; skipped: string[] } {
  const next: ProductSnapshot = { ...current, attributes: { ...current.attributes } };
  const flat = flattenSnapshot(current);
  const restored: string[] = [];
  const skipped: string[] = [];
  for (const [path, change] of Object.entries(changes)) {
    if (valuesEqual(flat[path], change.after)) {
      writeField(next, path, change.before);
      restored.push(path);
    } else {
      skipped.push(path);
    }
  }
  return { snapshot: next, restored, skipped };
}

function writeField(snapshot: ProductSnapshot, path: string, value: FieldValue | null) {
  const key = attributeKeyOf(path);
  if (key !== null) {
    if (value === null) delete snapshot.attributes[key];
    else snapshot.attributes[key] = value;
    return;
  }
  if (path === "name" || path === "kind") {
    snapshot[path] = value === null ? "" : String(value);
  } else if (path === "setCode" || path === "image" || path === "text") {
    if (value === null) delete snapshot[path];
    else snapshot[path] = String(value);
  }
}

/* ------------------------------------------------------------------ */
/* Errata                                                              */
/* ------------------------------------------------------------------ */

export const ERRATA_TYPES = ["errata", "clarification", "ruling"] as const;
export type ErrataKind = (typeof ERRATA_TYPES)[number];

/** Un errata proposé, tel que le formulaire le décrit. */
export type ErrataProposalInput = {
  cardIds: string[];
  type: ErrataKind;
  details: string;
  originalLang: string;
  errataDate: Date;
  source?: string;
};

/**
 * Un errata proposé se range comme une création : chaque champ passe du vide à
 * sa valeur. La date voyage en `AAAA-MM-JJ`.
 */
export function errataChanges(input: ErrataProposalInput): ProposalChanges {
  const changes: ProposalChanges = {
    errataType: { before: null, after: input.type },
    cardIds: { before: null, after: [...input.cardIds] },
    details: { before: null, after: input.details.trim() },
    originalLang: { before: null, after: input.originalLang },
    errataDate: { before: null, after: input.errataDate.toISOString().slice(0, 10) },
  };
  if (input.source?.trim()) changes.errataSource = { before: null, after: input.source.trim() };
  return changes;
}

/** L'errata que décrit une proposition, pour l'écrire à sa publication. `null` si elle est incomplète. */
export function readErrataChanges(changes: ProposalChanges): ErrataProposalInput | null {
  const value = (path: string) => changes[path]?.after ?? null;
  const type = value("errataType");
  const cardIds = value("cardIds");
  const details = value("details");
  const originalLang = value("originalLang");
  const date = value("errataDate");
  if (typeof type !== "string" || !(ERRATA_TYPES as readonly string[]).includes(type)) return null;
  if (!Array.isArray(cardIds) || cardIds.length === 0) return null;
  if (typeof details !== "string" || !details.trim()) return null;
  if (typeof originalLang !== "string") return null;
  const errataDate = typeof date === "string" ? new Date(`${date}T00:00:00.000Z`) : new Date(NaN);
  if (Number.isNaN(errataDate.getTime())) return null;
  const source = value("errataSource");
  return {
    type: type as ErrataKind,
    cardIds,
    details,
    originalLang,
    errataDate,
    source: typeof source === "string" ? source : undefined,
  };
}

/* ------------------------------------------------------------------ */
/* Décompte des avis                                                   */
/* ------------------------------------------------------------------ */

export const REVIEW_VERDICTS = ["approve", "changes", "reject"] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

export type TallyReview = { verdict: ReviewVerdict; weight: number; rank: ContributorRank };

export type Tally = {
  for: number;
  against: number;
  /**
   * `publish` et `reject` : le seuil est atteint. `disputed` : favorables et
   * contraires pèsent tous deux 2 ou plus, un admin tranche. `waitingKnight` :
   * une création a ses 3 points mais aucun Chevalier ne l'a approuvée.
   */
  outcome: "open" | "publish" | "reject" | "disputed" | "waitingKnight";
};

/**
 * Chaque avis pèse le poids du rang de son auteur. Publiée quand les avis
 * favorables atteignent 3, refusée quand les contraires atteignent 3. Une
 * création de produit demande en plus un avis favorable de Chevalier ou mieux.
 * Une demande de modifications ne compte ni pour ni contre.
 */
export function tally(kind: ProposalKind, reviews: readonly TallyReview[]): Tally {
  let forWeight = 0;
  let againstWeight = 0;
  let knightApproved = false;
  for (const review of reviews) {
    if (review.verdict === "approve") {
      forWeight += review.weight;
      if (rankAtLeast(review.rank, "knight")) knightApproved = true;
    } else if (review.verdict === "reject") {
      againstWeight += review.weight;
    }
  }

  const result = (outcome: Tally["outcome"]): Tally => ({ for: forWeight, against: againstWeight, outcome });

  if (forWeight >= 2 && againstWeight >= 2) return result("disputed");
  if (againstWeight >= DECISION_THRESHOLD) return result("reject");
  if (forWeight >= DECISION_THRESHOLD) {
    if (kind === "product.create" && !knightApproved) return result("waitingKnight");
    return result("publish");
  }
  return result("open");
}

/* ------------------------------------------------------------------ */
/* Pagination                                                          */
/* ------------------------------------------------------------------ */

/** Le nombre de lignes d'une page, par écran. */
export const PAGE_SIZES = { mine: 20, queue: 20, admin: 30 } as const;

/**
 * Où reprendre la lecture : la date de tri et l'identifiant de la ligne, qui
 * départage deux propositions de la même milliseconde.
 */
export type ProposalCursor = { at: Date; id: string };

export function encodeProposalCursor(cursor: ProposalCursor): string {
  return `${cursor.at.getTime()}~${cursor.id}`;
}

/** Un curseur illisible vaut l'absence de curseur : la première page. */
export function decodeProposalCursor(value: string | undefined | null): ProposalCursor | null {
  if (!value) return null;
  const [time, id] = value.split("~");
  const ms = Number(time);
  if (!Number.isFinite(ms) || !id || !/^[0-9a-f]{24}$/.test(id)) return null;
  return { at: new Date(ms), id };
}

/** Le décalage affiché (« 21 à 40 sur 148 ») voyage dans l'URL à côté du curseur. */
export function readOffset(value: string | undefined | null): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

/* ------------------------------------------------------------------ */
/* Échéances                                                           */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

export function changesDueAt(from: Date): Date {
  return new Date(from.getTime() + CHANGES_DEADLINE_DAYS * DAY_MS);
}

/** Sans avis depuis `STALE_DAYS` : la date avant laquelle la dernière activité rend une proposition « endormie ». */
export function staleBefore(now: Date): Date {
  return new Date(now.getTime() - STALE_DAYS * DAY_MS);
}

export function trustedVisibleSince(now: Date): Date {
  return new Date(now.getTime() - TRUSTED_VISIBLE_DAYS * DAY_MS);
}

export function repeatWindowStart(now: Date): Date {
  return new Date(now.getTime() - REPEAT_WINDOW_HOURS * 3_600_000);
}

/** Applique des changements partiels à une fiche : un champ absent reste tel quel, `null` vide un attribut. */
export function patchSnapshot(
  current: ProductSnapshot,
  patch: { name?: string; kind?: string; setCode?: string; image?: string; text?: string; attributes?: Record<string, FieldValue | null> }
): ProductSnapshot {
  const next: ProductSnapshot = { ...current, attributes: { ...current.attributes } };
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.kind !== undefined) next.kind = patch.kind;
  if (patch.setCode !== undefined) next.setCode = patch.setCode || undefined;
  if (patch.image !== undefined) next.image = patch.image || undefined;
  if (patch.text !== undefined) next.text = patch.text;
  for (const [key, value] of Object.entries(patch.attributes ?? {})) {
    if (value === null) delete next.attributes[key];
    else next.attributes[key] = value;
  }
  return next;
}

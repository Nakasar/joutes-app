import { cleanFieldValue } from "./ops.ts";
import type { SheetValue, SheetValues, SheetOverrides } from "./compute.ts";
import { templateFields, type SheetField, type TemplateBody } from "./template.ts";

/**
 * Passer une fiche d'une version de modèle à la suivante.
 *
 * Les valeurs suivent par clé. Un champ retiré, ou dont le type a changé au
 * point que sa valeur ne s'y range plus, ne perd rien : sa valeur passe dans
 * `former` (« Anciens champs » sur la fiche), avec le libellé qu'elle avait.
 */

export type TemplateChange =
  | { kind: "added"; key: string; label: string }
  | { kind: "removed"; key: string; label: string }
  | { kind: "changed"; key: string; label: string; what: ("type" | "label" | "formula" | "options" | "rows" | "columns" | "limits")[] }
  | { kind: "moved"; key: string; label: string; from: string; to: string };

export type FormerValue = { label: string; value: SheetValue };

function locate(body: Pick<TemplateBody, "tabs">): Map<string, { field: SheetField; place: string }> {
  const found = new Map<string, { field: SheetField; place: string }>();
  for (const tab of body.tabs) {
    for (const section of tab.sections) {
      for (const field of section.fields) found.set(field.key, { field, place: `${tab.title} › ${section.title || tab.title}` });
    }
  }
  return found;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function formulasOf(field: SheetField): unknown {
  switch (field.type) {
    case "number":
    case "dice":
    case "text":
      return field.formula;
    case "stat":
      return field.mod;
    case "gauge":
      return field.max;
    case "dots":
      return field.count;
    case "skills":
      return field.total;
    default:
      return null;
  }
}

/** Ce qui change d'une version à l'autre, pour l'écran « Version N disponible ». */
export function diffTemplates(before: Pick<TemplateBody, "tabs">, after: Pick<TemplateBody, "tabs">): TemplateChange[] {
  const old = locate(before);
  const next = locate(after);
  const changes: TemplateChange[] = [];
  for (const [key, { field, place }] of next) {
    const previous = old.get(key);
    if (!previous) {
      changes.push({ kind: "added", key, label: field.label });
      continue;
    }
    const what: Extract<TemplateChange, { kind: "changed" }>["what"] = [];
    if (previous.field.type !== field.type) what.push("type");
    if (previous.field.label !== field.label) what.push("label");
    if (!same(formulasOf(previous.field), formulasOf(field))) what.push("formula");
    const a = previous.field as Record<string, unknown>;
    const b = field as Record<string, unknown>;
    if (!same(a.options, b.options)) what.push("options");
    if (!same(a.rows, b.rows)) what.push("rows");
    if (!same(a.columns, b.columns)) what.push("columns");
    if (!same([a.min, a.max], [b.min, b.max]) && previous.field.type === field.type && field.type !== "gauge") what.push("limits");
    if (what.length) changes.push({ kind: "changed", key, label: field.label, what });
    if (previous.place !== place) changes.push({ kind: "moved", key, label: field.label, from: previous.place, to: place });
  }
  for (const [key, { field }] of old) {
    if (!next.has(key)) changes.push({ kind: "removed", key, label: field.label });
  }
  return changes;
}

/** Les valeurs d'une fiche, rangées dans la nouvelle version de son modèle. */
export function migrateValues(
  before: Pick<TemplateBody, "tabs">,
  after: Pick<TemplateBody, "tabs">,
  values: SheetValues,
  overrides: SheetOverrides = {},
  former: Record<string, FormerValue> = {},
): { values: SheetValues; overrides: SheetOverrides; former: Record<string, FormerValue> } {
  const oldFields = new Map(templateFields(before).map((field) => [field.key, field]));
  const newFields = new Map(templateFields(after).map((field) => [field.key, field]));
  const nextValues: SheetValues = {};
  const nextFormer: Record<string, FormerValue> = { ...former };

  for (const [key, value] of Object.entries(values)) {
    const target = newFields.get(key);
    const label = oldFields.get(key)?.label ?? key;
    if (!target) {
      nextFormer[key] = { label, value };
      continue;
    }
    try {
      const cleaned = cleanFieldValue(target, value);
      if (cleaned !== null) nextValues[key] = cleaned;
    } catch {
      nextFormer[key] = { label, value };
    }
  }
  // Un ancien champ revenu sous la même clé reprend sa valeur.
  for (const [key, { value }] of Object.entries(former)) {
    const target = newFields.get(key);
    if (!target || key in nextValues) continue;
    try {
      const cleaned = cleanFieldValue(target, value);
      if (cleaned !== null) {
        nextValues[key] = cleaned;
        delete nextFormer[key];
      }
    } catch {
      // reste dans les anciens champs
    }
  }
  const nextOverrides = Object.fromEntries(Object.entries(overrides).filter(([node]) => newFields.has(node.split(".")[0])));
  return { values: nextValues, overrides: nextOverrides, former: nextFormer };
}

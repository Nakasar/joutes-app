import { keyFromLabel, templateFields, type FieldType, type SheetField, type SheetSection, type TemplateBody } from "@/lib/sheets/template";

/**
 * Les opérations de l'éditeur de modèle sur le brouillon : pures, pour que
 * l'aperçu se recalcule à chaque frappe et que l'annulation reste simple.
 */

export type Selection = { kind: "field"; key: string } | { kind: "section"; key: string } | { kind: "tab"; key: string } | { kind: "template" };

export function allKeys(body: TemplateBody): Set<string> {
  const keys = new Set<string>();
  for (const tab of body.tabs) {
    keys.add(tab.key);
    for (const section of tab.sections) {
      keys.add(section.key);
      for (const field of section.fields) keys.add(field.key);
    }
  }
  return keys;
}

/** Un champ neuf, avec des réglages par défaut raisonnables. */
export function newField(type: FieldType, label: string, taken: Iterable<string>): SheetField {
  const key = keyFromLabel(label, taken);
  const base = { key, label };
  switch (type) {
    case "text":
      return { ...base, type };
    case "number":
      return { ...base, type };
    case "select":
      return { ...base, type, options: ["A", "B"] };
    case "checkbox":
      return { ...base, type };
    case "stat":
      return { ...base, type, default: 10, mod: `floor((@${key} - 10) / 2)` };
    case "gauge":
      return { ...base, type, max: 10, show: ["session", "table"] };
    case "dots":
      return { ...base, type, count: 3 };
    case "percent":
      return { ...base, type, default: 50 };
    case "dice":
      return { ...base, type };
    case "track":
      return { ...base, type, min: 0, max: 10 };
    case "table":
      return { ...base, type, columns: [{ key: "nom", label: "Nom", type: "text" }, { key: "note", label: "Note", type: "text" }] };
    case "skills":
      return { ...base, type, mode: "bonus", rows: [{ key: "competence", label: "Compétence" }] };
    case "cards":
      return { ...base, type };
    case "image":
      return { ...base, type, span: 1 };
    case "file":
      return { ...base, type };
    case "zones":
      return {
        ...base,
        type,
        zones: [
          { key: "tete", label: "Tête" },
          { key: "corps", label: "Corps" },
        ],
      };
    case "note":
      return { ...base, type, text: label };
  }
}

export function findField(body: TemplateBody, key: string): SheetField | undefined {
  return templateFields(body).find((field) => field.key === key);
}

export function findSection(body: TemplateBody, key: string): SheetSection | undefined {
  return body.tabs.flatMap((tab) => tab.sections).find((section) => section.key === key);
}

/** Le premier section du premier onglet, ou celle qui porte le champ choisi. */
export function sectionOf(body: TemplateBody, selection: Selection): string | undefined {
  if (selection.kind === "section") return selection.key;
  if (selection.kind === "field") {
    for (const tab of body.tabs) for (const section of tab.sections) if (section.fields.some((field) => field.key === selection.key)) return section.key;
  }
  if (selection.kind === "tab") return body.tabs.find((tab) => tab.key === selection.key)?.sections[0]?.key;
  return body.tabs[0]?.sections[0]?.key;
}

const clone = (body: TemplateBody): TemplateBody => structuredClone(body);

export function addField(body: TemplateBody, sectionKey: string, field: SheetField): TemplateBody {
  const next = clone(body);
  const section = next.tabs.flatMap((tab) => tab.sections).find((item) => item.key === sectionKey);
  if (section) section.fields.push(field);
  return next;
}

export function updateField(body: TemplateBody, key: string, patch: (field: SheetField) => SheetField): TemplateBody {
  const next = clone(body);
  for (const tab of next.tabs) for (const section of tab.sections) section.fields = section.fields.map((field) => (field.key === key ? patch(field) : field));
  return next;
}

export function removeField(body: TemplateBody, key: string): TemplateBody {
  const next = clone(body);
  for (const tab of next.tabs) for (const section of tab.sections) section.fields = section.fields.filter((field) => field.key !== key);
  return next;
}

/** Monte ou descend un champ dans sa section ; aux bords, il passe à la section voisine. */
export function moveField(body: TemplateBody, key: string, by: -1 | 1): TemplateBody {
  const next = clone(body);
  const sections = next.tabs.flatMap((tab) => tab.sections);
  for (let index = 0; index < sections.length; index += 1) {
    const fields = sections[index].fields;
    const at = fields.findIndex((field) => field.key === key);
    if (at < 0) continue;
    const target = at + by;
    if (target >= 0 && target < fields.length) {
      [fields[at], fields[target]] = [fields[target], fields[at]];
    } else {
      const neighbour = sections[index + by];
      if (!neighbour) return body;
      const [field] = fields.splice(at, 1);
      if (by < 0) neighbour.fields.push(field);
      else neighbour.fields.unshift(field);
    }
    return next;
  }
  return body;
}

export function updateSection(body: TemplateBody, key: string, patch: Partial<Pick<SheetSection, "title" | "columns" | "column">>): TemplateBody {
  const next = clone(body);
  for (const tab of next.tabs) tab.sections = tab.sections.map((section) => (section.key === key ? { ...section, ...patch } : section));
  return next;
}

export function addSection(body: TemplateBody, tabKey: string, title: string): { body: TemplateBody; key: string } {
  const next = clone(body);
  const key = keyFromLabel(title, allKeys(body));
  next.tabs.find((tab) => tab.key === tabKey)?.sections.push({ key, title, columns: 2, fields: [] });
  return { body: next, key };
}

export function removeSection(body: TemplateBody, key: string): TemplateBody {
  const next = clone(body);
  for (const tab of next.tabs) tab.sections = tab.sections.filter((section) => section.key !== key);
  return next;
}

export function moveSection(body: TemplateBody, key: string, by: -1 | 1): TemplateBody {
  const next = clone(body);
  for (const tab of next.tabs) {
    const at = tab.sections.findIndex((section) => section.key === key);
    const target = at + by;
    if (at >= 0 && target >= 0 && target < tab.sections.length) [tab.sections[at], tab.sections[target]] = [tab.sections[target], tab.sections[at]];
  }
  return next;
}

export function addTab(body: TemplateBody, title: string): { body: TemplateBody; key: string } {
  const next = clone(body);
  const key = keyFromLabel(title, allKeys(body));
  const sectionKey = keyFromLabel(`${title} section`, [...allKeys(body), key]);
  next.tabs.push({ key, title, sections: [{ key: sectionKey, title, columns: 2, fields: [] }] });
  return { body: next, key };
}

export function updateTab(body: TemplateBody, key: string, title: string): TemplateBody {
  const next = clone(body);
  next.tabs = next.tabs.map((tab) => (tab.key === key ? { ...tab, title } : tab));
  return next;
}

export function removeTab(body: TemplateBody, key: string): TemplateBody {
  if (body.tabs.length <= 1) return body;
  const next = clone(body);
  next.tabs = next.tabs.filter((tab) => tab.key !== key);
  return next;
}

import type { SheetField, TemplateBody } from "./template.ts";
import { templateFields } from "./template.ts";

/**
 * Le modèle décrit en texte, champ par champ, avec la forme de la valeur
 * attendue : ce que lisent le modèle d'IA de l'import et les outils MCP.
 * Les champs calculés (formules) sont signalés : on ne les remplit pas.
 */
export function valueShape(field: SheetField): string | null {
  switch (field.type) {
    case "text":
      return field.formula ? null : "texte";
    case "number":
      if (field.formula) return null;
      return "nombre";
    case "stat":
      return "nombre entier";
    case "percent":
      return "nombre de 0 à 100";
    case "track":
      return `nombre entier de ${field.min} à ${field.max}`;
    case "dots":
      return "nombre de cases cochées";
    case "checkbox":
      return "true ou false";
    case "dice":
      return field.formula ? null : 'notation de dés, ex. "2d6+1"';
    case "select":
      return field.multiple
        ? `liste parmi ${JSON.stringify(field.options)}`
        : `une valeur parmi ${JSON.stringify(field.options)}`;
    case "gauge":
      return `{"current": nombre${field.temp ? ', "temp": nombre' : ""}${field.max === undefined ? ', "max": nombre' : ""}${field.aggravated ? ', "aggravated": nombre' : ""}}${field.aggravated ? " (current : toutes les cases marquées, dont aggravated)" : ""}`;
    case "table":
      return `liste de lignes {${field.columns.filter((column) => !column.hidden).map((column) => `"${column.key}": ${column.type === "number" ? "nombre" : column.type === "dots" ? `nombre de 0 à ${column.max ?? 5}` : column.type === "checkbox" ? "booléen" : "texte"}`).join(", ")}}`;
    case "skills": {
      const ranks = field.mode === "percent" ? "pourcentage total" : field.mode === "pool" ? "rang" : "rang (0 = non maîtrisée, 1 = maîtrise, 2 = expertise)";
      return `{"ranks": {clé de compétence: ${ranks}}${field.custom ? ', "extra": [{"label": texte, "rank": nombre}]' : ""}${field.notes ? `, "notes": {clé de compétence: texte (${field.notesLabel ?? "précision"})}` : ""}} — compétences : ${field.rows.map((row) => row.key).join(", ")}`;
    }
    case "cards":
      return 'liste de {"title": texte, "text": texte, "tags": [texte]}';
    case "zones":
      return `{clé de zone: {"armor": texte, "protection": nombre, "wounds": texte}} — zones : ${field.zones.map((zone) => zone.key).join(", ")}`;
    case "image":
    case "file":
    case "note":
      return null;
  }
}

export function describeTemplateForAi(body: TemplateBody): string {
  const lines: string[] = [];
  for (const tab of body.tabs) {
    lines.push(`# ${tab.title}`);
    for (const section of tab.sections) {
      lines.push(`## ${section.title || section.key}`);
      for (const field of section.fields) {
        const shape = valueShape(field);
        const help = field.help ? ` (${field.help})` : "";
        lines.push(shape ? `- ${field.key} — ${field.label}${help} : ${shape}` : `- ${field.key} — ${field.label} : calculé ou fichier, ne pas remplir`);
      }
    }
  }
  return lines.join("\n");
}

/** Les clés que l'on peut écrire (ni formule, ni fichier). */
export function writableKeys(body: TemplateBody): string[] {
  return templateFields(body)
    .filter((field) => valueShape(field) !== null)
    .map((field) => field.key);
}

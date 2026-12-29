import { computeSheet, displayValue, skillRows, skillTotal, type CardValue, type ExtraField, type SheetOverrides, type SheetValues, type SkillsValue, type TableRow } from "@/lib/sheets/compute";
import { valueShape } from "@/lib/sheets/describe";
import type { SheetField, TemplateBody } from "@/lib/sheets/template";
import type { CharacterSummary } from "@/lib/types/Character";

/*
 * Les fiches de personnage en texte, pour les outils MCP : la fiche lue
 * section par section (valeurs calculées comprises), et ce qu'on peut écrire.
 */

const VISIBILITY: Record<string, string> = { private: "privée", group: "groupe", link: "lien", public: "publique" };

export function describeCharacterLine(summary: CharacterSummary): string {
  const where = [summary.gameName, summary.campaignName ? `campagne ${summary.campaignName}` : summary.playGroupName].filter(Boolean).join(" · ");
  const gauge = summary.gauge ? ` — ${summary.gauge.label} ${summary.gauge.current}${summary.gauge.max !== null ? `/${summary.gauge.max}` : ""}` : "";
  return `- ${summary.name || "Sans nom"} [${summary.id}]${summary.subtitle ? `, ${summary.subtitle}` : ""} (${summary.templateName}${where ? ` · ${where}` : ""}, ${VISIBILITY[summary.visibility] ?? summary.visibility}${summary.pregen ? ", pré-tiré" : ""})${gauge}`;
}

function fieldText(field: SheetField, values: SheetValues, computed: ReturnType<typeof computeSheet>): string {
  switch (field.type) {
    case "skills": {
      const notes = (values[field.key] as SkillsValue | undefined)?.notes ?? {};
      const rows = skillRows(field, values[field.key]).map((row) => {
        const result = computed.skill(field.key, row.key);
        if (field.notes) return `${row.label} ${result.rank}${notes[row.key] ? ` (${notes[row.key]})` : ""}`;
        if (result.pool) return `${row.label} ${result.pool.proficiency}J+${result.pool.ability}V`;
        if (field.mode === "percent") return `${row.label} ${result.total ?? result.rank} %`;
        return `${row.label} ${result.total === null ? result.rank : skillTotal(field, result.total)}${result.rank ? "*".repeat(Math.min(result.rank, 3)) : ""}`;
      });
      return rows.join(", ");
    }
    case "table": {
      const rows = Array.isArray(values[field.key]) ? (values[field.key] as TableRow[]) : [];
      return rows.length ? rows.map((row) => field.columns.filter((column) => !column.hidden).map((column) => row[column.key]).filter((cell) => cell !== undefined && cell !== "").join(" | ")).join(" ; ") : "—";
    }
    case "cards": {
      const cards = Array.isArray(values[field.key]) ? (values[field.key] as CardValue[]) : [];
      return cards.length ? cards.map((card) => `${card.title}${card.tags?.length ? ` [${card.tags.join(", ")}]` : ""}${card.text ? ` : ${card.text.slice(0, 160)}` : ""}`).join(" ; ") : "—";
    }
    case "text": {
      const raw = values[field.key];
      return typeof raw === "string" && raw ? raw.slice(0, 600) : "—";
    }
    case "image":
      return typeof values[field.key] === "string" ? "image" : "—";
    default:
      return displayValue(computed, field, values) || "—";
  }
}

export function describeSheet(body: TemplateBody, state: { values: SheetValues; overrides: SheetOverrides; extraFields: ExtraField[] }): string {
  const computed = computeSheet(body, state.values, state.overrides, state.extraFields);
  const lines: string[] = [];
  for (const tab of body.tabs) {
    lines.push(`\n# ${tab.title}`);
    for (const section of tab.sections) {
      const fields = [...section.fields, ...state.extraFields.filter((extra) => extra.section === section.key).map((extra) => extra.field)];
      if (!fields.length) continue;
      lines.push(`## ${section.title || section.key}`);
      for (const field of fields) lines.push(`- ${field.label} (${field.key}) : ${fieldText(field, state.values, computed)}`);
    }
  }
  const loose = state.extraFields.filter((extra) => !extra.section);
  if (loose.length) {
    lines.push("\n# Champs ajoutés");
    for (const { field } of loose) lines.push(`- ${field.label} (${field.key}) : ${fieldText(field, state.values, computed)}`);
  }
  return lines.join("\n").trim();
}

/** Ce que `update_character` accepte sur cette fiche. */
export function describeWritable(body: TemplateBody, extra: ExtraField[] = [], options: { gm?: boolean } = {}): string {
  const fields = [...body.tabs.flatMap((tab) => tab.sections.flatMap((section) => section.fields)), ...extra.map((item) => item.field)];
  const lines = fields
    .filter((field) => (!options.gm || field.gmEdit) && valueShape(field) !== null)
    .map((field) => `- ${field.key} (${field.label}) : ${valueShape(field)}`);
  const rests = (body.rests ?? []).map((rest) => `${rest.key} (${rest.label})`);
  return [`Champs modifiables :`, ...lines, rests.length ? `Repos : ${rests.join(", ")}` : ""].filter(Boolean).join("\n");
}

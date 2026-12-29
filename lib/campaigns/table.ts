import { computeSheet, displayValue, fieldsShownIn } from "@/lib/sheets/compute";
import type { TemplateBody } from "@/lib/sheets/template";
import type { Character, CharacterSummary } from "@/lib/types/Character";

/** Un champ montré sur la tablée (PV, états, ressources) : ce que le modèle marque « tablée ». */
export type TableField =
  | { key: string; label: string; kind: "gauge"; current: number; max: number | null; temp: number; aggravated?: number; inverted: boolean; color?: string }
  | { key: string; label: string; kind: "dots"; current: number; max: number; color?: string }
  | { key: string; label: string; kind: "text"; text: string };

export type TableCharacter = { summary: CharacterSummary; fields: TableField[] };

/** Une fiche de la tablée et ses champs « tablée » (huit au plus). */
export function toTableCharacter({ character, body, ...summary }: CharacterSummary & { character: Character; body: TemplateBody | null }): TableCharacter {
  if (!body) return { summary, fields: [] };
  const computed = computeSheet(body, character.values, character.overrides, character.extraFields);
  const fields = fieldsShownIn(body, "table", character.extraFields)
    .slice(0, 8)
    .map((field): TableField => {
      if (field.type === "gauge") {
        const gauge = computed.gauge(field.key);
        return { key: field.key, label: field.label, kind: "gauge", current: gauge.current, max: gauge.max, temp: gauge.temp, ...(gauge.aggravated ? { aggravated: gauge.aggravated } : {}), inverted: Boolean(field.inverted), color: field.color };
      }
      if (field.type === "dots") {
        const dots = computed.dots(field.key);
        return { key: field.key, label: field.label, kind: "dots", current: dots.checked, max: dots.max, color: field.color };
      }
      const text = field.type === "checkbox" ? (character.values[field.key] === true ? "✓" : "") : displayValue(computed, field, character.values);
      return { key: field.key, label: field.label, kind: "text", text };
    });
  return { summary, fields };
}

/** Où ouvrir une campagne : dans son groupe, ou sur sa page quand elle est entre amis. */
export function campaignHref(campaign: { id: string; playGroupId?: string }): string {
  return campaign.playGroupId ? `/play-groups/${campaign.playGroupId}?view=characters&campaign=${campaign.id}` : `/campaigns/${campaign.id}`;
}

"use client";

import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COLUMN_TYPES, FIELD_COLORS, FIELD_LOOKS, SKILL_MODES, keyFromLabel, type SheetField } from "@/lib/sheets/template";

/** Une ligne de l'inspecteur : un libellé et sa saisie. */
export function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="block text-xs text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground/80">{hint}</span>}
    </label>
  );
}

const numberOrUndefined = (value: string) => (value.trim() === "" ? undefined : Number(value));

/** Nombre ou formule (`@niveau + 2`) : un texte qui commence par un chiffre devient un nombre. */
function numberOrFormula(value: string): number | string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : trimmed;
}

function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

/**
 * Les réglages du champ choisi. Chaque saisie remplace le champ entier : le
 * brouillon garde tout, la publication vérifie (clés, formules, références).
 */
export function FieldInspector({
  field,
  onChange,
  onRename,
  skillLists = [],
}: {
  field: SheetField;
  onChange: (field: SheetField) => void;
  onRename: (key: string) => void;
  /** Les listes de compétences du modèle, qu'une colonne de texte peut proposer. */
  skillLists?: { key: string; label: string }[];
}) {
  const t = useTranslations("Characters.editor.inspector");
  const tTypes = useTranslations("Characters.types");
  const set = <K extends string>(key: K, value: unknown) => {
    const next = { ...field, [key]: value } as Record<string, unknown>;
    if (value === undefined || value === "" || value === false) delete next[key];
    onChange(next as SheetField);
  };
  const show = new Set(field.show ?? []);

  return (
    <div className="space-y-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{tTypes(field.type)}</p>
      <Row label={t("label")}>
        <Input value={field.label} onChange={(event) => set("label", event.target.value)} className="h-8" />
      </Row>
      <Row label={t("key")} hint={t("keyHint")}>
        <Input value={field.key} onChange={(event) => onRename(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} className="h-8 font-mono text-xs" />
      </Row>
      <Row label={t("help")}>
        <Input value={field.help ?? ""} onChange={(event) => set("help", event.target.value || undefined)} className="h-8" />
      </Row>
      {field.type in FIELD_LOOKS && (
        <Row label={t("look")} hint={t("lookHint")}>
          <select
            value={(field as { look?: string }).look ?? FIELD_LOOKS[field.type as keyof typeof FIELD_LOOKS][0]}
            onChange={(event) => {
              const looks: readonly string[] = FIELD_LOOKS[field.type as keyof typeof FIELD_LOOKS];
              set("look", event.target.value === looks[0] ? undefined : event.target.value);
            }}
            className="h-8 w-full rounded-md border bg-background px-2 text-sm"
          >
            {FIELD_LOOKS[field.type as keyof typeof FIELD_LOOKS].map((look) => (
              <option key={look} value={look}>
                {t(`looks.${look}`)}
              </option>
            ))}
          </select>
        </Row>
      )}
      <Row label={t("span")}>
        <select value={field.span ?? 1} onChange={(event) => set("span", Number(event.target.value) === 1 ? undefined : Number(event.target.value))} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
          {[1, 2, 3, 4].map((span) => (
            <option key={span} value={span}>
              {t("columns", { count: span })}
            </option>
          ))}
        </select>
      </Row>

      {(field.type === "number" || field.type === "stat") && (
        <div className="grid grid-cols-3 gap-2">
          <Row label={t("min")}>
            <Input type="number" value={field.min ?? ""} onChange={(event) => set("min", numberOrUndefined(event.target.value))} className="h-8" />
          </Row>
          <Row label={t("max")}>
            <Input type="number" value={field.max ?? ""} onChange={(event) => set("max", numberOrUndefined(event.target.value))} className="h-8" />
          </Row>
          <Row label={t("default")}>
            <Input type="number" value={field.default ?? ""} onChange={(event) => set("default", numberOrUndefined(event.target.value))} className="h-8" />
          </Row>
        </div>
      )}
      {field.type === "number" && (
        <>
          <Row label={t("formula")} hint={t("formulaHint")}>
            <Input value={field.formula ?? ""} onChange={(event) => set("formula", event.target.value || undefined)} className="h-8 font-mono text-xs" placeholder="@niveau + 2" />
          </Row>
          <div className="grid grid-cols-2 gap-2">
            <Row label={t("unit")}>
              <Input value={field.unit ?? ""} onChange={(event) => set("unit", event.target.value || undefined)} className="h-8" />
            </Row>
            <div className="flex items-end pb-1">
              <Checkbox label={t("signed")} checked={Boolean(field.signed)} onChange={(checked) => set("signed", checked)} />
            </div>
          </div>
        </>
      )}
      {field.type === "stat" && (
        <>
          <Row label={t("mod")} hint={t("modHint")}>
            <Input value={field.mod ?? ""} onChange={(event) => set("mod", event.target.value || undefined)} className="h-8 font-mono text-xs" placeholder={`floor((@${field.key} - 10) / 2)`} />
          </Row>
          {field.mod && (
            <Row label={t("modLabel")}>
              <Input value={field.modLabel ?? ""} onChange={(event) => set("modLabel", event.target.value || undefined)} className="h-8" />
            </Row>
          )}
          {field.look === "ring" && (
            <div className="grid grid-cols-2 gap-2">
              <Row label={t("color")}>
                <select value={field.color ?? ""} onChange={(event) => set("color", event.target.value || undefined)} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="">—</option>
                  {FIELD_COLORS.map((color) => (
                    <option key={color} value={color}>
                      {t(`colors.${color}`)}
                    </option>
                  ))}
                </select>
              </Row>
              <Row label={t("glyph")}>
                <Input value={field.glyph ?? ""} maxLength={3} onChange={(event) => set("glyph", event.target.value || undefined)} className="h-8" />
              </Row>
            </div>
          )}
        </>
      )}
      {field.type === "gauge" && field.look === "spiral" && (
        <>
          <Row label={t("spiralMajor")}>
            <Input type="number" min={2} max={20} value={field.major ?? 5} onChange={(event) => set("major", Math.min(20, Math.max(2, Math.round(Number(event.target.value)) || 5)))} className="h-8" />
          </Row>
          <Row label={t("spiralStages")}>
            <textarea
              // Une ligne vide ne s'enregistre pas : le texte ne se range qu'en quittant la case.
              key={field.key}
              defaultValue={(field.stages ?? []).join("\n")}
              onBlur={(event) => {
                const stages = event.target.value.split("\n").map((line) => line.trim().slice(0, 120)).filter(Boolean).slice(0, 10);
                set("stages", stages.length ? stages : undefined);
              }}
              className="min-h-24 w-full rounded-md border bg-background p-2 text-sm"
            />
          </Row>
        </>
      )}
      {field.type === "note" && (
        <Row label={t("noteText")}>
          <textarea value={field.text} onChange={(event) => set("text", event.target.value)} className="min-h-24 w-full rounded-md border bg-background p-2 text-sm" />
        </Row>
      )}
      {field.type === "zones" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("zones")}</p>
          {field.zones.map((zone, index) => (
            <div key={index} className="flex items-center gap-1">
              <Input aria-label={t("zoneRange")}
                value={zone.range ?? ""}
                placeholder={t("zoneRange")}
                onChange={(event) => set("zones", field.zones.map((item, at) => (at === index ? { ...item, range: event.target.value || undefined } : item)))}
                className="h-8 w-16 text-xs"
              />
              <Input aria-label={t("label")}
                value={zone.label}
                onChange={(event) => set("zones", field.zones.map((item, at) => (at === index ? { ...item, label: event.target.value, key: keyFromLabel(event.target.value, field.zones.filter((_, other) => other !== index).map((other) => other.key)) } : item)))}
                className="h-8 min-w-0 flex-1"
              />
              <Input aria-label={t("zoneMod")}
                type="number"
                value={zone.mod ?? ""}
                placeholder={t("zoneMod")}
                onChange={(event) => set("zones", field.zones.map((item, at) => (at === index ? { ...item, mod: numberOrUndefined(event.target.value) } : item)))}
                className="h-8 w-14 text-xs"
              />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("remove")} onClick={() => set("zones", field.zones.filter((_, at) => at !== index))} disabled={field.zones.length <= 1}>
                <X />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => set("zones", [...field.zones, { key: keyFromLabel(t("newZone"), field.zones.map((zone) => zone.key)), label: t("newZone") }])}
          >
            <Plus /> {t("addZone")}
          </Button>
          <Row label={t("zoneHit")} hint={t("zoneHitHint")}>
            <Input value={field.hit ?? ""} onChange={(event) => set("hit", event.target.value || undefined)} className="h-8 font-mono text-xs" placeholder="@protection + @mod" />
          </Row>
          {field.hit && (
            <Row label={t("hitLabel")}>
              <Input value={field.hitLabel ?? ""} onChange={(event) => set("hitLabel", event.target.value || undefined)} className="h-8" />
            </Row>
          )}
        </div>
      )}
      {field.type === "text" && <Checkbox label={t("multiline")} checked={Boolean(field.multiline)} onChange={(checked) => set("multiline", checked)} />}
      {field.type === "select" && (
        <>
          <Row label={t("options")} hint={t("optionsHint")}>
            <textarea
              value={field.options.join("\n")}
              onChange={(event) => set("options", event.target.value.split("\n").map((item) => item.trimStart()).filter((item, index, all) => item || index === all.length - 1))}
              className="min-h-24 w-full rounded-md border bg-background p-2 text-sm"
            />
          </Row>
          <Checkbox label={t("multiple")} checked={Boolean(field.multiple)} onChange={(checked) => set("multiple", checked)} />
        </>
      )}
      {field.type === "gauge" && (
        <>
          <Row label={t("gaugeMax")} hint={t("gaugeMaxHint")}>
            <Input value={field.max === undefined ? "" : String(field.max)} onChange={(event) => set("max", numberOrFormula(event.target.value))} className="h-8 font-mono text-xs" />
          </Row>
          <Checkbox label={t("temp")} checked={Boolean(field.temp)} onChange={(checked) => set("temp", checked)} />
          <Checkbox label={t("inverted")} checked={Boolean(field.inverted)} onChange={(checked) => set("inverted", checked)} />
        </>
      )}
      {field.type === "dots" && (
        <Row label={t("count")} hint={t("formulaHint")}>
          <Input value={String(field.count)} onChange={(event) => set("count", numberOrFormula(event.target.value) ?? 1)} className="h-8 font-mono text-xs" />
        </Row>
      )}
      {(field.type === "gauge" || field.type === "dots") && (
        <Row label={t("color")}>
          <select value={field.color ?? ""} onChange={(event) => set("color", event.target.value || undefined)} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
            <option value="">—</option>
            {FIELD_COLORS.map((color) => (
              <option key={color} value={color}>
                {t(`colors.${color}`)}
              </option>
            ))}
          </select>
        </Row>
      )}
      {field.type === "track" && (
        <div className="grid grid-cols-3 gap-2">
          <Row label={t("min")}>
            <Input type="number" value={field.min} onChange={(event) => set("min", Number(event.target.value) || 0)} className="h-8" />
          </Row>
          <Row label={t("max")}>
            <Input type="number" value={field.max} onChange={(event) => set("max", Number(event.target.value) || 0)} className="h-8" />
          </Row>
          <Row label={t("default")}>
            <Input type="number" value={field.default ?? ""} onChange={(event) => set("default", numberOrUndefined(event.target.value))} className="h-8" />
          </Row>
        </div>
      )}
      {field.type === "dice" && (
        <Row label={t("formula")} hint={t("diceHint")}>
          <Input value={field.formula ?? ""} onChange={(event) => set("formula", event.target.value || undefined)} className="h-8 font-mono text-xs" />
        </Row>
      )}
      {field.type === "cards" && (
        <Row label={t("tags")} hint={t("optionsHint")}>
          <textarea
            value={(field.tags ?? []).join("\n")}
            onChange={(event) => set("tags", event.target.value ? event.target.value.split("\n") : undefined)}
            className="min-h-20 w-full rounded-md border bg-background p-2 text-sm"
          />
        </Row>
      )}
      {field.type === "table" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t("tableColumns")}</p>
          {field.columns.some((column) => column.hidden) && (
            // Colonnes cachées (journal d'expérience) : elles servent à annuler une dépense, on n'y touche pas ici.
            <p className="text-[11px] text-muted-foreground">{t("hiddenColumns", { count: field.columns.filter((column) => column.hidden).length })}</p>
          )}
          {field.columns.map((column, index) => column.hidden ? null : (
            <div key={index} className="flex flex-wrap items-center gap-1">
              <Input aria-label={t("label")}
                value={column.label}
                onChange={(event) => set("columns", field.columns.map((item, at) => (at === index ? { ...item, label: event.target.value, key: keyFromLabel(event.target.value, field.columns.filter((_, other) => other !== index).map((other) => other.key)) } : item)))}
                className="h-8 min-w-0 flex-1"
              />
              <select aria-label={t("columnType")}
                value={column.type}
                onChange={(event) => set("columns", field.columns.map((item, at) => (at === index ? { ...item, type: event.target.value as (typeof COLUMN_TYPES)[number], multiline: undefined, suggest: undefined, max: undefined } : item)))}
                className="h-8 rounded-md border bg-background px-1 text-xs"
              >
                {COLUMN_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {tTypes(type)}
                  </option>
                ))}
              </select>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("remove")} onClick={() => set("columns", field.columns.filter((_, at) => at !== index))} disabled={field.columns.length <= 1}>
                <X />
              </Button>
              {column.type === "text" && (
                <div className="flex w-full flex-wrap items-center gap-3 pl-1 text-xs">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={column.multiline === true}
                      onChange={(event) => set("columns", field.columns.map((item, at) => (at === index ? { ...item, multiline: event.target.checked || undefined } : item)))}
                    />
                    {t("multiline")}
                  </label>
                  {skillLists.length > 0 && (
                    <select
                      value={column.suggest ?? ""}
                      aria-label={t("columnSuggest")}
                      onChange={(event) => set("columns", field.columns.map((item, at) => (at === index ? { ...item, suggest: event.target.value || undefined } : item)))}
                      className="h-7 rounded-md border bg-background px-1 text-xs"
                    >
                      <option value="">{t("columnNoSuggest")}</option>
                      {skillLists.map((list) => (
                        <option key={list.key} value={list.key}>
                          {t("columnSuggestFrom", { list: list.label })}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => set("columns", [...field.columns, { key: keyFromLabel(t("newColumn"), field.columns.map((column) => column.key)), label: t("newColumn"), type: "text" }])}
            disabled={field.columns.filter((column) => !column.hidden).length >= 8 || field.columns.length >= 12}
          >
            <Plus /> {t("addColumn")}
          </Button>
        </div>
      )}
      {field.type === "skills" && (
        <div className="space-y-2">
          <Row label={t("skillMode")}>
            <select value={field.mode} onChange={(event) => set("mode", event.target.value)} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
              {SKILL_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {t(`skillModes.${mode}`)}
                </option>
              ))}
            </select>
          </Row>
          {field.mode === "bonus" && (
            <Row label={t("skillTotal")} hint={t("skillTotalHint")}>
              <Input value={field.total ?? ""} onChange={(event) => set("total", event.target.value || undefined)} className="h-8 font-mono text-xs" placeholder="@stat.mod + @rank * @maitrise" />
            </Row>
          )}
          {field.mode !== "percent" && (
            <Row label={t("rankMax")}>
              <Input type="number" value={field.rankMax ?? ""} onChange={(event) => set("rankMax", numberOrUndefined(event.target.value))} className="h-8" />
            </Row>
          )}
          <Checkbox label={t("custom")} checked={Boolean(field.custom)} onChange={(checked) => set("custom", checked)} />
          <Checkbox label={t("marks")} checked={Boolean(field.marks)} onChange={(checked) => set("marks", checked)} />
          {field.marks && (
            <Row label={t("marksLabel")}>
              <Input value={field.marksLabel ?? ""} onChange={(event) => set("marksLabel", event.target.value || undefined)} className="h-8" />
            </Row>
          )}
          <p className="text-xs text-muted-foreground">{t("skillRows")}</p>
          {field.rows.map((row, index) => (
            <div key={index} className="flex flex-wrap items-center gap-1">
              <Input aria-label={t("label")}
                value={row.label}
                onChange={(event) => set("rows", field.rows.map((item, at) => (at === index ? { ...item, label: event.target.value, key: keyFromLabel(event.target.value, field.rows.filter((_, other) => other !== index).map((other) => other.key)) } : item)))}
                className="h-8 min-w-0 flex-1"
              />
              <Input aria-label={t("skillStat")}
                value={row.stat ?? ""}
                placeholder={t("skillStat")}
                onChange={(event) => set("rows", field.rows.map((item, at) => (at === index ? { ...item, stat: event.target.value || undefined } : item)))}
                className="h-8 w-20 font-mono text-xs"
              />
              {field.mode === "percent" && (
                <Input aria-label="%"
                  type="number"
                  value={row.base ?? ""}
                  placeholder="%"
                  onChange={(event) => set("rows", field.rows.map((item, at) => (at === index ? { ...item, base: numberOrUndefined(event.target.value) } : item)))}
                  className="h-8 w-14 text-xs"
                />
              )}
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("remove")} onClick={() => set("rows", field.rows.filter((_, at) => at !== index))} disabled={field.rows.length <= 1}>
                <X />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => set("rows", [...field.rows, { key: keyFromLabel(t("newSkill"), field.rows.map((row) => row.key)), label: t("newSkill") }])}
          >
            <Plus /> {t("addSkill")}
          </Button>
        </div>
      )}

      <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("flags")}</p>
        <Checkbox
          label={t("showSession")}
          checked={show.has("session")}
          onChange={(checked) => {
            const next = new Set(show);
            if (checked) next.add("session");
            else next.delete("session");
            set("show", next.size ? [...next] : undefined);
          }}
        />
        <Checkbox
          label={t("showTable")}
          checked={show.has("table")}
          onChange={(checked) => {
            const next = new Set(show);
            if (checked) next.add("table");
            else next.delete("table");
            set("show", next.size ? [...next] : undefined);
          }}
        />
        <Checkbox label={t("private")} checked={Boolean(field.private)} onChange={(checked) => set("private", checked)} />
        <Checkbox label={t("gmEdit")} checked={Boolean(field.gmEdit)} onChange={(checked) => set("gmEdit", checked)} />
      </div>
    </div>
  );
}

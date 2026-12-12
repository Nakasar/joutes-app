"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ImagePlus, Loader2, Minus, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  signed,
  skillRows,
  type CardValue,
  type ComputedSheet,
  type FileValue,
  type SheetValues,
  type SkillsValue,
  type TableRow,
} from "@/lib/sheets/compute";
import { formulaNumber } from "@/lib/sheets/formula";
import type { SheetOp } from "@/lib/sheets/ops";
import type { FieldOf, SheetField } from "@/lib/sheets/template";
import { colorClasses, uploadSheetImage } from "./api";

/**
 * Un champ de fiche, en lecture ou en saisie. Chaque saisie devient une
 * opération (`SheetOp`) : la fiche l'applique tout de suite et l'envoie.
 */
export type FieldProps<T extends SheetField = SheetField> = {
  field: T;
  computed: ComputedSheet;
  values: SheetValues;
  editable: boolean;
  onOps: (ops: SheetOp[]) => void;
  /** Mode séance : commandes plus grandes, saisies réduites. */
  big?: boolean;
};

let rowSeq = 0;
const newRowId = () => `r${Date.now().toString(36)}${(rowSeq++).toString(36)}`;

/** Une saisie de texte ou de nombre qui n'écrit qu'en sortant du champ (ou à Entrée). */
function CommitInput({
  value,
  onCommit,
  type = "text",
  className,
  placeholder,
  multiline,
  ariaLabel,
  list,
}: {
  value: string;
  onCommit: (value: string) => void;
  type?: "text" | "number";
  className?: string;
  placeholder?: string;
  multiline?: boolean;
  ariaLabel?: string;
  /** L'identifiant d'une `<datalist>` de suggestions. */
  list?: string;
}) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  const commit = () => {
    focused.current = false;
    if (draft !== value) onCommit(draft);
  };
  if (multiline) {
    return (
      <Textarea
        aria-label={ariaLabel}
        value={draft}
        placeholder={placeholder}
        onFocus={() => (focused.current = true)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        className={cn("min-h-20 text-sm", className)}
      />
    );
  }
  return (
    <Input
      aria-label={ariaLabel}
      type={type}
      list={list}
      inputMode={type === "number" ? "decimal" : undefined}
      value={draft}
      placeholder={placeholder}
      onFocus={() => (focused.current = true)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") {
          setDraft(value);
          focused.current = false;
        }
      }}
      className={cn("h-8 text-sm", className)}
    />
  );
}

/** Une valeur calculée : le joueur peut la forcer, puis la rendre au calcul. */
function ComputedNumber({ node, value, display, editable, overridden, onOps, className }: {
  node: string;
  value: number;
  display: string;
  editable: boolean;
  overridden: boolean;
  onOps: (ops: SheetOp[]) => void;
  className?: string;
}) {
  const t = useTranslations("Characters.sheet");
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <CommitInput
        type="number"
        value={String(value)}
        ariaLabel={t("override")}
        className="h-8 w-20 text-center"
        onCommit={(next) => {
          setEditing(false);
          const number = Number(next.replace(",", "."));
          if (next.trim() !== "" && Number.isFinite(number)) onOps([{ op: "override", node, value: number }]);
        }}
      />
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <span className={cn(overridden && "text-amber-300")} title={overridden ? t("overridden") : t("computed")}>
        {display}
      </span>
      {editable && overridden && (
        <button type="button" className="text-muted-foreground hover:text-foreground" title={t("resetOverride")} onClick={() => onOps([{ op: "override", node, value: null }])}>
          <RotateCcw className="size-3" />
        </button>
      )}
      {editable && !overridden && (
        <button type="button" className="text-muted-foreground/60 opacity-0 transition group-hover/field:opacity-100 hover:text-foreground" title={t("override")} onClick={() => setEditing(true)}>
          <Pencil className="size-3" />
        </button>
      )}
    </span>
  );
}

/** Le titre de la section : un champ qui porte le même libellé ne le répète pas. */
export const SectionTitleContext = createContext<string | null>(null);

function Label({ field, children }: { field: SheetField; children?: React.ReactNode }) {
  const sectionTitle = useContext(SectionTitleContext);
  if (sectionTitle && sectionTitle.trim().toLowerCase() === field.label.trim().toLowerCase()) {
    return children ? <div className="mb-1 flex justify-end text-xs text-muted-foreground">{children}</div> : null;
  }
  return (
    <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground" title={field.help}>
      <span className="truncate">{field.label}</span>
      {children}
    </div>
  );
}

function TextField({ field, values, editable, onOps }: FieldProps<FieldOf<"text">>) {
  const value = typeof values[field.key] === "string" ? (values[field.key] as string) : "";
  return (
    <div>
      <Label field={field} />
      {editable ? (
        <CommitInput value={value} multiline={field.multiline} ariaLabel={field.label} onCommit={(next) => onOps([{ op: "set", key: field.key, value: next }])} />
      ) : (
        <p className={cn("text-sm", field.multiline && "whitespace-pre-wrap", !value && "text-muted-foreground")}>{value || "—"}</p>
      )}
    </div>
  );
}

function NumberField({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"number">>) {
  const value = formulaNumber(computed.value(field.key));
  const display = `${field.signed ? signed(value) : value}${field.unit ? ` ${field.unit}` : ""}`;
  if (field.formula) {
    return (
      <div className="group/field rounded-lg border bg-background/60 px-3 py-2 text-center">
        <div className="truncate text-xs text-muted-foreground" title={field.help}>{field.label}</div>
        <ComputedNumber
          node={field.key}
          value={value}
          display={display}
          editable={editable}
          overridden={computed.overridden(field.key)}
          onOps={onOps}
          className={cn("font-semibold", big ? "text-2xl" : "text-lg")}
        />
      </div>
    );
  }
  return (
    <div>
      <Label field={field} />
      {editable ? (
        <CommitInput
          type="number"
          ariaLabel={field.label}
          value={values[field.key] === undefined ? "" : String(value)}
          placeholder={field.default !== undefined ? String(field.default) : undefined}
          onCommit={(next) => onOps([{ op: "set", key: field.key, value: next.trim() === "" ? null : Number(next.replace(",", ".")) }])}
        />
      ) : (
        <p className="text-sm font-medium">{display}</p>
      )}
    </div>
  );
}

function SelectField({ field, values, editable, onOps }: FieldProps<FieldOf<"select">>) {
  const raw = values[field.key];
  const selected = new Set(Array.isArray(raw) ? (raw as string[]) : typeof raw === "string" ? [raw] : []);
  if (field.multiple) {
    return (
      <div>
        <Label field={field} />
        <div className="flex flex-wrap gap-1.5">
          {field.options.map((option) => {
            const on = selected.has(option);
            if (!editable && !on) return null;
            return (
              <button
                key={option}
                type="button"
                disabled={!editable}
                onClick={() => {
                  const next = new Set(selected);
                  if (on) next.delete(option);
                  else next.add(option);
                  onOps([{ op: "set", key: field.key, value: field.options.filter((item) => next.has(item)) }]);
                }}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-xs transition",
                  on ? "border-primary/60 bg-primary/15 text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option}
              </button>
            );
          })}
          {!editable && selected.size === 0 && <span className="text-sm text-muted-foreground">—</span>}
        </div>
      </div>
    );
  }
  const current = [...selected][0] ?? "";
  return (
    <div>
      <Label field={field} />
      {editable ? (
        <select
          aria-label={field.label}
          value={current}
          onChange={(event) => onOps([{ op: "set", key: field.key, value: event.target.value || null }])}
          className="h-8 w-full rounded-md border bg-background px-2 text-sm"
        >
          <option value="">—</option>
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-sm">{current || "—"}</p>
      )}
    </div>
  );
}

function CheckboxField({ field, values, editable, onOps }: FieldProps<FieldOf<"checkbox">>) {
  const on = values[field.key] === true;
  return (
    <label className={cn("flex items-center gap-2 text-sm", editable && "cursor-pointer")} title={field.help}>
      <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={on} disabled={!editable} onChange={() => onOps([{ op: "set", key: field.key, value: !on }])} />
      {field.label}
    </label>
  );
}

function StatField({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
  const { value, mod } = computed.stat(field.key);
  return (
    <div className="group/field rounded-xl border bg-background/60 p-2 text-center" title={field.help}>
      <div className="truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{field.label}</div>
      {mod !== null ? (
        <>
          <ComputedNumber
            node={`${field.key}.mod`}
            value={mod}
            display={signed(mod)}
            editable={editable}
            overridden={computed.overridden(`${field.key}.mod`)}
            onOps={onOps}
            className={cn("justify-center font-semibold", big ? "text-3xl" : "text-2xl")}
          />
          <div className="mx-auto mt-1 w-14">
            {editable ? (
              <CommitInput
                type="number"
                ariaLabel={field.label}
                value={values[field.key] === undefined ? String(value) : String(values[field.key])}
                className="h-7 text-center text-xs"
                onCommit={(next) => onOps([{ op: "set", key: field.key, value: next.trim() === "" ? null : Number(next) }])}
              />
            ) : (
              <span className="rounded-md border px-2 text-xs">{value}</span>
            )}
          </div>
        </>
      ) : editable ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
          <Button type="button" variant="ghost" size="icon-sm" aria-label="−" onClick={() => onOps([{ op: "inc", key: field.key, by: -1 }])}>
            <Minus />
          </Button>
          <span className={cn("min-w-8 font-semibold", big ? "text-3xl" : "text-2xl")}>{value}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="+" onClick={() => onOps([{ op: "inc", key: field.key, by: 1 }])}>
            <Plus />
          </Button>
        </div>
      ) : (
        <div className={cn("font-semibold", big ? "text-3xl" : "text-2xl")}>{value}</div>
      )}
    </div>
  );
}

function GaugeField({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"gauge">>) {
  const t = useTranslations("Characters.sheet");
  const { current, max, temp } = computed.gauge(field.key);
  const [amount, setAmount] = useState("");
  const colors = colorClasses(field.color, field.inverted ? "amber" : "green");
  const ratio = max ? Math.max(0, Math.min(1, current / max)) : 0;
  const apply = (sign: 1 | -1) => {
    const by = Number(amount.replace(",", ".")) || 1;
    onOps([{ op: "inc", key: field.key, by: sign * Math.abs(by) }]);
    setAmount("");
  };
  return (
    <div className="rounded-xl border bg-background/60 p-3" title={field.help}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{field.label}</span>
        <span className={cn("font-semibold tabular-nums", big ? "text-2xl" : "text-lg")}>
          {current}
          {max !== null && <span className="text-muted-foreground"> / {max}</span>}
          {temp > 0 && <span className="ml-1 text-sm text-sky-300">+{temp}</span>}
        </span>
      </div>
      {max !== null && (
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full transition-all", colors.bar)} style={{ width: `${ratio * 100}%` }} />
        </div>
      )}
      {editable && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="outline" size={big ? "default" : "sm"} onClick={() => apply(-1)} aria-label={t("lower")}>
            <Minus />
            {big && t("lower")}
          </Button>
          <Input
            aria-label={t("amount")}
            inputMode="numeric"
            value={amount}
            placeholder="1"
            onChange={(event) => setAmount(event.target.value.replace(/[^\d.,]/g, ""))}
            onKeyDown={(event) => event.key === "Enter" && apply(field.inverted ? 1 : -1)}
            className={cn("w-14 text-center", big ? "h-9" : "h-8")}
          />
          <Button type="button" variant="outline" size={big ? "default" : "sm"} onClick={() => apply(1)} aria-label={t("raise")}>
            <Plus />
            {big && t("raise")}
          </Button>
          {field.temp && (
            <Button type="button" variant="ghost" size="sm" className="text-sky-300" onClick={() => {
              const by = Math.abs(Number(amount.replace(",", ".")) || 1);
              onOps([{ op: "part", key: field.key, part: "temp", value: temp + by }]);
              setAmount("");
            }}>
              {t("addTemp")}
            </Button>
          )}
          {field.max === undefined && (
            <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
              {t("max")}
              <CommitInput
                type="number"
                ariaLabel={t("max")}
                value={max === null ? "" : String(max)}
                className="h-7 w-14 text-center text-xs"
                onCommit={(next) => onOps([{ op: "part", key: field.key, part: "max", value: Number(next) || 0 }])}
              />
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function DotsField({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"dots">>) {
  const { checked, max } = computed.dots(field.key);
  const colors = colorClasses(field.color);
  return (
    <div title={field.help}>
      <Label field={field}>
        <span className="tabular-nums">
          {checked} / {max}
        </span>
      </Label>
      <div className="flex flex-wrap gap-1.5">
        {Array.from({ length: max }, (_, index) => {
          const on = index < checked;
          return (
            <button
              key={index}
              type="button"
              disabled={!editable}
              aria-label={`${field.label} ${index + 1}`}
              onClick={() => onOps([{ op: "set", key: field.key, value: on && index === checked - 1 ? index : index + 1 }])}
              className={cn("rounded-full border-2 transition", big ? "size-7" : "size-4", on ? colors.dot : "border-muted-foreground/60", editable && "hover:scale-110")}
            />
          );
        })}
      </div>
    </div>
  );
}

function PercentField({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"percent">>) {
  const { value, half, fifth } = computed.percent(field.key);
  return (
    <div className="rounded-xl border bg-background/60 p-2 text-center" title={field.help}>
      <div className="truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{field.label}</div>
      {editable ? (
        <CommitInput
          type="number"
          ariaLabel={field.label}
          value={values[field.key] === undefined ? String(value) : String(values[field.key])}
          className="mx-auto mt-1 h-8 w-16 text-center font-semibold"
          onCommit={(next) => onOps([{ op: "set", key: field.key, value: next.trim() === "" ? null : Number(next) }])}
        />
      ) : (
        <div className="text-2xl font-semibold">{value}</div>
      )}
      <div className="mt-1 text-xs tabular-nums text-muted-foreground">
        {half} · {fifth}
      </div>
    </div>
  );
}

function DiceField({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"dice">>) {
  const value = field.formula ? String(computed.value(field.key) ?? "") : typeof values[field.key] === "string" ? (values[field.key] as string) : "";
  return (
    <div>
      <Label field={field} />
      {editable && !field.formula ? (
        <CommitInput value={value} ariaLabel={field.label} placeholder="2d6+1" className="font-mono" onCommit={(next) => onOps([{ op: "set", key: field.key, value: next }])} />
      ) : (
        <p className="font-mono text-sm">{value || "—"}</p>
      )}
    </div>
  );
}

function TrackField({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"track">>) {
  const value = formulaNumber(computed.value(field.key));
  const span = field.max - field.min + 1;
  return (
    <div title={field.help}>
      <Label field={field}>
        <span className="font-semibold tabular-nums text-foreground">{value}</span>
      </Label>
      {span <= 30 ? (
        <div className="flex flex-wrap gap-1">
          {Array.from({ length: span }, (_, index) => {
            const step = field.min + index;
            return (
              <button
                key={step}
                type="button"
                disabled={!editable}
                onClick={() => onOps([{ op: "set", key: field.key, value: step }])}
                className={cn(
                  "rounded-md border text-[11px] tabular-nums transition",
                  big ? "size-8" : "size-6",
                  step === value ? "border-violet-400 bg-violet-400 text-background" : step < value ? "border-violet-400/60 bg-violet-400/20" : "text-muted-foreground",
                )}
              >
                {step}
              </button>
            );
          })}
        </div>
      ) : (
        editable && (
          <div className="flex flex-wrap items-center gap-1">
            <Button type="button" variant="outline" size="icon-sm" aria-label="−" onClick={() => onOps([{ op: "inc", key: field.key, by: -1 }])}>
              <Minus />
            </Button>
            <Button type="button" variant="outline" size="icon-sm" aria-label="+" onClick={() => onOps([{ op: "inc", key: field.key, by: 1 }])}>
              <Plus />
            </Button>
          </div>
        )
      )}
    </div>
  );
}

/** Les noms des compétences d'une fiche (modèle et ajouts du joueur), par ordre alphabétique. */
function skillNames(computed: ComputedSheet, values: SheetValues, key: string, locale: string): string[] {
  const skills = computed.fields.get(key);
  if (skills?.type !== "skills") return [];
  return sortSkills(skillRows(skills, values[key] as SkillsValue | undefined), locale).map((row) => row.label);
}

function sortSkills<T extends { label: string }>(rows: T[], locale: string): T[] {
  return [...rows].sort((a, b) => a.label.localeCompare(b.label, locale, { sensitivity: "base", numeric: true }));
}

function TableField({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"table">>) {
  const t = useTranslations("Characters.sheet");
  const locale = useLocale();
  const rows = Array.isArray(values[field.key]) ? (values[field.key] as TableRow[]) : [];
  const suggestions = new Map(field.columns.filter((column) => column.suggest).map((column) => [column.key, skillNames(computed, values, column.suggest!, locale)]));
  const write = (next: TableRow[]) => onOps([{ op: "set", key: field.key, value: next }]);
  return (
    <div>
      <Label field={field} />
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              {field.columns.map((column) => (
                <th key={column.key} className="px-2 py-1.5 text-left font-medium" style={column.width ? { width: column.width } : undefined}>
                  {column.label}
                </th>
              ))}
              {editable && <th className="w-8" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={row.id} className="border-t">
                {field.columns.map((column) => {
                  const cell = row[column.key];
                  const update = (value: string | number | boolean | null) =>
                    write(rows.map((item, index) => (index === rowIndex ? (value === null || value === "" ? Object.fromEntries(Object.entries(item).filter(([key]) => key !== column.key)) as TableRow : { ...item, [column.key]: value }) : item)));
                  return (
                    <td key={column.key} className="px-1 py-1 align-top">
                      {!editable ? (
                        <span className={cn("px-1", column.type === "dice" && "font-mono", column.multiline && "whitespace-pre-wrap")}>{cell === true ? "✓" : cell === false || cell === undefined ? "" : String(cell)}</span>
                      ) : column.type === "checkbox" ? (
                        <input type="checkbox" className="size-4" checked={cell === true} onChange={() => update(cell === true ? null : true)} aria-label={column.label} />
                      ) : column.type === "select" ? (
                        <select value={typeof cell === "string" ? cell : ""} onChange={(event) => update(event.target.value || null)} className="h-8 w-full rounded-md border bg-background px-1 text-sm" aria-label={column.label}>
                          <option value="">—</option>
                          {(column.options ?? []).map((option) => (
                            <option key={option}>{option}</option>
                          ))}
                        </select>
                      ) : (
                        <CommitInput
                          type={column.type === "number" ? "number" : "text"}
                          multiline={column.multiline}
                          list={suggestions.has(column.key) ? `${field.key}-${column.key}-list` : undefined}
                          ariaLabel={column.label}
                          value={cell === undefined ? "" : String(cell)}
                          className={cn(
                            "border-transparent bg-transparent px-1 shadow-none focus-visible:border-input",
                            column.multiline ? "field-sizing-content min-h-8 resize-none py-1.5" : "h-8",
                            column.type === "dice" && "font-mono",
                          )}
                          onCommit={(next) => update(column.type === "number" ? (next.trim() === "" ? null : Number(next.replace(",", "."))) : next)}
                        />
                      )}
                    </td>
                  );
                })}
                {editable && (
                  <td className="px-1 text-right">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t("removeRow")} onClick={() => write(rows.filter((_, index) => index !== rowIndex))}>
                      <X />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={field.columns.length + 1} className="px-2 py-3 text-center text-xs text-muted-foreground">
                  {t("emptyTable")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editable &&
        [...suggestions].map(([columnKey, names]) => (
          <datalist key={columnKey} id={`${field.key}-${columnKey}-list`}>
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        ))}
      {editable && (
        <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => write([...rows, { id: newRowId() }])}>
          <Plus /> {t("addRow")}
        </Button>
      )}
    </div>
  );
}

function SkillsField({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"skills">>) {
  const t = useTranslations("Characters.sheet");
  const value = (values[field.key] as SkillsValue | undefined) ?? { ranks: {} };
  const locale = useLocale();
  // Par ordre alphabétique, colonne par colonne : on lit de haut en bas.
  const rows = sortSkills(skillRows(field, value), locale);
  const rankMax = field.rankMax ?? (field.mode === "bonus" ? 2 : 5);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newStat, setNewStat] = useState("");
  // Les caractéristiques proposées pour une compétence ajoutée : celles du modèle, sinon tous les champs « caractéristique ».
  const statKeys = [...new Set(field.rows.map((row) => row.stat).filter((key): key is string => Boolean(key && computed.fields.has(key))))];
  const statOptions = statKeys.length ? statKeys : [...computed.fields.values()].filter((item) => item.type === "stat").map((item) => item.key);
  const addSkill = () => {
    const clean = newLabel.trim();
    if (clean) {
      const base = clean.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);
      const taken = new Set(skillRows(field, value).map((row) => row.key));
      let key = `x_${base || newRowId()}`;
      for (let n = 2; taken.has(key); n++) key = `x_${base.slice(0, 27)}_${n}`;
      const row = { key, label: clean, ...(newStat ? { stat: newStat } : {}) };
      onOps([{ op: "set", key: field.key, value: { ...value, extra: [...(value.extra ?? []), row] } }]);
    }
    setAdding(false);
    setNewLabel("");
    setNewStat("");
  };
  const statLabel = (key?: string) => {
    if (!key) return "";
    const stat = computed.fields.get(key);
    return stat ? stat.label.slice(0, 3) : "";
  };
  return (
    <div>
      <Label field={field} />
      <ul className={cn(rows.length > 8 && "gap-x-6 sm:columns-2")}>
        {rows.map((row) => {
          const result = computed.skill(field.key, row.key);
          const custom = value.extra?.some((item) => item.key === row.key);
          return (
            <li key={row.key} className={cn("flex break-inside-avoid items-center gap-2 text-sm", big ? "py-0.5" : "py-px")}>
              {field.mode !== "percent" && (
                <span className="flex gap-0.5">
                  {Array.from({ length: rankMax }, (_, index) => (
                    <button
                      key={index}
                      type="button"
                      disabled={!editable}
                      aria-label={`${row.label} ${index + 1}`}
                      onClick={() => onOps([{ op: "rank", key: field.key, row: row.key, value: result.rank === index + 1 ? index : index + 1 }])}
                      className={cn("rounded-full border-[1.5px]", big ? "size-4" : "size-2.5", index < result.rank ? "border-primary bg-primary" : "border-muted-foreground/60")}
                    />
                  ))}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">
                {row.label}
                {row.stat && <span className="ml-1 text-xs text-muted-foreground">({statLabel(row.stat)})</span>}
              </span>
              {field.mode === "percent" ? (
                <span className="flex items-center gap-2 tabular-nums">
                  {editable ? (
                    <CommitInput
                      type="number"
                      ariaLabel={row.label}
                      value={String(result.rank)}
                      className="h-7 w-14 text-center text-xs"
                      onCommit={(next) => onOps([{ op: "rank", key: field.key, row: row.key, value: next.trim() === "" ? null : Number(next) }])}
                    />
                  ) : (
                    <span className="font-semibold">{result.rank}</span>
                  )}
                  <span className="w-12 text-right text-xs text-muted-foreground">
                    {result.half} · {result.fifth}
                  </span>
                </span>
              ) : result.pool ? (
                <span className="flex gap-0.5" title={t("pool", { proficiency: result.pool.proficiency, ability: result.pool.ability })}>
                  {Array.from({ length: result.pool.proficiency }, (_, index) => (
                    <span key={`p${index}`} className="size-3 rotate-45 rounded-[2px] bg-amber-400" />
                  ))}
                  {Array.from({ length: result.pool.ability }, (_, index) => (
                    <span key={`a${index}`} className="size-3 rotate-45 rounded-[2px] bg-emerald-500" />
                  ))}
                </span>
              ) : (
                <ComputedNumber
                  node={`${field.key}.${row.key}`}
                  value={result.total ?? 0}
                  display={signed(result.total ?? 0)}
                  editable={editable}
                  overridden={computed.overridden(`${field.key}.${row.key}`)}
                  onOps={onOps}
                  className="group/field w-10 justify-end font-semibold tabular-nums"
                />
              )}
              {editable && custom && (
                <button
                  type="button"
                  aria-label={t("removeRow")}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => onOps([{ op: "set", key: field.key, value: { ...value, extra: (value.extra ?? []).filter((item) => item.key !== row.key) } }])}
                >
                  <X className="size-3" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {editable && field.custom && (
        adding ? (
          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              addSkill();
            }}
          >
            <Input
              autoFocus
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setAdding(false);
              }}
              aria-label={t("newSkill")}
              placeholder={t("newSkill")}
              maxLength={80}
              className="h-8 min-w-40 flex-1 text-sm"
            />
            {field.mode !== "percent" && statOptions.length > 0 && (
              <select value={newStat} onChange={(event) => setNewStat(event.target.value)} aria-label={t("skillStat")} className="h-8 rounded-md border bg-background px-2 text-sm">
                <option value="">{t("skillNoStat")}</option>
                {statOptions.map((key) => (
                  <option key={key} value={key}>
                    {computed.fields.get(key)?.label ?? key}
                  </option>
                ))}
              </select>
            )}
            <Button type="submit" size="sm" disabled={!newLabel.trim()}>
              {t("addSkillConfirm")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
              {t("cancel")}
            </Button>
          </form>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setAdding(true)}>
            <Plus /> {t("addSkill")}
          </Button>
        )
      )}
    </div>
  );
}

function CardsField({ field, values, editable, onOps }: FieldProps<FieldOf<"cards">>) {
  const t = useTranslations("Characters.sheet");
  const cards = Array.isArray(values[field.key]) ? (values[field.key] as CardValue[]) : [];
  const [open, setOpen] = useState<string | null>(null);
  const write = (next: CardValue[]) => onOps([{ op: "set", key: field.key, value: next }]);
  const update = (id: string, patch: Partial<CardValue>) => write(cards.map((card) => (card.id === id ? { ...card, ...patch } : card)));
  return (
    <div>
      <Label field={field}>
        <span>{cards.length}</span>
      </Label>
      <div className="grid gap-2 sm:grid-cols-2">
        {cards.map((card) => (
          <div key={card.id} className={cn("rounded-lg border bg-background/60 p-2.5", card.active === false && "opacity-60")}>
            {open === card.id && editable ? (
              <div className="space-y-2">
                <CommitInput value={card.title} ariaLabel={t("cardTitle")} onCommit={(title) => update(card.id, { title: title || t("untitled") })} />
                {field.tags?.length ? (
                  <div className="flex flex-wrap gap-1">
                    {field.tags.map((tag) => {
                      const on = card.tags?.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => update(card.id, { tags: on ? (card.tags ?? []).filter((item) => item !== tag) : [...(card.tags ?? []), tag] })}
                          className={cn("rounded border px-1.5 text-[11px]", on ? "border-primary/60 bg-primary/15" : "text-muted-foreground")}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <CommitInput multiline value={card.text ?? ""} ariaLabel={t("cardText")} onCommit={(text) => update(card.id, { text })} />
                <div className="flex flex-wrap justify-between gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => write(cards.filter((item) => item.id !== card.id))}>
                    <Trash2 /> {t("remove")}
                  </Button>
                  <Button type="button" size="sm" onClick={() => setOpen(null)}>
                    {t("done")}
                  </Button>
                </div>
              </div>
            ) : (
              <button type="button" className="w-full text-left" onClick={() => editable && setOpen(card.id)} disabled={!editable}>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium">{card.title}</span>
                  {card.tags?.length ? <span className="shrink-0 text-[11px] text-muted-foreground">{card.tags.join(" · ")}</span> : null}
                </div>
                {card.text && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">{card.text}</p>}
              </button>
            )}
          </div>
        ))}
      </div>
      {cards.length === 0 && !editable && <p className="text-sm text-muted-foreground">—</p>}
      {editable && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1"
          onClick={() => {
            const id = newRowId();
            write([...cards, { id, title: t("untitled") }]);
            setOpen(id);
          }}
        >
          <Plus /> {t("addCard")}
        </Button>
      )}
    </div>
  );
}

function ImageField({ field, values, editable, onOps }: FieldProps<FieldOf<"image"> | FieldOf<"file">>) {
  const t = useTranslations("Characters.sheet");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const raw = values[field.key];
  const url = typeof raw === "string" ? raw : raw && typeof raw === "object" && "url" in raw ? (raw as FileValue).url : null;
  const name = raw && typeof raw === "object" && "name" in raw ? (raw as FileValue).name : null;
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const uploaded = await uploadSheetImage(file);
      onOps([{ op: "set", key: field.key, value: field.type === "image" ? uploaded.url : uploaded }]);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Label field={field} />
      {field.type === "image" ? (
        <div className="relative aspect-square w-full max-w-40 overflow-hidden rounded-xl border bg-muted/30">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={field.label} className="size-full object-cover" />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <ImagePlus className="size-6" />
            </div>
          )}
          {editable && (
            <button type="button" onClick={() => input.current?.click()} className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-black/60 to-transparent pb-2 text-xs opacity-0 transition hover:opacity-100">
              {busy ? <Loader2 className="size-4 animate-spin" /> : t("changeImage")}
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 text-sm">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">
              {name ?? t("file")}
            </a>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
          {editable && (
            <Button type="button" variant="ghost" size="sm" onClick={() => input.current?.click()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <ImagePlus />}
              {t("attach")}
            </Button>
          )}
        </div>
      )}
      {editable && url && (
        <button type="button" className="mt-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => onOps([{ op: "set", key: field.key, value: null }])}>
          {t("remove")}
        </button>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => pick(event.target.files?.[0])} />
    </div>
  );
}

/** Le bon composant pour un champ. */
export function SheetFieldView(props: FieldProps) {
  const { field } = props;
  switch (field.type) {
    case "text":
      return <TextField {...props} field={field} />;
    case "number":
      return <NumberField {...props} field={field} />;
    case "select":
      return <SelectField {...props} field={field} />;
    case "checkbox":
      return <CheckboxField {...props} field={field} />;
    case "stat":
      return <StatField {...props} field={field} />;
    case "gauge":
      return <GaugeField {...props} field={field} />;
    case "dots":
      return <DotsField {...props} field={field} />;
    case "percent":
      return <PercentField {...props} field={field} />;
    case "dice":
      return <DiceField {...props} field={field} />;
    case "track":
      return <TrackField {...props} field={field} />;
    case "table":
      return <TableField {...props} field={field} />;
    case "skills":
      return <SkillsField {...props} field={field} />;
    case "cards":
      return <CardsField {...props} field={field} />;
    case "image":
    case "file":
      return <ImageField {...props} field={field} />;
  }
}

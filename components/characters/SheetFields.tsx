"use client";

import { createContext, Fragment, useContext, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ImagePlus, Loader2, Minus, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  groupSkillRows,
  signed,
  skillRows,
  skillTotal,
  type CardValue,
  type ComputedSheet,
  type FileValue,
  type SheetValues,
  type SkillResult,
  type SkillRowValue,
  type SkillsValue,
  type TableRow,
  type ZonesValue,
} from "@/lib/sheets/compute";
import { formulaNumber } from "@/lib/sheets/formula";
import { SPIRAL_STAR, spiralPoints, spiralStages } from "@/lib/sheets/spiral";
import { COMPASS_SIDES, OCTAGON_EDGE, OCTAGON_FILL } from "@/lib/sheets/octagon";
import type { SheetOp } from "@/lib/sheets/ops";
import type { FieldOf, SheetField } from "@/lib/sheets/template";
import { colorClasses, uploadSheetImage } from "./api";
import { SkillRaise, StatRaise, useExperience } from "./ExperienceMode";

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

function TextField({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"text">>) {
  const value = field.formula ? String(computed.value(field.key) ?? "") : typeof values[field.key] === "string" ? (values[field.key] as string) : "";
  return (
    <div>
      <Label field={field} />
      {editable && !field.formula ? (
        <CommitInput value={value} multiline={field.multiline} ariaLabel={field.label} onCommit={(next) => onOps([{ op: "set", key: field.key, value: next }])} />
      ) : (
        <p className={cn("text-sm", field.multiline ? "whitespace-pre-wrap" : "sheet-line", !value && "text-muted-foreground")}>{value || "—"}</p>
      )}
    </div>
  );
}

function NumberField({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"number">>) {
  const value = formulaNumber(computed.value(field.key));
  const display = `${field.signed ? signed(value) : value}${field.unit ? ` ${field.unit}` : ""}`;
  if (field.look === "octagon") {
    return (
      <div className="sheet-plate group/field" title={field.help}>
        <span className="sheet-plate-label">{field.label}</span>
        <Octagon size={big ? "md" : "sm"}>
          {field.formula ? (
            <ComputedNumber node={field.key} value={value} display={display} editable={editable} overridden={computed.overridden(field.key)} onOps={onOps} />
          ) : (
            <OctagonInput
              label={field.label}
              value={values[field.key] === undefined ? "" : String(value)}
              display={display}
              placeholder={String(field.default ?? 0)}
              editable={editable}
              onCommit={(next) => onOps([{ op: "set", key: field.key, value: next }])}
            />
          )}
        </Octagon>
      </div>
    );
  }
  if (field.look === "diamond" || field.look === "ring") {
    const Shape = field.look === "diamond" ? Diamond : Enso;
    return (
      <div className="group/field flex flex-col items-center gap-1 text-center" title={field.help}>
        <Shape size={big ? "lg" : "md"}>
          {field.formula ? (
            <ComputedNumber node={field.key} value={value} display={display} editable={editable} overridden={computed.overridden(field.key)} onOps={onOps} className="font-bold tabular-nums" />
          ) : editable ? (
            <CommitInput
              type="number"
              ariaLabel={field.label}
              value={values[field.key] === undefined ? "" : String(value)}
              placeholder={field.default !== undefined ? String(field.default) : "0"}
              className="h-8 w-12 border-transparent bg-transparent p-0 text-center font-bold shadow-none md:text-base dark:bg-transparent"
              onCommit={(next) => onOps([{ op: "set", key: field.key, value: next.trim() === "" ? null : Number(next.replace(",", ".")) }])}
            />
          ) : (
            <span className="font-bold tabular-nums">{display}</span>
          )}
        </Shape>
        <span className="sheet-shape-label max-w-full text-[11px] font-semibold uppercase leading-tight tracking-wide text-muted-foreground">{field.label}</span>
      </div>
    );
  }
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
  if (field.look === "checks") {
    // Toutes les options en cases, comme sur la feuille (la Providence de Te Deum).
    const toggle = (option: string) => {
      if (field.multiple) {
        const next = new Set(selected);
        if (next.has(option)) next.delete(option);
        else next.add(option);
        onOps([{ op: "set", key: field.key, value: field.options.filter((item) => next.has(item)) }]);
      } else onOps([{ op: "set", key: field.key, value: selected.has(option) ? null : option }]);
    };
    return (
      <div title={field.help}>
        <Label field={field} />
        <div className={cn("flex gap-x-3 gap-y-1", field.multiple ? "flex-wrap" : "flex-col")}>
          {field.options.map((option) => (
            <label key={option} className={cn("sheet-check flex items-center gap-2 text-sm", editable && "cursor-pointer")}>
              <input
                type={field.multiple ? "checkbox" : "radio"}
                name={field.key}
                className="size-4 accent-[var(--primary)]"
                checked={selected.has(option)}
                disabled={!editable}
                onChange={() => toggle(option)}
                onClick={() => !field.multiple && selected.has(option) && toggle(option)}
              />
              {option}
            </label>
          ))}
        </div>
      </div>
    );
  }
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

/** La valeur d'une caractéristique, saisie avec − et + (ou en clair). */
function StatStepper({ field, value, editable, onOps, className, raiseApart }: { field: FieldOf<"stat">; value: number; editable: boolean; onOps: (ops: SheetOp[]) => void; className?: string; raiseApart?: boolean }) {
  const experience = useExperience();
  if (!editable) return <span className={className}>{value}</span>;
  // Mode expérience : la valeur ne se saisit plus, elle monte en payant (bouton à part pour le bandeau).
  if (experience?.rules.pools[field.key]) {
    if (raiseApart) return <span className={className}>{value}</span>;
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <span className={className}>{value}</span>
        <StatRaise field={field} value={value} />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5">
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`${field.label} −`} onClick={() => onOps([{ op: "inc", key: field.key, by: -1 }])}>
        <Minus />
      </Button>
      <span className={className}>{value}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`${field.label} +`} onClick={() => onOps([{ op: "inc", key: field.key, by: 1 }])}>
        <Plus />
      </Button>
    </span>
  );
}

/** Médaillon (Star Wars) : la valeur dans un cercle, le libellé dessous. */
function StatMedallion({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
  const { value, mod } = computed.stat(field.key);
  return (
    <div className="group/field flex flex-col items-center gap-1.5 text-center" title={field.help}>
      <span className={cn("sheet-medallion-value flex items-center justify-center rounded-full border-4 border-border bg-background font-bold", big ? "size-20 text-4xl" : "size-16 text-3xl")}>
        {mod !== null ? signed(mod) : value}
      </span>
      <span className="sheet-medallion-label max-w-full truncate rounded px-3 py-0.5 text-[11px] font-bold uppercase tracking-widest bg-muted">{field.label}</span>
      {editable && <StatStepper field={field} value={value} editable onOps={onOps} className="min-w-6 text-sm font-semibold tabular-nums" />}
    </div>
  );
}

/** Une ligne de compétence (rangs et total) : dans une liste, un tableau ou le bloc d'une caractéristique. */
function SkillLine({ skills, row, label, computed, values, editable, onOps, big }: {
  skills: FieldOf<"skills">;
  row: SkillRowValue;
  label: string;
  computed: ComputedSheet;
  values: SheetValues;
  editable: boolean;
  onOps: (ops: SheetOp[]) => void;
  big?: boolean;
}) {
  const result = computed.skill(skills.key, row.key);
  const rankMax = skills.rankMax ?? (skills.mode === "bonus" ? 2 : 5);
  if (skills.mode === "rank") return <SkillRankLine skills={skills} row={row} label={label} computed={computed} values={values} editable={editable} onOps={onOps} big={big} />;
  return (
    <div className={cn("flex items-center gap-2 text-sm", big ? "py-0.5" : "py-px")}>
      <RankDots skills={skills} row={row} label={label} result={result} rankMax={rankMax} editable={editable} onOps={onOps} big={big} />
      <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{skillTotal(skills, result.total)}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </div>
  );
}

function RankDots({ skills, row, label, result, rankMax, editable, onOps, big }: {
  skills: FieldOf<"skills">;
  row: SkillRowValue;
  label: string;
  result: SkillResult;
  rankMax: number;
  editable: boolean;
  onOps: (ops: SheetOp[]) => void;
  big?: boolean;
}) {
  if (rankMax > 6) return <RankNumber skills={skills} row={row} label={label} rank={result.rank} editable={editable} onOps={onOps} />;
  return (
    <span className="flex shrink-0 gap-0.5">
      {Array.from({ length: rankMax }, (_, index) => (
        <button
          key={index}
          type="button"
          disabled={!editable}
          aria-label={`${label} ${index + 1}`}
          onClick={() => onOps([{ op: "rank", key: skills.key, row: row.key, value: result.rank === index + 1 ? index : index + 1 }])}
          className={cn("rounded-full border-[1.5px]", big ? "size-4" : "size-2.5", index < result.rank ? "border-primary bg-primary" : "border-muted-foreground/60 bg-background")}
        />
      ))}
    </span>
  );
}

/**
 * Bloc (D&D) : le modificateur en grand, la valeur en petit, puis les lignes
 * des listes de compétences liées à cette caractéristique (sauvegarde, compétences).
 */
function StatBlock({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
  const { value, mod } = computed.stat(field.key);
  const nested = (field.with ?? [])
    .map((key) => computed.fields.get(key))
    .filter((item): item is FieldOf<"skills"> => item?.type === "skills");
  return (
    <div className="group/field rounded-lg" title={field.help}>
      <div className="sheet-block-title mb-1.5 text-center text-xs font-bold">{field.label}</div>
      <div className="mb-2 flex items-center gap-3">
        <span className={cn("sheet-block-mod flex shrink-0 items-center justify-center rounded-full border-2 border-border bg-background font-bold", big ? "size-16 text-3xl" : "size-14 text-2xl")}>
          {mod !== null ? (
            <ComputedNumber node={`${field.key}.mod`} value={mod} display={signed(mod)} editable={editable} overridden={computed.overridden(`${field.key}.mod`)} onOps={onOps} />
          ) : (
            value
          )}
        </span>
        <StatStepper field={field} value={value} editable={editable} onOps={onOps} className="min-w-8 rounded-full border px-2 text-center text-sm font-semibold tabular-nums" />
      </div>
      {nested.map((skills) =>
        skillRows(skills, values[skills.key])
          .filter((row) => row.stat === field.key)
          .map((row) => (
            <SkillLine key={`${skills.key}.${row.key}`} skills={skills} row={row} label={skills.nestedLabel ?? row.label} computed={computed} values={values} editable={editable} onOps={onOps} big={big} />
          )),
      )}
    </div>
  );
}

function StatField(props: FieldProps<FieldOf<"stat">>) {
  if (props.field.look === "medallion") return <StatMedallion {...props} />;
  if (props.field.look === "block") return <StatBlock {...props} />;
  if (props.field.look === "diamond") return <StatDiamond {...props} />;
  if (props.field.look === "ring") return <StatRing {...props} />;
  if (props.field.look === "band") return <StatBand {...props} />;
  if (props.field.look === "pips") return <StatPips {...props} />;
  if (props.field.look === "octagon") return <StatOctagon {...props} />;
  return <StatCard {...props} />;
}

/** Rangs en ronds (7e Mer) : le nom, puis une case par rang ; toucher le dernier rang coché l'enlève. */
function StatPips({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
  const experience = useExperience();
  const { value, mod } = computed.stat(field.key);
  const max = Math.min(field.max ?? 5, 10);
  const paid = Boolean(experience?.rules.pools[field.key]);
  return (
    <div className="sheet-pips group/field flex items-center gap-3 text-sm" title={field.help}>
      <span className="min-w-0 flex-1 truncate font-semibold">
        {field.label}
        {mod !== null && <span className="ml-1 text-muted-foreground">({signed(mod)})</span>}
      </span>
      <span className={cn("flex shrink-0", big ? "gap-1.5" : "gap-1")}>
        {Array.from({ length: max }, (_, index) => (
          <button
            key={index}
            type="button"
            disabled={!editable || paid}
            aria-label={`${field.label} ${index + 1}`}
            aria-pressed={index < value}
            onClick={() => onOps([{ op: "set", key: field.key, value: value === index + 1 ? Math.max(field.min ?? 0, index) : index + 1 }])}
            className={cn("rounded-full border-2", big ? "size-6" : "size-4", index < value ? "border-primary bg-primary" : "border-muted-foreground/60 bg-background")}
          />
        ))}
      </span>
      {editable && paid && <StatRaise field={field} value={value} />}
    </div>
  );
}

function StatCard({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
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

/** Case seuil / actuel (Star Wars) : le seuil à gauche, la valeur actuelle à droite avec − et +. */
function GaugeThreshold({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"gauge">>) {
  const t = useTranslations("Characters.sheet");
  const { current, max } = computed.gauge(field.key);
  const over = max !== null && (field.inverted ? current > max : current <= 0);
  return (
    <div className="overflow-hidden rounded-xl border bg-background/60" title={field.help}>
      <div className="px-3 pt-2 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">{field.label}</div>
      <div className="grid grid-cols-2">
        <div className="flex flex-col items-center pt-1">
          {editable && field.max === undefined ? (
            <CommitInput
              type="number"
              ariaLabel={`${field.label} : ${t("threshold")}`}
              value={max === null ? "" : String(max)}
              className={cn("h-10 w-16 border-transparent bg-transparent text-center font-bold shadow-none", big ? "text-3xl md:text-3xl" : "text-2xl md:text-2xl")}
              onCommit={(next) => onOps([{ op: "part", key: field.key, part: "max", value: Number(next) || 0 }])}
            />
          ) : (
            <span className={cn("font-bold tabular-nums", big ? "text-3xl" : "text-2xl")}>{max ?? "—"}</span>
          )}
          <span className="sheet-threshold-label is-max mt-1 w-full bg-muted py-0.5 text-center text-[11px] font-bold">{t("threshold")}</span>
        </div>
        <div className="flex flex-col items-center border-l pt-1">
          <span className="flex items-center gap-0.5">
            {editable && (
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("lower")} onClick={() => onOps([{ op: "inc", key: field.key, by: -1 }])}>
                <Minus />
              </Button>
            )}
            <span className={cn("min-w-8 text-center font-bold tabular-nums", big ? "text-3xl" : "text-2xl", over && "text-destructive")}>{current}</span>
            {editable && (
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("raise")} onClick={() => onOps([{ op: "inc", key: field.key, by: 1 }])}>
                <Plus />
              </Button>
            )}
          </span>
          <span className="sheet-threshold-label is-current mt-1 w-full bg-muted py-0.5 text-center text-[11px] font-bold">{t("current")}</span>
        </div>
      </div>
    </div>
  );
}

/** Piste numérotée (Cthulhu) : de 0 au maximum, un clic prend la valeur. */
function NumberTrack({ label, min, max, value, editable, onPick, big }: { label: string; min: number; max: number; value: number; editable: boolean; onPick: (value: number) => void; big?: boolean }) {
  const span = Math.max(0, max - min + 1);
  const pad = max >= 10 ? 2 : 1;
  return (
    <div className="sheet-track flex flex-wrap gap-0.5">
      {Array.from({ length: span }, (_, index) => {
        const step = min + index;
        const state = step === value ? "is-current" : step < value ? "is-past" : "is-future";
        return (
          <button
            key={step}
            type="button"
            disabled={!editable}
            aria-label={`${label} ${step}`}
            aria-pressed={step === value}
            onClick={() => onPick(step)}
            className={cn(
              state,
              "rounded-md border text-[11px] tabular-nums transition",
              big ? "h-8 min-w-8" : span > 30 ? "h-6 min-w-6" : "h-6 min-w-6",
              state === "is-current" ? "border-violet-400 bg-violet-400 text-background" : state === "is-past" ? "border-violet-400/60 bg-violet-400/20" : "text-muted-foreground",
            )}
          >
            {String(step).padStart(pad, "0")}
          </button>
        );
      })}
    </div>
  );
}

function GaugeTrack({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"gauge">>) {
  const { current, max } = computed.gauge(field.key);
  if (max === null || max > 120) return <GaugeBar field={field} computed={computed} values={{}} editable={editable} onOps={onOps} big={big} />;
  return (
    <div title={field.help}>
      <div className="mb-1.5 flex items-baseline gap-2">
        <span className="text-sm font-semibold">{field.label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {current} / {max}
        </span>
      </div>
      <NumberTrack label={field.label} min={0} max={max} value={current} editable={editable} big={big} onPick={(step) => onOps([{ op: "part", key: field.key, part: "current", value: step }])} />
    </div>
  );
}

/** Spirale (7e Mer) : les cases vont du bord au centre, chaque étoile porte un effet. */
function GaugeSpiral(props: FieldProps<FieldOf<"gauge">>) {
  const { field, computed, editable, onOps, big } = props;
  const { current, max } = computed.gauge(field.key);
  if (max === null || max < 1 || max > 60) return <GaugeBar {...props} />;
  const major = field.major ?? 5;
  const { points, size, ratio } = spiralPoints(max, major);
  const stages = spiralStages(field.stages ?? [], max, major);
  const reached = Math.floor(current / major);
  return (
    <div className="sheet-spiral @container" title={field.help}>
      <div className="mb-1.5 flex items-baseline gap-2">
        <span className="text-sm font-semibold">{field.label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {current} / {max}
        </span>
      </div>
      <div className="flex flex-col items-center gap-3 @sm:flex-row">
        <div className={cn("relative w-full shrink-0 @sm:w-[56%]", big ? "max-w-80" : "max-w-64")} style={{ aspectRatio: ratio }}>
          {points.map((point, index) => {
            const on = index < current;
            return (
              <button
                key={index}
                type="button"
                disabled={!editable}
                aria-label={`${field.label} ${index + 1}`}
                aria-pressed={on}
                onClick={() => onOps([{ op: "part", key: field.key, part: "current", value: current === index + 1 ? index : index + 1 }])}
                className={cn("sheet-spiral-step absolute -translate-x-1/2 -translate-y-1/2 rounded-full", point.star && "is-star", on && "is-on")}
                style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%`, width: `${size * (point.star ? 135 : 100)}%`, aspectRatio: 1 }}
              >
                <svg viewBox="-6 -6 112 112" className="block size-full" aria-hidden>
                  {point.star ? <polygon points={SPIRAL_STAR} /> : <circle cx="50" cy="50" r="42" />}
                  {point.star && (
                    <text x="50" y="52" textAnchor="middle" dominantBaseline="middle">
                      {(index + 1) / major}
                    </text>
                  )}
                </svg>
              </button>
            );
          })}
        </div>
        {stages.length > 0 && (
          <ol className="sheet-spiral-stages w-full min-w-0 flex-1 space-y-1.5 text-sm">
            {stages.map((stage, index) => (
              <li key={index} className={cn("flex gap-1.5 leading-tight", index < reached ? "is-reached font-semibold" : "text-muted-foreground")}>
                <span className="font-bold">{index + 1}.</span>
                <span>{stage}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function GaugeField(props: FieldProps<FieldOf<"gauge">>) {
  if (props.field.look === "threshold") return <GaugeThreshold {...props} />;
  if (props.field.look === "diamond") return <GaugeDiamond {...props} />;
  if (props.field.look === "track") return <GaugeTrack {...props} />;
  if (props.field.look === "spiral") return <GaugeSpiral {...props} />;
  if (props.field.aggravated) return <GaugeDamage {...props} />;
  if (props.field.look === "boxes") return <GaugeBoxes {...props} />;
  return <GaugeBar {...props} />;
}

/** Une rangée de cases carrées (Alien) ; toucher la dernière case cochée la vide. */
function BoxRow({ label, count, filled, editable, onPick, big }: { label: string; count: number; filled: number; editable: boolean; onPick: (value: number) => void; big?: boolean }) {
  return (
    <div className="sheet-boxes flex flex-wrap gap-1.5">
      {Array.from({ length: count }, (_, index) => {
        const on = index < filled;
        return (
          <button
            key={index}
            type="button"
            disabled={!editable}
            aria-label={`${label} ${index + 1}`}
            aria-pressed={on}
            onClick={() => onPick(filled === index + 1 ? index : index + 1)}
            className={cn("sheet-box", big ? "size-8" : "size-5", on && "is-on")}
          />
        );
      })}
    </div>
  );
}

/**
 * Jauge de dégâts (Vampire) : une croix par dégât aggravé, puis une barre par
 * dégât superficiel. Toucher une case vide marque un superficiel, une barre le
 * change en aggravé, une croix l'efface.
 */
function GaugeDamage(props: FieldProps<FieldOf<"gauge">>) {
  const t = useTranslations("Characters.sheet");
  const { field, computed, editable, onOps, big } = props;
  const { current, max, aggravated = 0 } = computed.gauge(field.key);
  if (max === null || max < 1 || max > 40) return <GaugeBar {...props} />;
  const pick = (index: number): SheetOp => {
    if (index < aggravated) return { op: "inc", key: field.key, part: "aggravated", by: -1 };
    if (index < current) return { op: "part", key: field.key, part: "aggravated", value: aggravated + 1 };
    return { op: "inc", key: field.key, by: 1 };
  };
  return (
    <div title={field.help}>
      <Label field={field}>
        <span className="tabular-nums">
          {Math.max(0, max - current)} / {max}
        </span>
      </Label>
      <div className="sheet-boxes sheet-damage flex flex-wrap gap-1.5">
        {Array.from({ length: max }, (_, index) => {
          const state = index < aggravated ? "aggravated" : index < current ? "superficial" : "healthy";
          return (
            <button
              key={index}
              type="button"
              disabled={!editable}
              aria-label={t(`damage.${state}`, { label: field.label, box: index + 1 })}
              onClick={() => onOps([pick(index)])}
              className={cn("sheet-box", big ? "size-8" : "size-5", state === "aggravated" && "is-aggravated", state === "superficial" && "is-superficial")}
            />
          );
        })}
      </div>
      {editable && <p className="sheet-damage-hint mt-1 text-[11px] text-muted-foreground">{t("damage.hint")}</p>}
    </div>
  );
}

/** Jauge en cases (Alien) : une case par point, jusqu'au maximum. */
function GaugeBoxes(props: FieldProps<FieldOf<"gauge">>) {
  const { field, computed, editable, onOps, big } = props;
  const { current, max } = computed.gauge(field.key);
  if (max === null || max < 1 || max > 40) return <GaugeBar {...props} />;
  return (
    <div title={field.help}>
      <Label field={field}>
        <span className="tabular-nums">
          {current} / {max}
        </span>
      </Label>
      <BoxRow label={field.label} count={max} filled={current} editable={editable} big={big} onPick={(value) => onOps([{ op: "part", key: field.key, part: "current", value }])} />
    </div>
  );
}

function GaugeBar({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"gauge">>) {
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
  if (field.look === "square") {
    return (
      <div title={field.help}>
        <Label field={field}>
          <span className="tabular-nums">
            {checked} / {max}
          </span>
        </Label>
        <BoxRow label={field.label} count={max} filled={checked} editable={editable} big={big} onPick={(value) => onOps([{ op: "set", key: field.key, value }])} />
      </div>
    );
  }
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
              className={cn(
                "border-2 transition",
                field.look === "diamond" ? "m-0.5 rotate-45 rounded-[2px]" : "rounded-full",
                big ? "size-7" : field.look === "diamond" ? "size-3.5" : "size-4",
                on ? colors.dot : "border-muted-foreground/60",
                editable && "hover:scale-110",
              )}
            />
          );
        })}
      </div>
    </div>
  );
}

function PercentField({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"percent">>) {
  const { value, half, fifth } = computed.percent(field.key);
  if (field.look === "triple") {
    // Case triple (Cthulhu) : le libellé, la valeur, puis la moitié et le cinquième l'un sur l'autre.
    return (
      <div className="grid grid-cols-[3rem_3.5rem_2.25rem] items-center gap-x-1.5" title={field.help}>
        <span className="truncate text-sm font-bold">{field.label}</span>
        {editable ? (
          <CommitInput
            type="number"
            ariaLabel={field.label}
            value={values[field.key] === undefined ? String(value) : String(values[field.key])}
            className="h-10 bg-background px-1 text-center text-lg font-bold md:text-lg"
            onCommit={(next) => onOps([{ op: "set", key: field.key, value: next.trim() === "" ? null : Number(next) }])}
          />
        ) : (
          <span className="rounded-sm border bg-background py-1.5 text-center text-lg font-bold">{value}</span>
        )}
        <span className="flex flex-col gap-0.5 text-center text-[11px] tabular-nums">
          <span className="rounded-sm border bg-background/60">{half}</span>
          <span className="rounded-sm border bg-background/60">{fifth}</span>
        </span>
      </div>
    );
  }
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
      {span <= 120 ? (
        <NumberTrack label={field.label} min={field.min} max={field.max} value={value} editable={editable} big={big} onPick={(step) => onOps([{ op: "set", key: field.key, value: step }])} />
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

/** Les dés d'une réserve narrative : jaunes (maîtrise) puis verts (aptitude). */
function PoolDice({ pool, title }: { pool: { proficiency: number; ability: number }; title?: string }) {
  return (
    <span className="inline-flex gap-0.5 align-middle" title={title}>
      {Array.from({ length: pool.proficiency }, (_, index) => (
        <span key={`p${index}`} className="size-3 rotate-45 rounded-[2px] bg-amber-400 ring-1 ring-amber-700/40" />
      ))}
      {Array.from({ length: pool.ability }, (_, index) => (
        <span key={`a${index}`} className="size-3 rotate-45 rounded-[2px] bg-emerald-500 ring-1 ring-emerald-800/40" />
      ))}
    </span>
  );
}

/** Une colonne calculée : la compétence nommée dans la ligne donne sa réserve, sa valeur, sa moitié ou son cinquième. */
function ComputedCell({ table, column, row, computed }: { table: FieldOf<"table">; column: FieldOf<"table">["columns"][number]; row: TableRow; computed: ComputedSheet }) {
  const t = useTranslations("Characters.sheet");
  const source = table.columns.find((item) => item.key === column.from?.column);
  const name = source ? row[source.key] : undefined;
  const found = source?.suggest && typeof name === "string" ? computed.skillByLabel(source.suggest, name) : null;
  if (!found) return <span className="px-1 text-muted-foreground">—</span>;
  if (found.pool) return <span className="px-1"><PoolDice pool={found.pool} title={t("pool", { proficiency: found.pool.proficiency, ability: found.pool.ability })} /></span>;
  const part = column.from?.part ?? "total";
  const value = part === "half" ? found.half : part === "fifth" ? found.fifth : found.total;
  return <span className="px-1 font-semibold tabular-nums">{value ?? "—"}</span>;
}

/** Une colonne de tableau en ronds ; toucher le dernier rond coché l'enlève. */
function DotsCell({ label, value, max, editable, onPick }: { label: string; value: number; max: number; editable: boolean; onPick: (value: number) => void }) {
  return (
    <span className="sheet-dots-cell flex shrink-0 gap-0.5" role="group" aria-label={`${label} : ${value} / ${max}`}>
      {Array.from({ length: max }, (_, index) => (
        <button
          key={index}
          type="button"
          disabled={!editable}
          aria-label={`${label} ${index + 1}`}
          aria-pressed={index < value}
          onClick={() => onPick(value === index + 1 ? index : index + 1)}
          className={cn("size-3 rounded-full border-[1.5px]", index < value ? "border-primary bg-primary" : "border-muted-foreground/60 bg-background")}
        />
      ))}
    </span>
  );
}

/**
 * Un tableau en blocs (Disciplines de Vampire) : dans l'en-tête, la première
 * colonne et les ronds ; dessous, les autres colonnes puis le détail.
 */
function TableBlocks({ field, values, editable, onOps }: FieldProps<FieldOf<"table">>) {
  const t = useTranslations("Characters.sheet");
  const rows = Array.isArray(values[field.key]) ? (values[field.key] as TableRow[]) : [];
  const write = (next: TableRow[]) => onOps([{ op: "set", key: field.key, value: next }]);
  const shown = field.columns.filter((column) => !column.hidden && !column.from);
  const title = shown.find((column) => column.type === "text" && column.key !== field.detail) ?? shown[0];
  const dots = shown.filter((column) => column.type === "dots");
  const rest = shown.filter((column) => column !== title && column.type !== "dots");
  return (
    <div>
      <Label field={field} />
      {rows.length === 0 && <p className="text-xs text-muted-foreground">{t("emptyTable")}</p>}
      <ul className="sheet-table-blocks grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row, rowIndex) => {
          const text = (key: string) => (row[key] === undefined ? "" : String(row[key]));
          const update = (key: string, value: string | number | null) =>
            write(rows.map((item, index) => {
              if (index !== rowIndex) return item;
              const { [key]: _before, ...others } = item;
              return (value === null || value === "" ? others : { ...item, [key]: value }) as TableRow;
            }));
          return (
            <li key={row.id} className="sheet-table-block min-w-0 rounded-lg border">
              <div className="sheet-table-block-head flex items-center gap-2 border-b px-2 py-1">
                {editable ? (
                  <CommitInput ariaLabel={title.label} placeholder={title.label} value={text(title.key)} className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-1 font-semibold shadow-none" onCommit={(next) => update(title.key, next)} />
                ) : (
                  <span className="min-w-0 flex-1 truncate py-1 font-semibold">{text(title.key) || "—"}</span>
                )}
                {dots.map((column) => (
                  <DotsCell key={column.key} label={`${text(title.key) || title.label}, ${column.label}`} value={typeof row[column.key] === "number" ? (row[column.key] as number) : 0} max={column.max ?? 5} editable={editable} onPick={(value) => update(column.key, value || null)} />
                ))}
                {editable && (
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("removeRow")} onClick={() => write(rows.filter((_, index) => index !== rowIndex))}>
                    <X />
                  </Button>
                )}
              </div>
              {rest.map((column) =>
                editable ? (
                  <CommitInput
                    key={column.key}
                    multiline={column.multiline}
                    ariaLabel={column.label}
                    placeholder={column.label}
                    value={text(column.key)}
                    className={cn("rounded-none border-transparent bg-transparent px-3 shadow-none", column.multiline ? "field-sizing-content min-h-16 resize-none py-2" : "h-8")}
                    onCommit={(next) => update(column.key, next)}
                  />
                ) : text(column.key) ? (
                  <p key={column.key} className="whitespace-pre-wrap px-3 py-2 text-sm">{text(column.key)}</p>
                ) : null,
              )}
            </li>
          );
        })}
      </ul>
      {editable && (
        <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => write([...rows, { id: newRowId() }])}>
          <Plus /> {t("addRow")}
        </Button>
      )}
    </div>
  );
}

function TableField(props: FieldProps<FieldOf<"table">>) {
  return props.field.look === "blocks" ? <TableBlocks {...props} /> : <TableRows {...props} />;
}

function TableRows({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"table">>) {
  const t = useTranslations("Characters.sheet");
  const locale = useLocale();
  const rows = Array.isArray(values[field.key]) ? (values[field.key] as TableRow[]) : [];
  const suggestions = new Map(field.columns.filter((column) => column.suggest).map((column) => [column.key, skillNames(computed, values, column.suggest!, locale)]));
  const write = (next: TableRow[]) => onOps([{ op: "set", key: field.key, value: next }]);
  // La colonne « détail » s'écrit sous sa ligne, sur toute la largeur.
  const detail = field.detail ? field.columns.find((column) => column.key === field.detail) : undefined;
  const shown = field.columns.filter((column) => !column.hidden);
  const columns = detail ? shown.filter((column) => column !== detail) : shown;
  const span = columns.length + (editable ? 1 : 0);
  return (
    <div>
      <Label field={field} />
      <div className="sheet-table overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              {columns.map((column) => (
                <th key={column.key} className={cn("px-2 py-1.5 text-left font-medium", !column.width && "min-w-36")} style={column.width ? { width: column.width } : undefined}>
                  {column.label}
                </th>
              ))}
              {editable && <th className="w-8" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => {
              const update = (columnKey: string, value: string | number | boolean | null) =>
                write(rows.map((item, index) => (index === rowIndex ? (value === null || value === "" ? Object.fromEntries(Object.entries(item).filter(([key]) => key !== columnKey)) as TableRow : { ...item, [columnKey]: value }) : item)));
              const detailText = detail && typeof row[detail.key] === "string" ? (row[detail.key] as string) : "";
              return (
              <Fragment key={row.id}>
              <tr className="border-t">
                {columns.map((column) => {
                  const cell = row[column.key];
                  if (column.from) {
                    return (
                      <td key={column.key} className="px-1 py-1.5 align-top">
                        <ComputedCell table={field} column={column} row={row} computed={computed} />
                      </td>
                    );
                  }
                  return (
                    <td key={column.key} className="px-1 py-1 align-top">
                      {column.type === "dots" ? (
                        <span className="flex h-8 items-center px-1">
                          <DotsCell label={column.label} value={typeof cell === "number" ? cell : 0} max={column.max ?? 5} editable={editable} onPick={(value) => update(column.key, value || null)} />
                        </span>
                      ) : !editable ? (
                        <span className={cn("px-1", column.type === "dice" && "font-mono", column.multiline && "whitespace-pre-wrap")}>{cell === true ? "✓" : cell === false || cell === undefined ? "" : String(cell)}</span>
                      ) : column.type === "checkbox" ? (
                        <input type="checkbox" className="size-4" checked={cell === true} onChange={() => update(column.key, cell === true ? null : true)} aria-label={column.label} />
                      ) : column.type === "select" ? (
                        <select value={typeof cell === "string" ? cell : ""} onChange={(event) => update(column.key, event.target.value || null)} className="h-8 w-full rounded-md border bg-background px-1 text-sm" aria-label={column.label}>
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
                          onCommit={(next) => update(column.key, column.type === "number" ? (next.trim() === "" ? null : Number(next.replace(",", "."))) : next)}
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
              {detail && (editable || detailText) && (
                <tr>
                  <td colSpan={span} className="px-2 pb-2 pt-0">
                    {editable ? (
                      <CommitInput
                        multiline
                        ariaLabel={detail.label}
                        placeholder={detail.label}
                        value={detailText}
                        className="field-sizing-content min-h-8 resize-none border-dashed bg-transparent py-1 text-xs shadow-none"
                        onCommit={(next) => update(detail.key, next)}
                      />
                    ) : (
                      <ul className="list-disc space-y-0.5 pl-6 text-xs text-muted-foreground">
                        {detailText.split("\n").filter((line) => line.trim()).map((line, index) => (
                          <li key={index}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              )}
              </Fragment>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={span} className="px-2 py-3 text-center text-xs text-muted-foreground">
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
  // Par groupe, puis par ordre alphabétique, colonne par colonne : on lit de haut en bas.
  const groups = groupSkillRows(skillRows(field, value), locale);
  const rankMax = field.rankMax ?? (field.mode === "bonus" ? 2 : 5);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newStat, setNewStat] = useState("");
  const [newGroup, setNewGroup] = useState("");
  // Les groupes du modèle, proposés pour une compétence ajoutée.
  const groupOptions = [...new Set(field.rows.map((row) => row.group).filter((group): group is string => Boolean(group)))];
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
      const row = { key, label: clean, ...(newStat ? { stat: newStat } : {}), ...(newGroup ? { group: newGroup } : {}) };
      onOps([{ op: "set", key: field.key, value: { ...value, extra: [...(value.extra ?? []), row] } }]);
    }
    setAdding(false);
    setNewLabel("");
    setNewStat("");
    setNewGroup("");
  };
  const statLabel = (key?: string) => {
    if (!key) return "";
    const stat = computed.fields.get(key);
    return stat ? stat.label.slice(0, 3) : "";
  };
  const mark = (row: SkillRowValue) => <SkillMark skills={field} row={row} value={value} editable={editable} onOps={onOps} />;
  const removeButton = (row: SkillRowValue) =>
    editable && value.extra?.some((item) => item.key === row.key) ? (
      <button
        type="button"
        aria-label={t("removeRow")}
        className="text-muted-foreground hover:text-foreground"
        onClick={() => onOps([{ op: "set", key: field.key, value: { ...value, extra: (value.extra ?? []).filter((item) => item.key !== row.key), marked: (value.marked ?? []).filter((key) => key !== row.key) } }])}
      >
        <X className="size-3" />
      </button>
    ) : null;
  const line = (row: SkillRowValue) => {
    const result = computed.skill(field.key, row.key);
    if (field.mode === "rank") {
      return (
        <li key={row.key} className="break-inside-avoid">
          <SkillRankLine skills={field} row={row} label={row.label} computed={computed} values={values} editable={editable} onOps={onOps} big={big} extra={removeButton(row)} />
        </li>
      );
    }
    return (
      <li key={row.key} className={cn("flex break-inside-avoid items-center gap-2 text-sm", big ? "py-0.5" : "py-px")}>
              {mark(row)}
              {field.mode !== "percent" && <RankDots skills={field} row={row} label={row.label} result={result} rankMax={rankMax} editable={editable} onOps={onOps} big={big} />}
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
                  <span className="w-14 whitespace-nowrap text-right text-xs text-muted-foreground">
                    {result.half} · {result.fifth}
                  </span>
                </span>
              ) : result.pool ? (
                <PoolDice pool={result.pool} title={t("pool", { proficiency: result.pool.proficiency, ability: result.pool.ability })} />
              ) : (
                <ComputedNumber
                  node={`${field.key}.${row.key}`}
                  value={result.total ?? 0}
                  display={skillTotal(field, result.total)}
                  editable={editable}
                  overridden={computed.overridden(`${field.key}.${row.key}`)}
                  onOps={onOps}
                  className="group/field w-10 justify-end font-semibold tabular-nums"
                />
              )}
              {removeButton(row)}
            </li>
    );
  };

  // Rangée dans le bloc de chaque caractéristique : rien à afficher ici.
  if (field.look === "nested") return null;
  const adder = (
    editable && field.custom && (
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
            {groupOptions.length > 0 && (
              <select value={newGroup} onChange={(event) => setNewGroup(event.target.value)} aria-label={t("skillGroup")} className="h-8 rounded-md border bg-background px-2 text-sm">
                <option value="">{t("skillNoGroup")}</option>
                {groupOptions.map((group) => (
                  <option key={group} value={group}>
                    {group}
                  </option>
                ))}
              </select>
            )}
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
      )
  );

  if (field.look === "columns") {
    // Une colonne par groupe (Vampire), dans l'ordre du modèle.
    return (
      <div>
        <Label field={field} />
        <div className="sheet-skill-columns grid gap-x-8 gap-y-4 md:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
          {groups.map(({ group, rows: groupRows }) => (
            <div key={group ?? "_"} className="min-w-0">
              {group && <div className="sheet-skill-group-title mb-1 border-b text-xs font-bold uppercase tracking-wide text-muted-foreground">{group}</div>}
              <ul>{groupRows.map(line)}</ul>
            </div>
          ))}
        </div>
        {adder}
      </div>
    );
  }

  if (field.look === "table") {
    // Tableau (Star Wars) : compétence, rangs, réserve ; une rangée de titre par groupe.
    return (
      <div>
        <Label field={field} />
        <div className="sheet-skills-table overflow-x-auto rounded-lg border">
          <table className="w-full table-fixed text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium">{field.label}</th>
                {field.mode !== "percent" && <th className="w-[4.75rem] px-1 py-1.5 text-center font-medium sm:w-24">{t("ranks")}</th>}
                {field.mode !== "rank" && <th className="w-20 px-1 py-1.5 text-center font-medium sm:w-28">{field.mode === "pool" ? t("dicePool") : field.mode === "percent" ? t("value") : t("total")}</th>}
              </tr>
            </thead>
            <tbody>
              {groups.map(({ group, rows: groupRows }) => (
                <Fragment key={group ?? "_"}>
                  {group && (
                    <tr className="sheet-skill-group">
                      <td colSpan={3} className="bg-muted px-2 py-1 text-xs font-bold uppercase">{group}</td>
                    </tr>
                  )}
                  {groupRows.map((row) => {
                    const result = computed.skill(field.key, row.key);
                    return (
                      <tr key={row.key} className="border-t">
                        <td className="px-1.5 py-1 sm:px-2">
                          <span className="flex items-center gap-2">
                            {mark(row)}
                            <span className="min-w-0 flex-1 truncate">
                              {row.label}
                              {row.stat && <span className="ml-1 text-xs text-muted-foreground">({statLabel(row.stat)})</span>}
                            </span>
                            {removeButton(row)}
                          </span>
                        </td>
                        {field.mode !== "percent" && (
                          <td className="px-1.5 py-1 sm:px-2">
                            <span className="flex justify-center">
                              <RankDots skills={field} row={row} label={row.label} result={result} rankMax={rankMax} editable={editable} onOps={onOps} big={big} />
                            </span>
                          </td>
                        )}
                        {field.mode !== "rank" && <td className="px-2 py-1 text-center">
                          {result.pool ? (
                            <PoolDice pool={result.pool} title={t("pool", { proficiency: result.pool.proficiency, ability: result.pool.ability })} />
                          ) : (
                            <span className="font-semibold tabular-nums">{field.mode === "percent" ? result.rank : skillTotal(field, result.total)}</span>
                          )}
                        </td>}
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {adder}
      </div>
    );
  }

  return (
    <div>
      <Label field={field} />
      {groups.map(({ group, rows: groupRows }) => {
        const info = group ? field.groups?.find((item) => item.group === group) : undefined;
        if (info?.approaches?.length || info?.hint) {
          // L5A : la famille de compétences, sa phrase, puis ses approches et la valeur de leur anneau.
          return (
            <div key={group} className="sheet-skill-family mt-3 grid gap-x-4 gap-y-1 first:mt-0 sm:grid-cols-[minmax(0,1fr)_8.5rem]" data-group={group}>
              <div className="min-w-0">
                <div className="sheet-skill-group-title mb-1 flex flex-wrap items-baseline justify-between gap-x-2 border-b text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  <span>{group}</span>
                  {field.mode !== "percent" && <span className="font-medium normal-case">{t("ranks")}</span>}
                </div>
                {info.hint && <p className="sheet-skill-hint mb-1 text-xs italic text-muted-foreground">{info.hint}</p>}
                <ul>{groupRows.map(line)}</ul>
              </div>
              {info.approaches?.length ? (
                <div className="min-w-0">
                  <div className="sheet-skill-group-title mb-1 border-b text-xs font-bold uppercase tracking-wide text-muted-foreground">{t("approaches")}</div>
                  <ul className="space-y-0.5">
                    {info.approaches.map((approach) => {
                      const stat = computed.fields.get(approach.stat);
                      const color = stat?.type === "stat" ? stat.color : undefined;
                      return (
                        <li key={approach.label} className="flex items-center gap-2 text-sm" title={stat?.label}>
                          <span className="min-w-0 flex-1 truncate">{approach.label}</span>
                          <span className="sheet-approach-value flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: ringColor(color) }}>
                            {formulaNumber(computed.value(approach.stat))}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          );
        }
        return (
          <div key={group ?? "_"} className={cn(group && "mt-3")}>
            {group && <div className="sheet-skill-group-title mb-1 border-b text-xs font-bold uppercase tracking-wide text-muted-foreground">{group}</div>}
            <ul className={cn(groupRows.length > 8 && "gap-x-6 sm:columns-2", groupRows.length > 24 && "xl:columns-3")}>{groupRows.map(line)}</ul>
          </div>
        );
      })}
      {adder}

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
    <div className="@container">
      <Label field={field}>
        <span>{cards.length}</span>
      </Label>
      <div className="grid gap-2 @md:grid-cols-2">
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

/** La case d'une ligne de compétence : réussite à noter (Cthulhu), compétence favorite (L'Anneau Unique)… */
function SkillMark({ skills, row, value, editable, onOps }: { skills: FieldOf<"skills">; row: SkillRowValue; value: SkillsValue; editable: boolean; onOps: (ops: SheetOp[]) => void }) {
  const t = useTranslations("Characters.sheet");
  if (!skills.marks) return null;
  const marked = new Set(value.marked ?? []);
  const on = marked.has(row.key);
  return (
    <button
      type="button"
      disabled={!editable}
      aria-label={skills.marksLabel ? `${row.label} : ${skills.marksLabel}` : t("skillMark", { skill: row.label })}
      title={skills.marksLabel}
      aria-pressed={on}
      onClick={() => {
        const next = new Set(marked);
        if (next.has(row.key)) next.delete(row.key);
        else next.add(row.key);
        onOps([{ op: "set", key: skills.key, value: { ...value, marked: [...next] } }]);
      }}
      className={cn("sheet-mark relative flex size-3.5 shrink-0 items-center justify-center rounded-[2px] border-[1.5px] border-foreground/70 bg-background text-[11px] leading-none", on && "is-on")}
    >
      {on && <span className="sheet-mark-check">✓</span>}
    </button>
  );
}

/** Le rang d'une compétence saisi en nombre, quand il dépasse ce que des points montrent bien. */
function RankNumber({ skills, row, label, rank, editable, onOps }: { skills: FieldOf<"skills">; row: SkillRowValue; label: string; rank: number; editable: boolean; onOps: (ops: SheetOp[]) => void }) {
  if (!editable) return <span className="sheet-rank-number w-7 shrink-0 text-center font-semibold tabular-nums">{rank}</span>;
  return (
    <CommitInput
      type="number"
      ariaLabel={label}
      value={String(rank)}
      className="sheet-rank-number h-6 w-10 shrink-0 border-transparent bg-transparent p-0 text-center text-sm font-semibold shadow-none md:text-sm dark:bg-transparent"
      onCommit={(next) => onOps([{ op: "rank", key: skills.key, row: row.key, value: next.trim() === "" ? null : Number(next) }])}
    />
  );
}

/** La précision d'une compétence (spécialité de Vampire), écrite sur la ligne pointillée. */
function SkillNote({ skills, row, label, note, editable, onOps }: { skills: FieldOf<"skills">; row: SkillRowValue; label: string; note: string; editable: boolean; onOps: (ops: SheetOp[]) => void }) {
  if (!editable) return <span className="sheet-skill-note min-w-0 flex-1 truncate border-b border-dotted" title={note || undefined}>{note}</span>;
  return (
    <CommitInput
      ariaLabel={skills.notesLabel ? `${skills.notesLabel} : ${label}` : label}
      value={note}
      className="sheet-skill-note h-6 min-w-0 flex-1 rounded-none border-0 border-b border-dotted bg-transparent px-1 py-0 text-xs shadow-none md:text-xs dark:bg-transparent"
      onCommit={(next) => onOps([{ op: "note", key: skills.key, row: row.key, value: next.trim() || null }])}
    />
  );
}

/** Une compétence au rang seul : case, nom, puis rangs en points (jusqu'à 6) ou en nombre. */
function SkillRankLine({ skills, row, label, computed, values, editable, onOps, big, extra }: {
  skills: FieldOf<"skills">;
  row: SkillRowValue;
  label: string;
  computed: ComputedSheet;
  values: SheetValues;
  editable: boolean;
  onOps: (ops: SheetOp[]) => void;
  big?: boolean;
  extra?: React.ReactNode;
}) {
  const result = computed.skill(skills.key, row.key);
  const rankMax = skills.rankMax ?? 5;
  const value = (values[skills.key] as SkillsValue | undefined) ?? { ranks: {} };
  const templateRow = skills.rows.find((item) => item.key === row.key);
  const strong = templateRow?.strong;
  // Une ligne calculée (compétence de base de Te Deum) suit sa caractéristique : elle ne se saisit pas.
  // En mode expérience, le rang monte en payant.
  const experience = useExperience();
  const xp = Boolean(editable && experience?.rules.skills === skills.key);
  const rankEditable = editable && !templateRow?.formula && !xp;
  return (
    <div className={cn("sheet-skill-line flex items-center gap-2 text-sm", big ? "py-0.5" : "py-px")}>
      <SkillMark skills={skills} row={row} value={value} editable={editable} onOps={onOps} />
      <span className={cn("min-w-0 truncate", rankMax > 6 ? "sheet-skill-dotted flex-1" : skills.notes ? "shrink-0" : "flex-1", strong && "font-semibold underline underline-offset-2")}>{label}</span>
      {skills.notes && <SkillNote skills={skills} row={row} label={label} note={value.notes?.[row.key] ?? ""} editable={editable} onOps={onOps} />}
      {rankMax > 6 ? (
        <RankNumber skills={skills} row={row} label={label} rank={result.rank} editable={rankEditable} onOps={onOps} />
      ) : (
        <RankDots skills={skills} row={row} label={label} result={result} rankMax={rankMax} editable={rankEditable} onOps={onOps} big={big} />
      )}
      {xp && <SkillRaise skills={skills} rowKey={row.key} label={label} />}
      {extra}
    </div>
  );
}

/** Un nombre dans un losange (L'Anneau Unique). */
function Diamond({ children, size = "md", strong }: { children: React.ReactNode; size?: "sm" | "md" | "lg" | "xl"; strong?: boolean }) {
  return (
    <span className={cn("sheet-diamond", `is-${size}`, strong && "is-strong")}>
      <span className="relative flex items-center justify-center">{children}</span>
    </span>
  );
}

/** Un nombre dans un cercle tracé au pinceau (un ensō, L5A). */
function Enso({ children, size = "md" }: { children: React.ReactNode; size?: "sm" | "md" | "lg" | "xl"; strong?: boolean }) {
  return (
    <span className={cn("sheet-enso", `is-${size}`)}>
      <svg viewBox="0 0 64 64" aria-hidden className="absolute inset-0 size-full">
        <circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeDasharray="147 164" transform="rotate(-70 32 32)" opacity=".85" />
        <circle cx="32" cy="32" r="24.5" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="80 164" transform="rotate(40 32 32)" opacity=".45" />
      </svg>
      <span className="relative flex items-center justify-center">{children}</span>
    </span>
  );
}

const RING_COLORS: Record<string, string> = {
  green: "#5f7f58",
  red: "#b4443a",
  amber: "#c46f35",
  violet: "#8b78a8",
  cyan: "#4a7d9b",
  slate: "#2e2e2b",
};
function ringColor(color: string | undefined): string {
  return RING_COLORS[color ?? "slate"] ?? RING_COLORS.slate;
}

/** Losange (L'Anneau Unique) : la valeur en petit, le modificateur (seuil de réussite) en grand, puis les compétences liées. */
function StatDiamond({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
  const t = useTranslations("Characters.sheet");
  const { value, mod } = computed.stat(field.key);
  const nested = (field.with ?? [])
    .map((key) => computed.fields.get(key))
    .filter((item): item is FieldOf<"skills"> => item?.type === "skills");
  return (
    <div className="group/field" title={field.help}>
      <div className="sheet-block-title mb-2 text-center text-base font-bold">{field.label}</div>
      <div className="mb-2 flex items-center justify-center gap-2">
        <div className="flex flex-col items-center gap-0.5">
          <span className="sheet-shape-label text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t("value")}</span>
          <Diamond size="md">
            <span className="font-bold tabular-nums">{value}</span>
          </Diamond>
          {editable && (
            <span className="flex">
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`${field.label} −`} onClick={() => onOps([{ op: "inc", key: field.key, by: -1 }])}>
                <Minus />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`${field.label} +`} onClick={() => onOps([{ op: "inc", key: field.key, by: 1 }])}>
                <Plus />
              </Button>
            </span>
          )}
        </div>
        {mod !== null && (
          <div className="flex flex-col items-center gap-0.5">
            <Diamond size={big ? "xl" : "lg"} strong>
              <ComputedNumber node={`${field.key}.mod`} value={mod} display={String(mod)} editable={editable} overridden={computed.overridden(`${field.key}.mod`)} onOps={onOps} className="text-2xl font-bold tabular-nums" />
            </Diamond>
            {field.modLabel && <span className="sheet-shape-label max-w-28 text-center text-[10px] font-semibold uppercase leading-tight tracking-wide text-muted-foreground">{field.modLabel}</span>}
          </div>
        )}
      </div>
      {nested.map((skills) =>
        // L'ordre du modèle, pas l'ordre alphabétique : c'est celui de la feuille.
        skillRows(skills, values[skills.key])
          .filter((row) => row.stat === field.key)
          .map((row) => (
            <SkillLine key={`${skills.key}.${row.key}`} skills={skills} row={row} label={skills.nestedLabel ?? row.label} computed={computed} values={values} editable={editable} onOps={onOps} big={big} />
          )),
      )}
    </div>
  );
}

/** Anneau (L5A) : un disque de couleur, la valeur au centre, le signe en médaille. */
function StatRing({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
  const { value } = computed.stat(field.key);
  const color = ringColor(field.color);
  return (
    <div className="group/field flex flex-col items-center gap-1 text-center" title={field.help} style={{ "--ring": color } as React.CSSProperties}>
      <span className={cn("sheet-ring relative flex items-center justify-center rounded-full", big ? "size-20" : "size-[4.5rem]")} style={{ background: color }}>
        <span className="flex size-11 items-center justify-center rounded-full bg-background text-2xl font-bold tabular-nums text-foreground">{value}</span>
        {field.glyph && (
          <span className="sheet-ring-glyph absolute -right-1 -top-1 flex size-6 items-center justify-center rounded-full border-[1.5px] bg-background text-xs font-semibold" style={{ borderColor: color, color }}>
            {field.glyph}
          </span>
        )}
      </span>
      <span className="text-sm font-bold" style={{ color }}>{field.label}</span>
      {editable && (
        <span className="-mt-1 flex">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`${field.label} −`} onClick={() => onOps([{ op: "inc", key: field.key, by: -1 }])}>
            <Minus />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`${field.label} +`} onClick={() => onOps([{ op: "inc", key: field.key, by: 1 }])}>
            <Plus />
          </Button>
        </span>
      )}
    </div>
  );
}

/** Un cadran octogonal entre deux crochets (Alien). */
function Octagon({ children, size = "md" }: { children: React.ReactNode; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={cn("sheet-octagon", `is-${size}`)}>
      <svg viewBox="0 0 64 64" aria-hidden>
        <polygon points={OCTAGON_FILL} />
        <path d={OCTAGON_EDGE} />
      </svg>
      <span className="sheet-octagon-value">{children}</span>
    </span>
  );
}

/** Le nombre d'un cadran, saisi sur place. */
function OctagonInput({ label, value, display, placeholder, editable, onCommit }: { label: string; value: string; display?: string; placeholder?: string; editable: boolean; onCommit: (value: number | null) => void }) {
  if (!editable) return <>{display ?? value}</>;
  return (
    <CommitInput
      type="number"
      ariaLabel={label}
      value={value}
      placeholder={placeholder}
      className="sheet-octagon-input"
      onCommit={(next) => {
        const number = Number(next.replace(",", "."));
        if (next.trim() === "") onCommit(null);
        else if (Number.isFinite(number)) onCommit(number);
      }}
    />
  );
}

/** L'attribut dans son cadran, son nom dessous. */
function OctagonStat({ field, computed, editable, onOps }: FieldProps<FieldOf<"stat">>) {
  const { value } = computed.stat(field.key);
  return (
    <div className="sheet-octagon-stat" title={field.help}>
      <Octagon size="lg">
        <OctagonInput label={field.label} value={String(value)} editable={editable} onCommit={(next) => onOps([{ op: "set", key: field.key, value: next }])} />
      </Octagon>
      <span className="sheet-octagon-label">{field.label}</span>
    </div>
  );
}

/** Les compétences d'un attribut, chacune sur sa plaque : le niveau dans le cadran, les dés à lancer sous le nom. */
function OctagonSkills({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"stat">>) {
  return (field.with ?? [])
    .map((key) => computed.fields.get(key))
    .filter((item): item is FieldOf<"skills"> => item?.type === "skills")
    .flatMap((skills) =>
      skillRows(skills, values[skills.key])
        .filter((row) => row.stat === field.key)
        .map((row) => {
          const { rank, total } = computed.skill(skills.key, row.key);
          return (
            <div key={`${skills.key}.${row.key}`} className="sheet-plate is-skill">
              <span className="sheet-plate-label">
                {row.label}
                {skills.mode !== "rank" && <small className="sheet-plate-dice">{skillTotal(skills, total)}</small>}
              </span>
              <Octagon size="sm">
                <OctagonInput label={row.label} value={String(rank)} editable={editable} onCommit={(next) => onOps([{ op: "rank", key: skills.key, row: row.key, value: next }])} />
              </Octagon>
            </div>
          );
        }),
    );
}

/** Cadran (Alien) : l'attribut, puis ses compétences. */
function StatOctagon(props: FieldProps<FieldOf<"stat">>) {
  return (
    <div className="sheet-octagon-block">
      <OctagonStat {...props} />
      {props.field.with?.length ? (
        <div className="sheet-compass-group">
          <OctagonSkills {...props} />
        </div>
      ) : null}
    </div>
  );
}

/** Les quatre attributs en losange, chacun bordé de ses compétences (Alien) ; sur une place étroite, les compétences passent dessous. */
export function CompassStats({ fields, computed, values, editable, onOps, onSelect, selectedKey }: {
  fields: FieldOf<"stat">[];
  computed: ComputedSheet;
  values: SheetValues;
  editable: (key: string) => boolean;
  onOps: (ops: SheetOp[]) => void;
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
}) {
  const props = (field: FieldOf<"stat">) => ({ field, computed, values, onOps });
  // Les compétences suivent leur propre droit de modification, pas celui de l'attribut.
  const canRank = (field: FieldOf<"stat">) => (field.with ?? []).every((key) => editable(key));
  return (
    <div className="sheet-compass">
      <div className="sheet-compass-grid">
        <div className="sheet-compass-core">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <path d="M50 20L20 50L50 80L80 50Z" vectorEffect="non-scaling-stroke" />
          </svg>
          {fields.map((field, index) => (
            <div
              key={field.key}
              className={cn(`is-${COMPASS_SIDES[index]}`, selectedKey === field.key && "outline outline-2 outline-primary", onSelect && "cursor-pointer")}
              onClickCapture={onSelect ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                onSelect(field.key);
              } : undefined}
            >
              <OctagonStat {...props(field)} editable={editable(field.key)} />
            </div>
          ))}
        </div>
        {fields.map((field, index) => (
          <div key={field.key} className={`sheet-compass-side is-${COMPASS_SIDES[index]}`}>
            <span className="sheet-compass-title">{field.label}</span>
            <div className="sheet-compass-group">
              <OctagonSkills {...props(field)} editable={!onSelect && canRank(field)} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Les cinq anneaux en pentagone (L5A) ; sur téléphone, sur une ligne. */
export function PentagonStats({ fields, computed, values, editable, onOps, onSelect, selectedKey }: {
  fields: FieldOf<"stat">[];
  computed: ComputedSheet;
  values: SheetValues;
  editable: (key: string) => boolean;
  onOps: (ops: SheetOp[]) => void;
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
}) {
  // Sommet, puis gauche, droite, bas gauche, bas droite (l'ordre de la feuille : Air, Terre, Feu, Eau, Vide).
  const places = ["sm:left-1/2 sm:top-0", "sm:left-[15%] sm:top-[29%]", "sm:left-[85%] sm:top-[29%]", "sm:left-[29%] sm:top-[72%]", "sm:left-[71%] sm:top-[72%]"];
  return (
    <div className="sheet-pentagon relative mx-auto mb-3 flex flex-wrap justify-center gap-3 sm:block sm:h-72 sm:w-full sm:max-w-80">
      <span aria-hidden className="sheet-pentagon-circle absolute left-1/2 top-[54%] hidden aspect-square w-[65%] max-w-52 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-dashed border-border sm:block" />
      {fields.map((field, index) => (
        <div
          key={field.key}
          className={cn("sm:absolute sm:-translate-x-1/2", places[index], selectedKey === field.key && "rounded-full outline outline-2 outline-primary", onSelect && "cursor-pointer")}
          onClickCapture={onSelect ? (event) => {
            event.preventDefault();
            event.stopPropagation();
            onSelect(field.key);
          } : undefined}
        >
          <StatRing field={field} computed={computed} values={values} editable={editable(field.key)} onOps={onOps} />
        </div>
      ))}
    </div>
  );
}

/** Le bouton du mode expérience sous le titre du bandeau. */
function BandRaise({ field, value }: { field: FieldOf<"stat">; value: number }) {
  const experience = useExperience();
  if (!experience?.rules.pools[field.key]) return null;
  return (
    <div>
      <StatRaise field={field} value={value} />
    </div>
  );
}

/** Bandeau (Te Deum) : la caractéristique, ses champs (dé, dé négatif, expérience), puis ses compétences en colonnes. */
function StatBand({ field, computed, values, editable, onOps, big }: FieldProps<FieldOf<"stat">>) {
  const { value } = computed.stat(field.key);
  const extras = (field.extras ?? []).map((key) => computed.fields.get(key)).filter((item): item is SheetField => Boolean(item));
  const nested = (field.with ?? [])
    .map((key) => computed.fields.get(key))
    .filter((item): item is FieldOf<"skills"> => item?.type === "skills");
  return (
    <div className="sheet-band grid overflow-hidden rounded-xl border bg-background/60 sm:grid-cols-[14rem_minmax(0,1fr)]" title={field.help}>
      <div className="flex flex-col gap-2 border-b p-3 sm:border-b-0 sm:border-r">
        <div className="flex flex-wrap items-center gap-1">
          <span className="sheet-band-title min-w-0 text-lg font-bold">{field.label}</span>
          <span className="text-lg font-bold">(</span>
          <StatStepper field={field} value={value} editable={editable} onOps={onOps} raiseApart className="min-w-5 text-center text-lg font-bold tabular-nums" />
          <span className="text-lg font-bold">)</span>
        </div>
        {editable && <BandRaise field={field} value={value} />}
        <SectionTitleContext.Provider value={null}>
          <div className="sheet-band-extras grid grid-cols-2 gap-2">
            {extras.map((extra) => (
              <div key={extra.key} className={cn(extra.type === "number" && "col-span-2")}>
                <SheetFieldView field={extra} computed={computed} values={values} editable={editable} onOps={onOps} big={big} />
              </div>
            ))}
          </div>
        </SectionTitleContext.Provider>
      </div>
      <div className="p-3">
        {nested.map((skills) => (
          <ul key={skills.key} className="gap-x-5 sm:columns-2 2xl:columns-3">
            {skillRows(skills, values[skills.key])
              .filter((row) => row.stat === field.key)
              .map((row) => (
                <li key={row.key} className="break-inside-avoid">
                  <SkillLine skills={skills} row={row} label={row.label} computed={computed} values={values} editable={editable} onOps={onOps} big={big} />
                </li>
              ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

/** Jauge en losanges (L'Anneau Unique) : le maximum, puis la valeur actuelle en grand avec − et +. */
function GaugeDiamond({ field, computed, editable, onOps, big }: FieldProps<FieldOf<"gauge">>) {
  const t = useTranslations("Characters.sheet");
  const { current, max } = computed.gauge(field.key);
  return (
    <div className="flex items-end justify-center gap-3" title={field.help}>
      <div className="flex flex-col items-center gap-1">
        <Diamond size="md">
          {editable && field.max === undefined ? (
            <CommitInput
              type="number"
              ariaLabel={`${field.label} : ${t("max")}`}
              value={max === null ? "" : String(max)}
              className="h-8 w-12 border-transparent bg-transparent p-0 text-center font-bold shadow-none md:text-base dark:bg-transparent"
              onCommit={(next) => onOps([{ op: "part", key: field.key, part: "max", value: Number(next) || 0 }])}
            />
          ) : (
            <span className="font-bold tabular-nums">{max ?? "—"}</span>
          )}
        </Diamond>
        <span className="sheet-shape-label text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t("max")}</span>
      </div>
      <div className="flex flex-col items-center gap-1">
        <Diamond size={big ? "xl" : "lg"} strong>
          <span className="text-2xl font-bold tabular-nums">{current}</span>
        </Diamond>
        <span className="flex items-center">
          {editable && (
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("lower")} onClick={() => onOps([{ op: "inc", key: field.key, by: -1 }])}>
              <Minus />
            </Button>
          )}
          <span className="sheet-shape-label text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t("current")}</span>
          {editable && (
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("raise")} onClick={() => onOps([{ op: "inc", key: field.key, by: 1 }])}>
              <Plus />
            </Button>
          )}
        </span>
      </div>
    </div>
  );
}

/** Un texte fixe du modèle : une règle à garder sous les yeux. */
function NoteField({ field }: FieldProps<FieldOf<"note">>) {
  return (
    <div className="sheet-note rounded-lg border border-dashed px-3 py-2 text-sm" title={field.help}>
      {field.label && <div className="sheet-note-title mb-0.5 text-xs font-bold uppercase tracking-wide">{field.label}</div>}
      <p className="whitespace-pre-wrap text-muted-foreground">{field.text}</p>
    </div>
  );
}

/** Les localisations (Te Deum) : une carte par zone, autour d'une silhouette tracée en traits. */
function ZonesField({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"zones">>) {
  const t = useTranslations("Characters.sheet");
  const value = (values[field.key] as ZonesValue | undefined) ?? {};
  const update = (zoneKey: string, patch: Record<string, string | number | undefined>) => {
    const zone = { ...(value[zoneKey] ?? {}), ...patch };
    for (const [name, item] of Object.entries(zone)) if (item === undefined || item === "") delete (zone as Record<string, unknown>)[name];
    onOps([{ op: "set", key: field.key, value: { ...value, [zoneKey]: zone } }]);
  };
  const silhouette = field.look !== "list";
  // Les colonnes suivent la place du champ, pas celle de l'écran : dans le panneau Séance du
  // plein écran, la silhouette à quatre colonnes ne tiendrait pas.
  return (
    <div title={field.help} className="@container">
      <Label field={field} />
      <div className={cn("sheet-zones relative grid gap-2", silhouette ? "grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-4" : "grid-cols-1 @md:grid-cols-2")}>
        {silhouette && (
          <svg aria-hidden viewBox="0 0 200 260" className="sheet-silhouette pointer-events-none absolute left-1/2 top-0 hidden h-full -translate-x-1/2 opacity-20 @3xl:block" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <circle cx="100" cy="30" r="18" />
            <path d="M100 48v10M70 64q30-10 60 0l-4 72q-26 8-52 0z" />
            <path d="M70 66 38 112 26 150M130 66l32 46 12 38" />
            <path d="M78 138l-8 60-4 52M122 138l8 60 4 52M100 140v30" />
          </svg>
        )}
        {field.zones.map((zone) => {
          const stored = value[zone.key] ?? {};
          const { hit } = computed.zone(field.key, zone.key);
          return (
            <div key={zone.key} className={cn("sheet-zone relative flex flex-col gap-1 rounded-lg border bg-background/80 p-2 text-sm", silhouette && zone.wide && "@3xl:col-span-2")}>
              <div className="sheet-zone-title border-b pb-1 text-center font-semibold">
                {zone.range ? `${zone.range}. ` : ""}
                {zone.label}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-16 shrink-0 text-xs italic text-muted-foreground">{t("zoneArmor")}</span>
                {editable ? (
                  <>
                    <CommitInput value={stored.armor ?? ""} ariaLabel={`${zone.label} : ${t("zoneArmor")}`} className="h-7 min-w-0 flex-1 text-xs" onCommit={(next) => update(zone.key, { armor: next.trim() || undefined })} />
                    <CommitInput
                      type="number"
                      value={stored.protection === undefined ? "" : String(stored.protection)}
                      ariaLabel={`${zone.label} : ${t("zoneProtection")}`}
                      placeholder="0"
                      className="h-7 w-12 text-center text-xs"
                      onCommit={(next) => update(zone.key, { protection: next.trim() === "" ? undefined : Number(next) })}
                    />
                  </>
                ) : (
                  <span className="min-w-0 flex-1 truncate">{stored.armor || "—"} {stored.protection !== undefined && <b className="tabular-nums">{stored.protection}</b>}</span>
                )}
              </div>
              {hit !== null && (
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 text-xs italic text-muted-foreground">{zone.mod ? signed(zone.mod) : ""}</span>
                  <span className="text-xs italic text-muted-foreground">{field.hitLabel ?? t("zoneHit")}</span>
                  <span className="sheet-zone-hit min-w-9 rounded border px-1.5 text-center font-bold tabular-nums">{hit}</span>
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <span className="w-16 shrink-0 text-xs italic text-muted-foreground">{t("zoneWounds")}</span>
                {editable ? (
                  <CommitInput value={stored.wounds ?? ""} ariaLabel={`${zone.label} : ${t("zoneWounds")}`} className="h-7 min-w-0 flex-1 text-xs" onCommit={(next) => update(zone.key, { wounds: next.trim() || undefined })} />
                ) : (
                  <span className="min-w-0 flex-1 truncate">{stored.wounds || "—"}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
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
    case "zones":
      return <ZonesField {...props} field={field} />;
    case "note":
      return <NoteField {...props} field={field} />;
  }
}

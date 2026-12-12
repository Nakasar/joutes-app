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
  type CardValue,
  type ComputedSheet,
  type FileValue,
  type SheetValues,
  type SkillResult,
  type SkillRowValue,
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

/** La valeur d'une caractéristique, saisie avec − et + (ou en clair). */
function StatStepper({ field, value, editable, onOps, className }: { field: FieldOf<"stat">; value: number; editable: boolean; onOps: (ops: SheetOp[]) => void; className?: string }) {
  if (!editable) return <span className={className}>{value}</span>;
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
function SkillLine({ skills, row, label, computed, editable, onOps, big }: {
  skills: FieldOf<"skills">;
  row: SkillRowValue;
  label: string;
  computed: ComputedSheet;
  editable: boolean;
  onOps: (ops: SheetOp[]) => void;
  big?: boolean;
}) {
  const result = computed.skill(skills.key, row.key);
  const rankMax = skills.rankMax ?? (skills.mode === "bonus" ? 2 : 5);
  return (
    <div className={cn("flex items-center gap-2 text-sm", big ? "py-0.5" : "py-px")}>
      <RankDots skills={skills} row={row} label={label} result={result} rankMax={rankMax} editable={editable} onOps={onOps} big={big} />
      <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{signed(result.total ?? 0)}</span>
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
            <SkillLine key={`${skills.key}.${row.key}`} skills={skills} row={row} label={skills.nestedLabel ?? row.label} computed={computed} editable={editable} onOps={onOps} big={big} />
          )),
      )}
    </div>
  );
}

function StatField(props: FieldProps<FieldOf<"stat">>) {
  if (props.field.look === "medallion") return <StatMedallion {...props} />;
  if (props.field.look === "block") return <StatBlock {...props} />;
  return <StatCard {...props} />;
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

function GaugeField(props: FieldProps<FieldOf<"gauge">>) {
  if (props.field.look === "threshold") return <GaugeThreshold {...props} />;
  if (props.field.look === "track") return <GaugeTrack {...props} />;
  return <GaugeBar {...props} />;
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

function TableField({ field, computed, values, editable, onOps }: FieldProps<FieldOf<"table">>) {
  const t = useTranslations("Characters.sheet");
  const locale = useLocale();
  const rows = Array.isArray(values[field.key]) ? (values[field.key] as TableRow[]) : [];
  const suggestions = new Map(field.columns.filter((column) => column.suggest).map((column) => [column.key, skillNames(computed, values, column.suggest!, locale)]));
  const write = (next: TableRow[]) => onOps([{ op: "set", key: field.key, value: next }]);
  // La colonne « détail » s'écrit sous sa ligne, sur toute la largeur.
  const detail = field.detail ? field.columns.find((column) => column.key === field.detail) : undefined;
  const columns = detail ? field.columns.filter((column) => column !== detail) : field.columns;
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
                      {!editable ? (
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
  const marked = new Set(value.marked ?? []);
  const mark = (row: SkillRowValue) =>
    field.marks ? (
      <button
        type="button"
        disabled={!editable}
        aria-label={t("skillMark", { skill: row.label })}
        aria-pressed={marked.has(row.key)}
        onClick={() => {
          const next = new Set(marked);
          if (next.has(row.key)) next.delete(row.key);
          else next.add(row.key);
          onOps([{ op: "set", key: field.key, value: { ...value, marked: [...next] } }]);
        }}
        className={cn("sheet-mark relative flex size-3.5 shrink-0 items-center justify-center rounded-[2px] border-[1.5px] border-foreground/70 bg-background text-[11px] leading-none", marked.has(row.key) && "is-on")}
      >
        {marked.has(row.key) && <span className="in-[[data-sheet-theme=cthulhu]]:hidden">✓</span>}
      </button>
    ) : null;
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
                  display={signed(result.total ?? 0)}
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
                <th className="w-20 px-1 py-1.5 text-center font-medium sm:w-28">{field.mode === "pool" ? t("dicePool") : field.mode === "percent" ? t("value") : t("total")}</th>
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
                        <td className="px-2 py-1 text-center">
                          {result.pool ? (
                            <PoolDice pool={result.pool} title={t("pool", { proficiency: result.pool.proficiency, ability: result.pool.ability })} />
                          ) : (
                            <span className="font-semibold tabular-nums">{field.mode === "percent" ? result.rank : signed(result.total ?? 0)}</span>
                          )}
                        </td>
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
      {groups.map(({ group, rows: groupRows }) => (
        <div key={group ?? "_"} className={cn(group && "mt-3")}>
          {group && <div className="sheet-skill-group-title mb-1 border-b text-xs font-bold uppercase tracking-wide text-muted-foreground">{group}</div>}
          <ul className={cn(groupRows.length > 8 && "gap-x-6 sm:columns-2", groupRows.length > 24 && "xl:columns-3")}>{groupRows.map(line)}</ul>
        </div>
      ))}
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

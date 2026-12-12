"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { computeSheet, fieldsShownIn, type ExtraField, type SheetOverrides, type SheetValues } from "@/lib/sheets/compute";
import type { SheetOp } from "@/lib/sheets/ops";
import type { SheetField, TemplateBody } from "@/lib/sheets/template";
import { SectionTitleContext, SheetFieldView } from "./SheetFields";

const COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
};
const SPANS: Record<number, string> = {
  1: "",
  2: "col-span-2 sm:col-span-2",
  3: "col-span-2 lg:col-span-3",
  4: "col-span-2 sm:col-span-2 lg:col-span-4",
};

/** Les champs larges occupent toute la section, quel que soit leur `span`. */
const WIDE: SheetField["type"][] = ["table", "skills", "cards"];

export type SheetViewProps = {
  body: TemplateBody;
  values: SheetValues;
  overrides: SheetOverrides;
  extraFields?: ExtraField[];
  editable: boolean;
  /** Les clés modifiables (MJ : les champs `gmEdit`) ; toutes si absent. */
  editableKeys?: Set<string>;
  onOps: (ops: SheetOp[]) => void;
  /** Le champ choisi dans l'éditeur de modèle (aperçu). */
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  /** Un onglet en plus, après ceux du modèle (journal, historique…). */
  extraTabs?: { key: string; title: string; content: React.ReactNode }[];
};

/** La fiche complète : onglets du modèle, sections en grille, champs. */
export function SheetView({ body, values, overrides, extraFields = [], editable, editableKeys, onOps, selectedKey, onSelect, extraTabs = [] }: SheetViewProps) {
  const computed = useMemo(() => computeSheet(body, values, overrides, extraFields), [body, values, overrides, extraFields]);
  const tabs = [...body.tabs.map((tab) => ({ key: tab.key, title: tab.title })), ...extraTabs.map((tab) => ({ key: tab.key, title: tab.title }))];
  const [active, setActive] = useState(tabs[0]?.key);
  const extraTab = extraTabs.find((tab) => tab.key === active);
  const current = body.tabs.find((tab) => tab.key === active) ?? (extraTab ? undefined : body.tabs[0]);
  const loose = extraFields.filter((extra) => !extra.section || !body.tabs.some((tab) => tab.sections.some((section) => section.key === extra.section)));

  const renderField = (field: SheetField) => {
    const canEdit = editable && (!editableKeys || editableKeys.has(field.key));
    const span = WIDE.includes(field.type) ? 4 : (field.span ?? 1);
    return (
      <div
        key={field.key}
        className={cn(
          SPANS[Math.min(span, 4)],
          WIDE.includes(field.type) && "col-span-full",
          onSelect && "cursor-pointer rounded-lg outline-offset-4 hover:outline hover:outline-1 hover:outline-primary/40",
          selectedKey === field.key && "outline outline-2 outline-primary",
        )}
        onClickCapture={onSelect ? (event) => {
          event.preventDefault();
          event.stopPropagation();
          onSelect(field.key);
        } : undefined}
      >
        <SheetFieldView field={field} computed={computed} values={values} editable={canEdit} onOps={onOps} />
      </div>
    );
  };

  return (
    <div>
      {tabs.length > 1 && (
        <div className="mb-4 flex gap-5 overflow-x-auto border-b" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={tab.key === (extraTab?.key ?? current?.key)}
              onClick={() => setActive(tab.key)}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-1 py-2.5 text-sm transition",
                tab.key === (extraTab?.key ?? current?.key) ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.title}
            </button>
          ))}
        </div>
      )}
      {extraTab ? (
        extraTab.content
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {current?.sections.map((section) => {
            const added = extraFields.filter((extra) => extra.section === section.key).map((extra) => extra.field);
            const fields = [...section.fields, ...added];
            const wide = fields.some((field) => WIDE.includes(field.type)) || (section.columns ?? 2) >= 3;
            return (
              <section key={section.key} className={cn("rounded-xl border bg-card p-4", wide && "lg:col-span-2")}>
                {section.title && <h3 className="mb-3 text-sm font-semibold">{section.title}</h3>}
                <SectionTitleContext.Provider value={section.title || null}>
                  <div className={cn("grid gap-3", COLUMNS[section.columns ?? 2])}>{fields.map(renderField)}</div>
                </SectionTitleContext.Provider>
              </section>
            );
          })}
          {current === body.tabs[0] && loose.length > 0 && (
            <section className="rounded-xl border border-dashed bg-card p-4 lg:col-span-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{loose.map((extra) => renderField(extra.field))}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/** Le mode séance : seulement les champs marqués « séance », en grand. */
export function SessionView({ body, values, overrides, extraFields = [], editable, editableKeys, onOps }: Omit<SheetViewProps, "selectedKey" | "onSelect" | "extraTabs">) {
  const computed = useMemo(() => computeSheet(body, values, overrides, extraFields), [body, values, overrides, extraFields]);
  const fields = fieldsShownIn(body, "session", extraFields);
  const order: SheetField["type"][] = ["gauge", "dots", "track", "stat", "number", "select", "checkbox", "percent", "skills", "cards", "table", "text", "dice", "image", "file"];
  const sorted = [...fields].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {sorted.map((field) => (
        <div key={field.key} className={cn("rounded-xl border bg-card p-3", (field.type === "gauge" || WIDE.includes(field.type)) && "sm:col-span-2")}>
          <SheetFieldView field={field} computed={computed} values={values} editable={editable && (!editableKeys || editableKeys.has(field.key))} onOps={onOps} big />
        </div>
      ))}
    </div>
  );
}

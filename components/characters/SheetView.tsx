"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { computeSheet, fieldsShownIn, type ExtraField, type SheetOverrides, type SheetValues } from "@/lib/sheets/compute";
import type { SheetOp } from "@/lib/sheets/ops";
import { embeddedKeys, templateFields, type SheetField, type SheetSection, type SheetTab, type TemplateBody } from "@/lib/sheets/template";
import { CompassStats, PentagonStats, SectionTitleContext, SheetFieldView } from "./SheetFields";
import { sheetThemeProps } from "./sheet-theme";
import { ExperienceContext, ExperiencePanel } from "./ExperienceMode";

const COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
};
const STACKED: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
  4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
};
const SPANS: Record<number, string> = {
  1: "",
  2: "col-span-2 sm:col-span-2",
  3: "col-span-2 lg:col-span-3",
  4: "col-span-2 sm:col-span-2 lg:col-span-4",
};

/** Les champs larges occupent toute la section, quel que soit leur `span`. */
const WIDE: SheetField["type"][] = ["table", "skills", "cards", "zones"];

/** Un champ qui ne s'affiche pas seul : une liste de compétences rangée dans les blocs des caractéristiques. */
const isNested = (field: SheetField) => field.type === "skills" && field.look === "nested";

/**
 * Les sections d'un onglet à plusieurs colonnes de page : une section de
 * toute la largeur (`column: 0`) coupe la page ; entre deux coupures, chaque
 * section va dans sa colonne. `band: true` commence une nouvelle bande.
 */
type PageBlock = { kind: "full"; section: SheetSection } | { kind: "band"; columns: SheetSection[][] };
function pageBlocks(tab: SheetTab): PageBlock[] {
  const count = tab.columns ?? 1;
  const blocks: PageBlock[] = [];
  let band: SheetSection[][] | null = null;
  for (const section of tab.sections) {
    const column = section.column ?? 1;
    if (column === 0) {
      band = null;
      blocks.push({ kind: "full", section });
      continue;
    }
    if (!band || section.band) {
      band = Array.from({ length: count }, () => []);
      blocks.push({ kind: "band", columns: band });
    }
    band[Math.min(column, count) - 1].push(section);
  }
  return blocks;
}

export type SheetViewProps = {
  body: TemplateBody;
  values: SheetValues;
  overrides: SheetOverrides;
  extraFields?: ExtraField[];
  editable: boolean;
  /** Les clés modifiables (MJ : les champs `gmEdit`) ; toutes si absent. */
  editableKeys?: Set<string>;
  /** Applique un lot ; peut rendre faux s'il est refusé (le mode expérience n'annonce alors rien). */
  onOps: (ops: SheetOp[]) => boolean | void;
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
  const embedded = useMemo(() => embeddedKeys(templateFields(body)), [body]);
  const loose = extraFields.filter((extra) => !extra.section || !body.tabs.some((tab) => tab.sections.some((section) => section.key === extra.section)));
  const t = useTranslations("Characters.sheet.xp");
  // Le mode expérience (modèles qui le décrivent) : les + dépensent l'expérience.
  const [xpMode, setXpMode] = useState(false);
  const experience = useMemo(
    () => (xpMode && editable && !editableKeys && body.experience ? { rules: body.experience, computed, values, onOps } : null),
    [xpMode, editable, editableKeys, body.experience, computed, values, onOps],
  );

  const renderField = (field: SheetField, columns = 4) => {
    const canEdit = editable && (!editableKeys || editableKeys.has(field.key));
    // Jamais plus large que la grille de la section : une colonne en trop se créerait, de largeur nulle.
    const span = WIDE.includes(field.type) ? 1 : Math.min(field.span ?? 1, columns);
    return (
      <div
        key={field.key}
        className={cn(
          // Toute la largeur de la section : col-span-full suit la grille à chaque taille d'écran.
          WIDE.includes(field.type) || (span > 1 && span >= columns) ? "col-span-full" : SPANS[span],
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

  const renderSection = (section: SheetSection, inColumn: boolean) => {
    const added = extraFields.filter((extra) => extra.section === section.key).map((extra) => extra.field);
    let fields = [...section.fields, ...added].filter((field) => !isNested(field) && !embedded.has(field.key));
    if (fields.length === 0) return null;
    // Les cinq anneaux de L5A en pentagone, les quatre attributs d'Alien en losange ; le reste en grille dessous.
    const shaped = section.arrange === "pentagon" ? 5 : section.arrange === "compass" ? 4 : 0;
    const ring = fields.filter((field): field is Extract<SheetField, { type: "stat" }> => field.type === "stat").slice(0, shaped);
    const Shaped = section.arrange === "compass" ? CompassStats : PentagonStats;
    if (ring.length) fields = fields.filter((field) => !ring.some((item) => item.key === field.key));
    const wide = fields.some((field) => WIDE.includes(field.type)) || (section.columns ?? 2) >= 3;
    // Une caractéristique qui porte ses compétences prend toute la largeur du téléphone.
    const stacked = fields.some((field) => field.type === "stat" && (field.with?.length ?? 0) > 0);
    return (
      <section key={section.key} data-section={section.key} className={cn("sheet-section rounded-xl border bg-card p-3 sm:p-4", !inColumn && wide && "lg:col-span-2")}>
        {section.title && <h3 className="sheet-title mb-3 text-sm font-semibold">{section.title}</h3>}
        <SectionTitleContext.Provider value={section.title || null}>
          {ring.length > 0 && (
            <Shaped
              fields={ring}
              computed={computed}
              values={values}
              editable={(key) => editable && (!editableKeys || editableKeys.has(key))}
              onOps={onOps}
              onSelect={onSelect}
              selectedKey={selectedKey}
            />
          )}
          {fields.length > 0 && <div className={cn("grid gap-3", stacked ? STACKED[section.columns ?? 2] : COLUMNS[section.columns ?? 2])}>{fields.map((field) => renderField(field, section.columns ?? 2))}</div>}
        </SectionTitleContext.Provider>
      </section>
    );
  };

  const pageColumns = current?.columns ?? 1;
  const widths = current?.columnWidths ?? Array.from({ length: pageColumns }, () => 1);
  const looseSection = current === body.tabs[0] && loose.length > 0 && (
    <section className="sheet-section rounded-xl border border-dashed bg-card p-4 lg:col-span-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{loose.map((extra) => renderField(extra.field, 2))}</div>
    </section>
  );

  return (
    <ExperienceContext.Provider value={experience}>
    <div {...sheetThemeProps(body)}>
      {/* Le propriétaire seul : le MJ ne touche ni aux caractéristiques ni à l'expérience. */}
      {body.experience && editable && !editableKeys && !onSelect && (
        <div className="mb-3 flex flex-wrap justify-end gap-2">
          <Button type="button" variant={xpMode ? "default" : "outline"} size="sm" aria-pressed={xpMode} onClick={() => setXpMode((on) => !on)}>
            <TrendingUp /> {xpMode ? t("modeOn") : t("mode")}
          </Button>
        </div>
      )}
      {experience && <ExperiencePanel />}
      {tabs.length > 1 && (
        <div className="mb-4 flex gap-5 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-border)]" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={tab.key === (extraTab?.key ?? current?.key)}
              onClick={() => setActive(tab.key)}
              className={cn(
                "shrink-0 border-b-2 px-1 py-2.5 text-sm transition",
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
      ) : pageColumns > 1 && current ? (
        // Colonnes de page, comme la fiche papier ; une seule colonne sur téléphone.
        <div className="sheet-page flex flex-col gap-4">
          {pageBlocks(current).map((block, index) =>
            block.kind === "full" ? (
              renderSection(block.section, true)
            ) : (
              <div
                key={`band-${index}`}
                className="grid items-start gap-4 lg:[grid-template-columns:var(--sheet-columns)]"
                style={{ "--sheet-columns": widths.map((width) => `minmax(0, ${width}fr)`).join(" ") } as React.CSSProperties}
              >
                {block.columns.map((sections, column) => (
                  <div key={column} className="flex min-w-0 flex-col gap-4">
                    {sections.map((section) => renderSection(section, true))}
                  </div>
                ))}
              </div>
            ),
          )}
          {looseSection}
        </div>
      ) : (
        <div className="sheet-page grid gap-4 lg:grid-cols-2">
          {current?.sections.map((section) => renderSection(section, false))}
          {looseSection}
        </div>
      )}
    </div>
    </ExperienceContext.Provider>
  );
}

/** Le mode séance : seulement les champs marqués « séance », en grand. `compact` : une seule colonne (panneau du plein écran). */
/** L'ordre du mode séance : ce qu'on touche le plus en premier. */
export const SESSION_ORDER: SheetField["type"][] = ["gauge", "dots", "track", "stat", "number", "select", "checkbox", "percent", "skills", "cards", "table", "text", "dice", "image", "file"];

/** Un type absent de la liste (localisations, note…) passe après les autres. */
const sessionRank = (field: SheetField) => {
  const index = SESSION_ORDER.indexOf(field.type);
  return index === -1 ? SESSION_ORDER.length : index;
};

/** Les champs du mode séance, dans leur ordre d'affichage. */
export function sessionFields(body: TemplateBody, extraFields: ExtraField[] = []): SheetField[] {
  return fieldsShownIn(body, "session", extraFields)
    .filter((field) => !isNested(field))
    .sort((a, b) => sessionRank(a) - sessionRank(b));
}

export function SessionView({ body, values, overrides, extraFields = [], editable, editableKeys, onOps, compact = false }: Omit<SheetViewProps, "selectedKey" | "onSelect" | "extraTabs"> & { compact?: boolean }) {
  const computed = useMemo(() => computeSheet(body, values, overrides, extraFields), [body, values, overrides, extraFields]);
  const sorted = sessionFields(body, extraFields);
  return (
    <div className={cn("grid gap-3", !compact && "sm:grid-cols-2")}>
      {sorted.map((field) => (
        <div key={field.key} className={cn("rounded-xl border bg-card p-3", !compact && (field.type === "gauge" || WIDE.includes(field.type)) && "sm:col-span-2")}>
          <SheetFieldView field={field} computed={computed} values={values} editable={editable && (!editableKeys || editableKeys.has(field.key))} onOps={onOps} big />
        </div>
      ))}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AlignLeft, ArrowDown, ArrowLeft, ArrowUp, Braces, Check, CheckSquare, CircleDot, Dices, FileText, Gauge, Hash, Image as ImageIcon, LayoutList,
  List, ListChecks, Loader2, Percent, Plus, Rows3, Smartphone, Sparkles, SquareStack, Table2, Trash2, TriangleAlert, Upload, PersonStanding,
  StickyNote,
} from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { defaultValues, type SheetOverrides, type SheetValues } from "@/lib/sheets/compute";
import { applySheetOps, type SheetOp } from "@/lib/sheets/ops";
import { FIELD_TYPES, HEADING_STYLES, templateBodySchema, templateFields, type FieldType, type TemplateBody, type TemplateIssue } from "@/lib/sheets/template";
import type { SheetTemplateDraft, TemplateVisibility } from "@/lib/types/Character";
import { SessionView, SheetView } from "@/components/characters/SheetView";
import { FieldInspector, Row } from "@/components/characters/FieldInspector";
import { sheetFetch } from "@/components/characters/api";
import {
  addField, addSection, addTab, allKeys, findField, findSection, moveField, moveSection, newField, removeField, removeSection, removeTab, sectionOf,
  updateField, updateSection, updateTab, type Selection,
} from "@/components/characters/template-editor";

const ICONS: Record<FieldType, typeof Hash> = {
  text: AlignLeft, number: Hash, select: List, checkbox: CheckSquare, stat: SquareStack, gauge: Gauge, dots: CircleDot, percent: Percent,
  dice: Dices, track: Rows3, table: Table2, skills: ListChecks, cards: LayoutList, image: ImageIcon, file: FileText, zones: PersonStanding, note: StickyNote,
};

type Game = { id: string; name: string };

export default function TemplateEditorClient({ initial, games, initialIssues }: { initial: SheetTemplateDraft; games: Game[]; initialIssues: TemplateIssue[] }) {
  const t = useTranslations("Characters.editor");
  const tTypes = useTranslations("Characters.types");
  const router = useRouter();
  const [body, setBody] = useState<TemplateBody>(initial.draft);
  const [meta, setMeta] = useState({ name: initial.name, description: initial.description ?? "", gameId: initial.gameId ?? "", visibility: initial.visibility });
  const [version, setVersion] = useState(initial.version);
  const [dirty, setDirty] = useState(initial.dirty);
  const [issues, setIssues] = useState<TemplateIssue[]>(initialIssues);
  const [selection, setSelection] = useState<Selection>({ kind: "template" });
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [publishing, setPublishing] = useState(false);
  const [preview, setPreview] = useState<"sheet" | "session" | "json">("sheet");
  const [mobile, setMobile] = useState(false);
  const [json, setJson] = useState("");
  const [sample, setSample] = useState<{ values: SheetValues; overrides: SheetOverrides }>(() => ({ values: defaultValues(initial.draft), overrides: {} }));
  const first = useRef(true);

  // Enregistrement automatique du brouillon, une seconde après la dernière frappe.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaving("saving");
    const timer = setTimeout(async () => {
      try {
        const result = await sheetFetch<{ issues: TemplateIssue[] }>(`/api/sheet-templates/${initial.id}`, {
          method: "PUT",
          json: { draft: body, name: meta.name.trim() || initial.name, description: meta.description.trim() || null, gameId: meta.gameId || null, visibility: meta.visibility },
        });
        setIssues(result.issues);
        setSaving("saved");
        setDirty(true);
      } catch (error) {
        setSaving("error");
        const data = (error as { data?: { issues?: TemplateIssue[] } }).data;
        if (data?.issues) setIssues(data.issues);
        else toast.error((error as Error).message);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [body, meta, initial.id, initial.name]);

  const change = (next: TemplateBody) => setBody(next);
  const parsedOk = useMemo(() => templateBodySchema.safeParse(body).success, [body]);
  const currentSection = sectionOf(body, selection);
  const selectedField = selection.kind === "field" ? findField(body, selection.key) : undefined;
  const selectedSection = selection.kind === "section" ? findSection(body, selection.key) : undefined;
  const sectionTab = selectedSection ? body.tabs.find((tab) => tab.sections.some((section) => section.key === selectedSection.key)) : undefined;
  const selectedTab = selection.kind === "tab" ? body.tabs.find((tab) => tab.key === selection.key) : undefined;
  const fieldKeys = templateFields(body).map((field) => field.key);

  function add(type: FieldType) {
    if (!currentSection) return;
    const field = newField(type, tTypes(type), allKeys(body));
    change(addField(body, currentSection, field));
    setSelection({ kind: "field", key: field.key });
  }

  function onSampleOps(ops: SheetOp[]) {
    try {
      setSample((current) => applySheetOps(body, current, ops));
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function publish() {
    setPublishing(true);
    try {
      const result = await sheetFetch<{ version: number }>(`/api/sheet-templates/${initial.id}/publish`, { method: "POST" });
      setVersion(result.version);
      setDirty(false);
      toast.success(t("published", { version: result.version }));
    } catch (error) {
      const data = (error as { data?: { issues?: TemplateIssue[] } }).data;
      if (data?.issues) setIssues(data.issues);
      toast.error((error as Error).message);
    } finally {
      setPublishing(false);
    }
  }

  async function remove() {
    if (!window.confirm(t("confirmDelete"))) return;
    try {
      await sheetFetch(`/api/sheet-templates/${initial.id}`, { method: "DELETE" });
      router.push("/characters/templates");
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  return (
    <div className="space-y-3">
      {/* Barre du haut : nom, état, publication */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2">
        <Link href="/characters/templates" className="text-muted-foreground hover:text-foreground" aria-label={t("back")}>
          <ArrowLeft className="size-4" />
        </Link>
        <Input value={meta.name} onChange={(event) => setMeta({ ...meta, name: event.target.value })} className="h-8 w-56 font-semibold" maxLength={80} aria-label={t("name")} />
        <Badge variant={version ? "secondary" : "outline"}>{version ? t("version", { version }) : t("neverPublished")}</Badge>
        {dirty && version > 0 && <Badge variant="outline">{t("unpublished")}</Badge>}
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {saving === "saving" && <Loader2 className="size-3 animate-spin" />}
          {saving === "saved" && <Check className="size-3" />}
          {saving !== "idle" && t(`saving.${saving}`)}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {issues.length > 0 ? (
            <Badge variant="outline" className="gap-1 border-amber-500/50 text-amber-300">
              <TriangleAlert className="size-3" /> {t("issues", { count: issues.length })}
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1 border-emerald-500/50 text-emerald-300">
              <Check className="size-3" /> {t("valid")}
            </Badge>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={remove}>
            <Trash2 /> {t("delete")}
          </Button>
          <Button type="button" size="sm" disabled={publishing || issues.length > 0 || saving === "saving"} onClick={publish}>
            {publishing ? <Loader2 className="animate-spin" /> : <Upload />} {t("publish")}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[260px_minmax(0,1fr)_320px]">
        {/* Palette et structure */}
        <aside className="space-y-3 lg:sticky lg:top-[calc(var(--nav-top)+0.75rem)] lg:max-h-[calc(100vh-var(--nav-top)-1.5rem)] lg:overflow-y-auto">
          <div className="rounded-xl border bg-card p-3">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("palette")}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {FIELD_TYPES.map((type) => {
                const Icon = ICONS[type];
                return (
                  <button key={type} type="button" onClick={() => add(type)} className="flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs hover:border-primary/60 hover:bg-primary/5">
                    <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{tTypes(type)}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">{t("paletteHelp")}</p>
          </div>
          <div className="rounded-xl border bg-card p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("structure")}</p>
              <button type="button" className={cn("text-xs", selection.kind === "template" ? "text-primary" : "text-muted-foreground hover:text-foreground")} onClick={() => setSelection({ kind: "template" })}>
                {t("settings")}
              </button>
            </div>
            <ul className="space-y-2 text-sm">
              {body.tabs.map((tab) => (
                <li key={tab.key}>
                  <button type="button" onClick={() => setSelection({ kind: "tab", key: tab.key })} className={cn("w-full truncate text-left font-medium", selection.kind === "tab" && selection.key === tab.key && "text-primary")}>
                    {tab.title}
                  </button>
                  <ul className="mt-1 space-y-1 border-l pl-2">
                    {tab.sections.map((section) => (
                      <li key={section.key}>
                        <button type="button" onClick={() => setSelection({ kind: "section", key: section.key })} className={cn("w-full truncate text-left text-xs text-muted-foreground hover:text-foreground", selection.kind === "section" && selection.key === section.key && "text-primary")}>
                          {section.title || section.key}
                        </button>
                        <ul className="ml-2 border-l pl-2">
                          {section.fields.map((field) => {
                            const Icon = ICONS[field.type];
                            return (
                              <li key={field.key}>
                                <button
                                  type="button"
                                  onClick={() => setSelection({ kind: "field", key: field.key })}
                                  className={cn("flex w-full items-center gap-1 truncate py-0.5 text-left text-xs", selection.kind === "field" && selection.key === field.key ? "text-primary" : "text-muted-foreground hover:text-foreground")}
                                >
                                  <Icon className="size-3 shrink-0" /> <span className="truncate">{field.label}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </li>
                    ))}
                    <li>
                      <button
                        type="button"
                        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          const result = addSection(body, tab.key, t("newSection"));
                          change(result.body);
                          setSelection({ kind: "section", key: result.key });
                        }}
                      >
                        <Plus className="size-3" /> {t("addSection")}
                      </button>
                    </li>
                  </ul>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2"
              disabled={body.tabs.length >= 12}
              onClick={() => {
                const result = addTab(body, t("newTab"));
                change(result.body);
                setSelection({ kind: "tab", key: result.key });
              }}
            >
              <Plus /> {t("addTab")}
            </Button>
          </div>
        </aside>

        {/* Aperçu en direct */}
        <main className="min-w-0 rounded-xl border bg-background p-3">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {(["sheet", "session", "json"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  if (mode === "json") setJson(JSON.stringify(body, null, 2));
                  setPreview(mode);
                }}
                className={cn("rounded-md px-2.5 py-1 text-sm", preview === mode ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {mode === "json" && <Braces className="mr-1 inline size-3.5" />}
                {t(`preview.${mode}`)}
              </button>
            ))}
            <button type="button" onClick={() => setMobile((value) => !value)} className={cn("ml-auto rounded-md px-2.5 py-1 text-sm", mobile ? "bg-secondary" : "text-muted-foreground hover:text-foreground")}>
              <Smartphone className="mr-1 inline size-3.5" /> {t("mobile")}
            </button>
          </div>
          {preview === "json" ? (
            <div className="space-y-2">
              <textarea aria-label="JSON" value={json} onChange={(event) => setJson(event.target.value)} spellCheck={false} className="min-h-[60vh] w-full rounded-lg border bg-card p-3 font-mono text-xs" />
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  try {
                    const parsed = templateBodySchema.safeParse(JSON.parse(json));
                    if (!parsed.success) {
                      toast.error(`${parsed.error.issues[0]?.path.join(".")} : ${parsed.error.issues[0]?.message}`);
                      return;
                    }
                    change(parsed.data);
                    toast.success(t("jsonApplied"));
                  } catch {
                    toast.error(t("jsonInvalid"));
                  }
                }}
              >
                {t("applyJson")}
              </Button>
            </div>
          ) : !parsedOk && issues.length > 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t("previewBroken")}</p>
          ) : (
            <div className={cn(mobile && "mx-auto max-w-[390px] rounded-[2rem] border-4 border-muted p-3")}>
              {preview === "session" ? (
                <SessionView body={body} values={sample.values} overrides={sample.overrides} editable onOps={onSampleOps} />
              ) : (
                <SheetView
                  body={body}
                  values={sample.values}
                  overrides={sample.overrides}
                  editable
                  onOps={onSampleOps}
                  selectedKey={selection.kind === "field" ? selection.key : null}
                  onSelect={(key) => setSelection({ kind: "field", key })}
                />
              )}
            </div>
          )}
          {issues.length > 0 && (
            <ul className="mt-3 space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
              {issues.slice(0, 12).map((issue, index) => (
                <li key={index}>
                  <button
                    type="button"
                    className="text-left hover:underline"
                    onClick={() => {
                      const key = issue.path.split(".").find((part) => fieldKeys.includes(part));
                      if (key) setSelection({ kind: "field", key });
                    }}
                  >
                    <span className="font-mono text-amber-300">{issue.path || "—"}</span> : {issue.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </main>

        {/* Inspecteur */}
        <aside className="rounded-xl border bg-card p-3 lg:sticky lg:top-[calc(var(--nav-top)+0.75rem)] lg:max-h-[calc(100vh-var(--nav-top)-1.5rem)] lg:overflow-y-auto">
          {selectedField ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("moveUp")} onClick={() => change(moveField(body, selectedField.key, -1))}>
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("moveDown")} onClick={() => change(moveField(body, selectedField.key, 1))}>
                  <ArrowDown />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto text-destructive"
                  onClick={() => {
                    change(removeField(body, selectedField.key));
                    setSelection({ kind: "template" });
                  }}
                >
                  <Trash2 /> {t("removeField")}
                </Button>
              </div>
              <FieldInspector
                key={selectedField.key}
                field={selectedField}
                skillLists={templateFields(body).filter((field) => field.type === "skills").map((field) => ({ key: field.key, label: field.label }))}
                onChange={(next) => change(updateField(body, selectedField.key, () => next))}
                onRename={(key) => {
                  if (!key || key === selectedField.key) return;
                  change(updateField(body, selectedField.key, (field) => ({ ...field, key })));
                  setSelection({ kind: "field", key });
                }}
              />
            </div>
          ) : selectedSection ? (
            <div className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("section")}</p>
              <Row label={t("sectionTitle")}>
                <Input value={selectedSection.title} onChange={(event) => change(updateSection(body, selectedSection.key, { title: event.target.value }))} className="h-8" />
              </Row>
              <Row label={t("sectionColumns")}>
                <select value={selectedSection.columns ?? 2} onChange={(event) => change(updateSection(body, selectedSection.key, { columns: Number(event.target.value) }))} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
                  {[1, 2, 3, 4].map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </select>
              </Row>
              {(sectionTab?.columns ?? 1) > 1 && (
                <Row label={t("sectionPageColumn")}>
                  <select
                    value={selectedSection.column ?? 1}
                    onChange={(event) => change(updateSection(body, selectedSection.key, { column: Number(event.target.value) }))}
                    className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                  >
                    <option value={0}>{t("fullWidth")}</option>
                    {Array.from({ length: sectionTab?.columns ?? 1 }, (_, index) => (
                      <option key={index + 1} value={index + 1}>
                        {index + 1}
                      </option>
                    ))}
                  </select>
                </Row>
              )}
              <div className="flex flex-wrap gap-1">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("moveUp")} onClick={() => change(moveSection(body, selectedSection.key, -1))}>
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("moveDown")} onClick={() => change(moveSection(body, selectedSection.key, 1))}>
                  <ArrowDown />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto text-destructive"
                  onClick={() => {
                    if (selectedSection.fields.length && !window.confirm(t("confirmRemoveSection"))) return;
                    change(removeSection(body, selectedSection.key));
                    setSelection({ kind: "template" });
                  }}
                >
                  <Trash2 /> {t("removeSection")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t("sectionHelp")}</p>
            </div>
          ) : selectedTab ? (
            <div className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("tab")}</p>
              <Row label={t("tabTitle")}>
                <Input value={selectedTab.title} onChange={(event) => change(updateTab(body, selectedTab.key, event.target.value))} className="h-8" />
              </Row>
              <Row label={t("tabColumns")} hint={t("tabColumnsHint")}>
                <select
                  value={selectedTab.columns ?? 1}
                  onChange={(event) => {
                    const columns = Number(event.target.value);
                    change({
                      ...body,
                      tabs: body.tabs.map((tab) =>
                        tab.key === selectedTab.key
                          ? {
                              ...tab,
                              columns,
                              columnWidths: undefined,
                              sections: tab.sections.map((section) => ({ ...section, column: Math.min(section.column ?? 1, columns) })),
                            }
                          : tab,
                      ),
                    });
                  }}
                  className="h-8 w-full rounded-md border bg-background px-2 text-sm"
                >
                  {[1, 2, 3].map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </select>
              </Row>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive"
                disabled={body.tabs.length <= 1}
                onClick={() => {
                  if (!window.confirm(t("confirmRemoveTab"))) return;
                  change(removeTab(body, selectedTab.key));
                  setSelection({ kind: "template" });
                }}
              >
                <Trash2 /> {t("removeTab")}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("settings")}</p>
              <Row label={t("description")}>
                <textarea value={meta.description} onChange={(event) => setMeta({ ...meta, description: event.target.value })} maxLength={500} className="min-h-16 w-full rounded-md border bg-background p-2 text-sm" />
              </Row>
              <Row label={t("game")}>
                <select value={meta.gameId} onChange={(event) => setMeta({ ...meta, gameId: event.target.value })} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="">—</option>
                  {games.map((game) => (
                    <option key={game.id} value={game.id}>
                      {game.name}
                    </option>
                  ))}
                </select>
              </Row>
              <Row label={t("visibility")} hint={t("visibilityHint")}>
                <select value={meta.visibility} onChange={(event) => setMeta({ ...meta, visibility: event.target.value as TemplateVisibility })} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
                  {(["private", "link", "public"] as TemplateVisibility[]).map((visibility) => (
                    <option key={visibility} value={visibility}>
                      {t(`visibilities.${visibility}`)}
                    </option>
                  ))}
                </select>
              </Row>
              <Row label={t("accent")}>
                <span className="flex flex-wrap items-center gap-2">
                  <input type="color" value={body.accent ?? "#0ea5e9"} onChange={(event) => change({ ...body, accent: event.target.value })} className="h-8 w-12 cursor-pointer rounded border bg-background" aria-label={t("accent")} />
                  {body.accent && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => change({ ...body, accent: undefined })}>
                      {t("accentReset")}
                    </Button>
                  )}
                </span>
              </Row>
              <Row label={t("headings")}>
                <select value={body.headings ?? "plain"} onChange={(event) => change({ ...body, headings: event.target.value === "plain" ? undefined : (event.target.value as TemplateBody["headings"]) })} className="h-8 w-full rounded-md border bg-background px-2 text-sm">
                  {HEADING_STYLES.map((style) => (
                    <option key={style} value={style}>
                      {t(`headingStyles.${style}`)}
                    </option>
                  ))}
                </select>
              </Row>
              <KeyPicker label={t("nameField")} value={body.nameField} keys={templateFields(body).filter((field) => field.type === "text").map((field) => field.key)} onChange={(key) => change({ ...body, nameField: key ?? body.nameField })} />
              <KeyPicker label={t("portraitField")} value={body.portraitField} keys={templateFields(body).filter((field) => field.type === "image").map((field) => field.key)} onChange={(key) => change({ ...body, portraitField: key })} optional />
              <KeyPicker label={t("xpField")} value={body.xpField} keys={templateFields(body).filter((field) => field.type === "number" && !field.formula).map((field) => field.key)} onChange={(key) => change({ ...body, xpField: key })} optional />
              <Row label={t("subtitleFields")} hint={t("subtitleHint")}>
                <Input
                  value={(body.subtitleFields ?? []).join(", ")}
                  onChange={(event) => {
                    const keys = event.target.value.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 4);
                    change({ ...body, subtitleFields: keys.length ? keys : undefined });
                  }}
                  className="h-8 font-mono text-xs"
                />
              </Row>
              <p className="text-xs text-muted-foreground">{t("restsHelp", { count: body.rests?.length ?? 0 })}</p>
              <div className="rounded-lg border border-dashed p-2 text-xs text-muted-foreground">
                <Sparkles className="mr-1 inline size-3" /> {t("formulaGuide")}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function KeyPicker({ label, value, keys, onChange, optional }: { label: string; value?: string; keys: string[]; onChange: (key: string | undefined) => void; optional?: boolean }) {
  return (
    <Row label={label}>
      <select value={value ?? ""} onChange={(event) => onChange(event.target.value || undefined)} className="h-8 w-full rounded-md border bg-background px-2 font-mono text-xs">
        {optional && <option value="">—</option>}
        {value && !keys.includes(value) && <option value={value}>{value}</option>}
        {keys.map((key) => (
          <option key={key} value={key}>
            {key}
          </option>
        ))}
      </select>
    </Row>
  );
}

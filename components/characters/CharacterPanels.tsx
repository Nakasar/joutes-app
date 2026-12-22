"use client";

import { useEffect, useState } from "react";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, Flag, History, Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { FIELD_TYPES, keyFromLabel, type SheetField, type TemplateBody } from "@/lib/sheets/template";
import type { ExtraField } from "@/lib/sheets/compute";
import type { TemplateChange } from "@/lib/sheets/migrate";
import type { Character, CharacterVersion, CharacterVisibility } from "@/lib/types/Character";
import { sheetFetch } from "./api";
import type { CampaignOption, GroupOption } from "./CreateCharacterDialog";

const VISIBILITIES: CharacterVisibility[] = ["private", "group", "link", "public"];

/** Partager : visibilité, groupe ou campagne, lien, droits du MJ, pré-tiré. */
export function ShareDialog({
  open,
  onOpenChange,
  character,
  campaigns,
  groups,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  character: Character;
  campaigns: CampaignOption[];
  groups: GroupOption[];
  onSaved: () => void;
}) {
  const t = useTranslations("Characters.share");
  const tc = useTranslations("Campaigns");
  const [visibility, setVisibility] = useState<CharacterVisibility>(character.visibility);
  const [attach, setAttach] = useState(character.campaignId ? `c:${character.campaignId}` : character.playGroupId ? `g:${character.playGroupId}` : "");
  const [gmCanEdit, setGmCanEdit] = useState(character.gmCanEdit);
  const [pregen, setPregen] = useState(character.pregen);
  const [busy, setBusy] = useState(false);
  const link = character.linkToken && typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}?token=${character.linkToken}` : null;

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const attachment = attach.startsWith("c:") ? { campaignId: attach.slice(2), playGroupId: undefined } : attach.startsWith("g:") ? { playGroupId: attach.slice(2), campaignId: null } : { campaignId: null, playGroupId: null };
      await sheetFetch(`/api/characters/${character.id}`, { method: "PUT", json: { ...attachment, visibility, gmCanEdit, pregen, ...extra } });
      toast.success(t("saved"));
      onSaved();
      if (!extra.regenerateLink) onOpenChange(false);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs text-muted-foreground" htmlFor="share-attach">
              {t("attach")}
            </label>
            <select id="share-attach" value={attach} onChange={(event) => setAttach(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
              <option value="">{t("attachNone")}</option>
              {campaigns.length > 0 && (
                <optgroup label={t("campaigns")}>
                  {campaigns.map((campaign) => (
                    <option key={campaign.id} value={`c:${campaign.id}`}>
                      {campaign.name} · {campaign.playGroupName || tc("friends")}
                    </option>
                  ))}
                </optgroup>
              )}
              {groups.length > 0 && (
                <optgroup label={t("groups")}>
                  {groups.map((group) => (
                    <option key={group.id} value={`g:${group.id}`}>
                      {group.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <div className="grid gap-2">
            {VISIBILITIES.map((item) => (
              <label key={item} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3", visibility === item && "border-primary bg-primary/5")}>
                <input type="radio" name="visibility" className="mt-1" checked={visibility === item} onChange={() => setVisibility(item)} disabled={item === "group" && !attach} />
                <span>
                  <span className="block text-sm font-medium">{t(`visibility.${item}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`visibilityHelp.${item}`)}</span>
                </span>
              </label>
            ))}
          </div>
          {visibility === "link" && link && (
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label={t("visibility.link")} readOnly value={link} className="min-w-0 flex-1 text-xs" onFocus={(event) => event.target.select()} />
              <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success(t("copied")))}>
                <Copy /> {t("copy")}
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => save({ regenerateLink: true })}>
                <RefreshCw /> {t("regenerate")}
              </Button>
            </div>
          )}
          {attach.startsWith("c:") && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={gmCanEdit} onChange={() => setGmCanEdit((value) => !value)} />
              <span>
                {t("gmCanEdit")}
                <span className="block text-xs text-muted-foreground">{t("gmCanEditHelp")}</span>
              </span>
            </label>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={pregen} onChange={() => setPregen((value) => !value)} />
            <span>
              {t("pregen")}
              <span className="block text-xs text-muted-foreground">{t("pregenHelp")}</span>
            </span>
          </label>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button type="button" disabled={busy} onClick={() => save()}>
            {busy && <Loader2 className="animate-spin" />} {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** L'historique : versions automatiques, étapes, fins de séance ; restaurer. */
export function HistoryPanel({ characterId, onRestored }: { characterId: string; onRestored: () => void }) {
  const t = useTranslations("Characters.history");
  const locale = useLocale();
  const [versions, setVersions] = useState<CharacterVersion[] | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    sheetFetch<{ versions: CharacterVersion[] }>(`/api/characters/${characterId}/versions`)
      .then((data) => setVersions(data.versions))
      .catch((error) => toast.error((error as Error).message));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId]);

  async function milestone() {
    if (!label.trim()) return;
    setBusy(true);
    try {
      await sheetFetch(`/api/characters/${characterId}/versions`, { method: "POST", json: { label } });
      setLabel("");
      await load();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function restore(version: CharacterVersion) {
    if (!window.confirm(t("confirmRestore"))) return;
    setBusy(true);
    try {
      await sheetFetch(`/api/characters/${characterId}/versions/${version.id}`, { method: "POST" });
      toast.success(t("restored"));
      onRestored();
      await load();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <Flag className="size-4 text-muted-foreground" />
        <Input aria-label={t("milestonePlaceholder")} value={label} onChange={(event) => setLabel(event.target.value)} placeholder={t("milestonePlaceholder")} className="h-8 min-w-0 flex-1" maxLength={80} />
        <Button type="button" size="sm" disabled={busy || !label.trim()} onClick={milestone}>
          {t("milestone")}
        </Button>
      </div>
      {versions === null ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : versions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ol className="space-y-2">
          {versions.map((version) => (
            <li key={version.id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2">
              <History className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {version.label ??
                    (version.title
                      ? version.title.key === "copy" && !version.title.name
                        ? t("title.copyUnnamed")
                        : t(`title.${version.title.key}`, version.title)
                      : t(`kind.${version.kind}`))}
                  <Badge variant="outline" className="ml-2">
                    {t(`kind.${version.kind}`)}
                  </Badge>
                </p>
                <p className="text-xs text-muted-foreground">
                  {DateTime.fromISO(version.createdAt).setLocale(locale).toLocaleString(DateTime.DATETIME_MED)}
                  {version.createdByName ? ` · ${version.createdByName}` : ""}
                  {version.summary ? ` · ${version.summary}` : ""}
                </p>
              </div>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => restore(version)}>
                <RotateCcw /> {t("restore")}
              </Button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Une nouvelle version du modèle : ce qui change, et l'adopter. */
export function TemplateUpdateBanner({ characterId, update, onDone }: { characterId: string; update: { version: number; changes: TemplateChange[] }; onDone: () => void }) {
  const t = useTranslations("Characters.update");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm">{t("available", { version: update.version, count: update.changes.length })}</p>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen((value) => !value)}>
          {open ? t("hide") : t("details")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await sheetFetch(`/api/characters/${characterId}/upgrade`, { method: "POST" });
              toast.success(t("done"));
              onDone();
            } catch (error) {
              toast.error((error as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy && <Loader2 className="animate-spin" />} {t("adopt")}
        </Button>
      </div>
      {open && (
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {update.changes.map((change, index) => (
            <li key={index}>
              {t(`change.${change.kind}`, { label: change.label })}
            </li>
          ))}
          <li className="pt-1">{t("keep")}</li>
        </ul>
      )}
    </div>
  );
}

const ADDABLE: SheetField["type"][] = ["text", "number", "checkbox", "select", "gauge", "dots", "track", "cards", "table"];

/** « Ajouter un champ à cette fiche » : un champ propre à la fiche, rangé dans une section. */
export function AddFieldDialog({
  open,
  onOpenChange,
  body,
  extraFields,
  characterId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  body: TemplateBody;
  extraFields: ExtraField[];
  characterId: string;
  onSaved: () => void;
}) {
  const t = useTranslations("Characters.addField");
  const tTypes = useTranslations("Characters.types");
  const [label, setLabel] = useState("");
  const [type, setType] = useState<SheetField["type"]>("text");
  const [section, setSection] = useState(body.tabs[0]?.sections[0]?.key ?? "");
  const [max, setMax] = useState("5");
  const [options, setOptions] = useState("");
  const [busy, setBusy] = useState(false);

  function build(): SheetField {
    const key = `x_${keyFromLabel(label).slice(0, 36)}`;
    const base = { key, label: label.trim() };
    switch (type) {
      case "gauge":
        return { ...base, type, max: Number(max) || 10 };
      case "dots":
        return { ...base, type, count: Math.min(30, Number(max) || 5) };
      case "track":
        return { ...base, type, min: 0, max: Math.min(200, Number(max) || 10) };
      case "select":
        return { ...base, type, options: options.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 40) };
      case "table":
        return { ...base, type, columns: [{ key: "nom", label: t("columnName"), type: "text" }, { key: "note", label: t("columnNote"), type: "text" }] };
      case "number":
        return { ...base, type };
      case "checkbox":
        return { ...base, type };
      case "cards":
        return { ...base, type };
      default:
        return { ...base, type: "text", multiline: true };
    }
  }

  async function save() {
    if (!label.trim()) return;
    setBusy(true);
    try {
      await sheetFetch(`/api/characters/${characterId}`, { method: "PUT", json: { extraFields: [...extraFields, { section, field: build() }] } });
      setLabel("");
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input aria-label={t("label")} value={label} onChange={(event) => setLabel(event.target.value)} placeholder={t("label")} maxLength={80} />
          <div className="grid grid-cols-2 gap-2">
            <select value={type} onChange={(event) => setType(event.target.value as SheetField["type"])} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label={t("type")}>
              {FIELD_TYPES.filter((item) => ADDABLE.includes(item)).map((item) => (
                <option key={item} value={item}>
                  {tTypes(item)}
                </option>
              ))}
            </select>
            <select value={section} onChange={(event) => setSection(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label={t("section")}>
              {body.tabs.map((tab) => (
                <optgroup key={tab.key} label={tab.title}>
                  {tab.sections.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.title || item.key}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {(type === "gauge" || type === "dots" || type === "track") && (
            <Input type="number" value={max} onChange={(event) => setMax(event.target.value)} placeholder={t("max")} aria-label={t("max")} />
          )}
          {type === "select" && <Input aria-label={t("options")} value={options} onChange={(event) => setOptions(event.target.value)} placeholder={t("options")} />}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button type="button" disabled={busy || !label.trim() || (type === "select" && !options.trim())} onClick={save}>
            {busy && <Loader2 className="animate-spin" />} {t("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

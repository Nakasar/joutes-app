"use client";

import { useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FileUp, Loader2, Sparkles, UserRound } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { CharacterSummary, SheetTemplateInfo } from "@/lib/types/Character";
import { sheetFetch, uploadImportFiles } from "./api";

export type CampaignOption = { id: string; name: string; playGroupName: string; gameId?: string; status: string };
export type GroupOption = { id: string; name: string };

type Mode = "template" | "pregen" | "import";

/**
 * Nouveau personnage : depuis un modèle (officiel, le mien, de la communauté),
 * depuis un pré-tiré (copie), ou depuis une fiche existante lue par l'IA
 * (Joutes Expert). On le rattache tout de suite à une campagne ou à un groupe.
 */
export function CreateCharacterDialog({
  open,
  onOpenChange,
  templates,
  campaigns,
  groups,
  pregens,
  canImport,
  defaultCampaignId,
  userId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: SheetTemplateInfo[];
  campaigns: CampaignOption[];
  groups: GroupOption[];
  pregens: CharacterSummary[];
  canImport: boolean;
  defaultCampaignId?: string;
  userId: string;
}) {
  const t = useTranslations("Characters.create");
  const tc = useTranslations("Campaigns");
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("template");
  const [templateId, setTemplateId] = useState<string | null>(templates[0]?.id ?? null);
  const [pregenId, setPregenId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [attach, setAttach] = useState<string>(defaultCampaignId ? `c:${defaultCampaignId}` : "");
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [imported, setImported] = useState<{ values: Record<string, unknown>; found: number; unplaced: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const groupsOfTemplates = useMemo(
    () => [
      { key: "official", items: templates.filter((template) => template.official) },
      { key: "mine", items: templates.filter((template) => !template.official && template.ownerId === userId) },
      { key: "community", items: templates.filter((template) => !template.official && template.ownerId !== userId) },
    ],
    [templates, userId],
  );

  const attachment = attach.startsWith("c:") ? { campaignId: attach.slice(2) } : attach.startsWith("g:") ? { playGroupId: attach.slice(2) } : {};

  async function create() {
    setBusy(true);
    try {
      let id: string;
      if (mode === "pregen") {
        if (!pregenId) return;
        ({ id } = await sheetFetch<{ id: string }>(`/api/characters/${pregenId}/copy`, { method: "POST", json: { ...(attachment.campaignId ? { campaignId: attachment.campaignId } : {}) } }));
      } else {
        if (!templateId) return;
        ({ id } = await sheetFetch<{ id: string }>("/api/characters", {
          method: "POST",
          json: { templateId, ...(name.trim() ? { name: name.trim() } : {}), ...attachment, ...(imported ? { values: imported.values } : {}) },
        }));
      }
      onOpenChange(false);
      router.push(`/characters/${id}`);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!templateId || !files.length) return;
    setBusy(true);
    try {
      const uploaded = await uploadImportFiles(userId, files);
      const result = await sheetFetch<{ values: Record<string, unknown>; found: number; unplaced: string[] }>("/api/characters/import", {
        method: "POST",
        json: { templateId, files: uploaded },
      });
      setImported(result);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const ready = mode === "pregen" ? Boolean(pregenId) : Boolean(templateId) && (mode !== "import" || Boolean(imported));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2" role="tablist">
          {(["template", "pregen", "import"] as Mode[]).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              onClick={() => {
                setMode(item);
                setImported(null);
              }}
              className={cn("inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm", mode === item ? "border-primary bg-primary/10" : "text-muted-foreground hover:text-foreground")}
            >
              {item === "import" && <Sparkles className="size-3.5" />}
              {t(`mode.${item}`)}
              {item === "import" && <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px]">Expert</Badge>}
            </button>
          ))}
        </div>

        {mode === "pregen" ? (
          <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
            {pregens.length === 0 && <p className="text-sm text-muted-foreground">{t("noPregens")}</p>}
            {pregens.map((pregen) => (
              <button
                key={pregen.id}
                type="button"
                onClick={() => setPregenId(pregen.id)}
                className={cn("flex items-center gap-3 rounded-lg border p-2.5 text-left", pregenId === pregen.id ? "border-primary bg-primary/10" : "hover:bg-muted/40")}
              >
                <Portrait src={pregen.portrait} name={pregen.name} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{pregen.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[pregen.subtitle, pregen.gameName].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
              {groupsOfTemplates.map((group) =>
                group.items.length ? (
                  <div key={group.key}>
                    <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(`templates.${group.key}`)}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {group.items.map((template) => (
                        <button
                          key={template.id}
                          type="button"
                          onClick={() => {
                            setTemplateId(template.id);
                            setImported(null);
                          }}
                          className={cn("rounded-lg border p-2.5 text-left", templateId === template.id ? "border-primary bg-primary/10" : "hover:bg-muted/40")}
                        >
                          <span className="block text-sm font-medium">{template.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[template.gameName, template.ownerName && t("by", { name: template.ownerName }), template.usageCount ? t("uses", { count: template.usageCount }) : null].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
            {mode === "import" &&
              (canImport ? (
                <div className="rounded-lg border border-dashed p-3">
                  <p className="text-sm">{t("importHelp")}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                      <FileUp /> {t("chooseFiles")}
                    </Button>
                    <span className="text-xs text-muted-foreground">{files.length ? files.map((file) => file.name).join(", ") : t("filesHint")}</span>
                    <input
                      ref={fileInput}
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(event) => {
                        setFiles([...(event.target.files ?? [])].slice(0, 4));
                        setImported(null);
                      }}
                    />
                    <Button type="button" size="sm" disabled={!files.length || !templateId || busy} onClick={runImport}>
                      {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} {t("read")}
                    </Button>
                  </div>
                  {imported && (
                    <div className="mt-3 rounded-md bg-muted/40 p-2 text-sm">
                      <p>{t("found", { count: imported.found })}</p>
                      {imported.unplaced.length > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">{t("unplaced", { list: imported.unplaced.slice(0, 6).join(" ; ") })}</p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{t("expertOnly")}</p>
              ))}
            <div>
              <label className="mb-1 block text-xs text-muted-foreground" htmlFor="character-name">
                {t("name")}
              </label>
              <Input id="character-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={t("namePlaceholder")} maxLength={120} />
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs text-muted-foreground" htmlFor="character-attach">
            {t("attach")}
          </label>
          <select id="character-attach" value={attach} onChange={(event) => setAttach(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
            <option value="">{t("attachNone")}</option>
            {campaigns.filter((campaign) => campaign.status === "active").length > 0 && (
              <optgroup label={t("campaigns")}>
                {campaigns
                  .filter((campaign) => campaign.status === "active")
                  .map((campaign) => (
                    <option key={campaign.id} value={`c:${campaign.id}`}>
                      {campaign.name} · {campaign.playGroupName || tc("friends")}
                    </option>
                  ))}
              </optgroup>
            )}
            {mode !== "pregen" && groups.length > 0 && (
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

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button type="button" disabled={!ready || busy} onClick={create}>
            {busy && <Loader2 className="animate-spin" />}
            {mode === "pregen" ? t("copy") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Portrait({ src, name, size = "md" }: { src?: string; name: string; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "size-20 text-2xl" : size === "sm" ? "size-8 text-sm" : "size-11 text-base";
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cn("shrink-0 rounded-xl object-cover", box)} />
  ) : (
    <span className={cn("flex shrink-0 items-center justify-center rounded-xl bg-secondary font-semibold text-secondary-foreground", box)}>
      {name.trim() ? name.trim()[0].toUpperCase() : <UserRound className="size-1/2" />}
    </span>
  );
}

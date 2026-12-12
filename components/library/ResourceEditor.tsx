"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { useLocale, useTranslations } from "next-intl";
import { Crown, ExternalLink, FileUp, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SegmentedControl } from "@/components/decks/SegmentedControl";
import { Link } from "@/i18n/navigation";
import {
  MAX_FILE_BYTES,
  RESOURCE_KINDS,
  RESOURCE_LANGUAGES,
  RESOURCE_LICENSES,
  RESOURCE_VISIBILITIES,
  blobFolderFor,
  formatBytes,
  isPlayableKind,
  safeFileName,
  type LibraryResource,
  type PlayInfo,
  type ResourceKind,
  type ResourceLanguage,
  type ResourceLicense,
  type ResourceLink,
  type ResourceVisibility,
} from "@/lib/library/model";
import { cn } from "@/lib/utils";
import { KIND_ICONS } from "./kind-icons";

export type EditorGame = { id: string; name: string; slug?: string; products: boolean };
export type EditorProduct = { id: string; name: string };
export type Quota = { used: number; quota: number; allowed: number };

type NumberField = "playersMin" | "playersMax" | "sessionsMin" | "sessionsMax" | "hoursMin" | "hoursMax";
const NUMBER_FIELDS: NumberField[] = ["playersMin", "playersMax", "sessionsMin", "sessionsMax", "hoursMin", "hoursMax"];

const splitList = (value: string) =>
  value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

/**
 * Publier ou modifier une ressource. Le texte et les réglages s'enregistrent
 * d'un bloc ; les fichiers partent un par un du navigateur vers le stockage
 * (jeton de `/api/library/upload`), puis se rattachent — d'où une première
 * création sans fichier.
 */
export function ResourceEditor({
  resource,
  userId,
  games,
  groups,
  quota: initialQuota,
  linkedProducts,
  subscriber,
}: {
  resource?: LibraryResource;
  userId: string;
  games: EditorGame[];
  groups: { id: string; name: string }[];
  quota: Quota;
  linkedProducts: EditorProduct[];
  subscriber: boolean;
}) {
  const t = useTranslations("Library");
  const locale = useLocale();
  const router = useRouter();

  const [kind, setKind] = useState<ResourceKind>(resource?.kind ?? "scenario");
  const [title, setTitle] = useState(resource?.title ?? "");
  const [summary, setSummary] = useState(resource?.summary ?? "");
  const [body, setBody] = useState(resource?.body ?? "");
  const [gameId, setGameId] = useState(resource?.gameId ?? "");
  const [products, setProducts] = useState<EditorProduct[]>(linkedProducts);
  const [language, setLanguage] = useState<ResourceLanguage>(resource?.language ?? (locale as ResourceLanguage) ?? "fr");
  const [visibility, setVisibility] = useState<ResourceVisibility>(resource?.visibility ?? "private");
  const [playGroupId, setPlayGroupId] = useState(resource?.playGroupId ?? "");
  const [license, setLicense] = useState<ResourceLicense>(resource?.license ?? "cc-by-nc");
  const [rights, setRights] = useState(Boolean(resource && resource.visibility !== "private"));
  const [play, setPlay] = useState<Record<NumberField, string>>(() =>
    Object.fromEntries(NUMBER_FIELDS.map((field) => [field, resource?.play?.[field]?.toString() ?? ""])) as Record<
      NumberField,
      string
    >
  );
  const [era, setEra] = useState(resource?.play?.era ?? "");
  const [level, setLevel] = useState(resource?.play?.level ?? "");
  const [themes, setThemes] = useState((resource?.play?.themes ?? []).join(", "));
  const [tags, setTags] = useState((resource?.tags ?? []).join(", "));
  const [links, setLinks] = useState<ResourceLink[]>(resource?.links ?? []);
  const [files, setFiles] = useState(resource?.files ?? []);
  const [quota, setQuota] = useState(initialQuota);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const game = games.find((entry) => entry.id === gameId);
  const playable = isPlayableKind(kind);
  const needsRights = visibility !== "private";

  const buildPlay = (): PlayInfo | null => {
    const numbers = Object.fromEntries(
      NUMBER_FIELDS.map((field) => [field, play[field] ? Number(play[field]) : undefined]).filter(
        ([, value]) => value !== undefined && Number.isFinite(value)
      )
    );
    const info: PlayInfo = {
      ...numbers,
      ...(era.trim() ? { era: era.trim() } : {}),
      ...(level.trim() ? { level: level.trim() } : {}),
      ...(splitList(themes).length ? { themes: splitList(themes).slice(0, 8) } : {}),
    };
    return Object.keys(info).length > 0 ? info : null;
  };

  const save = async () => {
    if (!title.trim()) return;
    if (needsRights && !rights) {
      toast.error(t("editor.rights"));
      return;
    }
    setSaving(true);
    const playInfo = buildPlay();
    const payload = {
      kind,
      title: title.trim(),
      summary: summary.trim() || (resource ? null : undefined),
      body: body.trim() || (resource ? null : undefined),
      gameId: gameId || (resource ? null : undefined),
      productIds: products.map((product) => product.id),
      language,
      visibility,
      playGroupId: visibility === "group" ? playGroupId || undefined : resource ? null : undefined,
      license,
      rightsAttested: needsRights ? rights : undefined,
      play: playInfo ?? (resource ? null : undefined),
      tags: splitList(tags).slice(0, 10),
      links: links.filter((link) => link.url.trim() && link.label.trim()),
    };
    try {
      const response = await fetch(resource ? `/api/library/resources/${resource.id}` : "/api/library/resources", {
        method: resource ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : t("editor.error"));
      toast.success(t("editor.saved"));
      if (resource) router.push(`/library/${resource.id}`);
      else router.replace(`/library/${data.id}?edit=1`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("editor.error"));
    } finally {
      setSaving(false);
    }
  };

  const uploadFiles = async (list: FileList) => {
    if (!resource) return;
    for (const file of Array.from(list)) {
      if (file.size > MAX_FILE_BYTES) {
        toast.error(t("editor.fileTooBig", { name: file.name, max: formatBytes(MAX_FILE_BYTES, locale) }));
        continue;
      }
      setUploading(file.name);
      try {
        const blob = await upload(`${blobFolderFor(userId)}${safeFileName(file.name)}`, file, {
          access: "public",
          handleUploadUrl: "/api/library/upload",
          contentType: file.type || undefined,
        });
        const response = await fetch(`/api/library/resources/${resource.id}/files`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: blob.url, name: file.name }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : t("editor.error"));
        setFiles((data as LibraryResource).files);
        setQuota((current) => ({ ...current, used: current.used + file.size, allowed: Math.max(0, current.allowed - file.size) }));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("editor.error"));
      } finally {
        setUploading(null);
      }
    }
  };

  const patchFile = async (fileId: string, patch: { label?: string | null; gmOnly?: boolean }) => {
    if (!resource) return;
    const response = await fetch(`/api/library/resources/${resource.id}/files/${fileId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    if (!response?.ok) {
      toast.error(t("editor.error"));
      return;
    }
    setFiles(((await response.json()) as LibraryResource).files);
  };

  const removeFile = async (fileId: string) => {
    if (!resource || !confirm(t("editor.removeFileConfirm"))) return;
    const removed = files.find((file) => file.id === fileId);
    const response = await fetch(`/api/library/resources/${resource.id}/files/${fileId}`, { method: "DELETE" }).catch(
      () => null
    );
    if (!response?.ok) {
      toast.error(t("editor.error"));
      return;
    }
    setFiles(((await response.json()) as LibraryResource).files);
    if (removed) setQuota((current) => ({ ...current, used: Math.max(0, current.used - removed.size), allowed: current.allowed + removed.size }));
  };

  const insertGmBlock = () => {
    const area = bodyRef.current;
    const start = area?.selectionStart ?? body.length;
    const end = area?.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || "…";
    const block = `\n:::meneur\n${selected}\n:::\n`;
    setBody(`${body.slice(0, start)}${block}${body.slice(end)}`);
  };

  const quotaPercent = Math.min(100, Math.round((quota.used / Math.max(1, quota.quota)) * 100));

  return (
    <div className="container mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">
          {resource ? t("editor.editTitle", { title: resource.title }) : t("editor.createTitle")}
        </h1>
        {resource ? (
          <Button asChild variant="ghost">
            <Link href={`/library/${resource.id}`}>{t("editor.view")}</Link>
          </Button>
        ) : null}
      </div>

      <Section title={t("editor.kind")}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RESOURCE_KINDS.map((value) => {
            const Icon = KIND_ICONS[value];
            return (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
                className={cn(
                  "flex items-center gap-2 rounded-lg border p-2.5 text-left text-sm transition-colors",
                  kind === value ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"
                )}
              >
                <Icon className="size-4 shrink-0" />
                {t(`kinds.${value}`)}
              </button>
            );
          })}
        </div>
      </Section>

      <Section>
        <Field label={t("editor.title")} htmlFor="resource-title">
          <Input
            id="resource-title"
            value={title}
            maxLength={140}
            placeholder={t("editor.titlePlaceholder")}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label={t("editor.summary")} htmlFor="resource-summary">
          <Textarea
            id="resource-summary"
            value={summary}
            maxLength={600}
            rows={2}
            placeholder={t("editor.summaryPlaceholder")}
            onChange={(event) => setSummary(event.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("editor.game")} htmlFor="resource-game">
            <SearchableSelect
              id="resource-game"
              label={t("editor.game")}
              value={gameId || "none"}
              allValue="none"
              allLabel={t("editor.noGame")}
              onValueChange={(value) => {
                setGameId(value === "none" ? "" : value);
                setProducts([]);
              }}
              options={games.map((entry) => ({ value: entry.id, label: entry.name }))}
            />
          </Field>
          <Field label={t("editor.language")} htmlFor="resource-language">
            <Select value={language} onValueChange={(value) => setLanguage(value as ResourceLanguage)}>
              <SelectTrigger id="resource-language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RESOURCE_LANGUAGES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`languages.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {game?.products ? (
          <ProductPicker game={game} value={products} onChange={setProducts} />
        ) : null}
      </Section>

      <Section title={t("editor.body")} hint={t("editor.bodyHint")}>
        <div className="flex flex-wrap justify-end">
          <Button type="button" variant="outline" size="sm" onClick={insertGmBlock}>
            <Crown />
            {t("editor.insertGm")}
          </Button>
        </div>
        <Textarea
          ref={bodyRef}
          value={body}
          maxLength={60_000}
          rows={16}
          className="font-mono text-sm"
          placeholder={t("editor.bodyPlaceholder")}
          onChange={(event) => setBody(event.target.value)}
        />
      </Section>

      {playable ? (
        <Section title={t("editor.play")}>
          <div className="grid gap-3 sm:grid-cols-3">
            {NUMBER_FIELDS.map((field) => (
              <Field key={field} label={t(`editor.${field}`)} htmlFor={`play-${field}`}>
                <Input
                  id={`play-${field}`}
                  type="number"
                  min={field.startsWith("hours") ? 0.5 : 1}
                  step={field.startsWith("hours") ? 0.5 : 1}
                  value={play[field]}
                  onChange={(event) => setPlay((current) => ({ ...current, [field]: event.target.value }))}
                />
              </Field>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("editor.era")} htmlFor="play-era">
              <Input id="play-era" value={era} maxLength={80} placeholder={t("editor.eraPlaceholder")} onChange={(event) => setEra(event.target.value)} />
            </Field>
            <Field label={t("editor.level")} htmlFor="play-level">
              <Input id="play-level" value={level} maxLength={80} placeholder={t("editor.levelPlaceholder")} onChange={(event) => setLevel(event.target.value)} />
            </Field>
          </div>
          <Field label={t("editor.themes")} htmlFor="play-themes">
            <Input id="play-themes" value={themes} placeholder={t("editor.themesPlaceholder")} onChange={(event) => setThemes(event.target.value)} />
          </Field>
        </Section>
      ) : null}

      <Section title={t("editor.files")} hint={t("editor.filesHint", { max: formatBytes(MAX_FILE_BYTES, locale) })}>
        {resource ? (
          <>
            <ul className="flex flex-col gap-2">
              {files.map((file) => (
                <li key={file.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate text-sm font-medium">{file.name}</p>
                    <p className="text-xs text-muted-foreground">{formatBytes(file.size, locale)}</p>
                  </div>
                  <Input
                    aria-label={t("editor.fileLabel")}
                    placeholder={t("editor.fileLabel")}
                    defaultValue={file.label ?? ""}
                    maxLength={80}
                    className="h-8 w-48"
                    onBlur={(event) => {
                      const value = event.target.value.trim();
                      if (value !== (file.label ?? "")) void patchFile(file.id, { label: value || null });
                    }}
                  />
                  <label className="flex items-center gap-1.5 text-xs">
                    <Checkbox
                      checked={Boolean(file.gmOnly)}
                      onCheckedChange={(checked) => void patchFile(file.id, { gmOnly: checked === true })}
                    />
                    {t("editor.fileGm")}
                  </label>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("editor.removeFile")} onClick={() => void removeFile(file.id)}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" asChild disabled={uploading !== null || quota.allowed <= 0}>
                <label className={cn("cursor-pointer", (uploading !== null || quota.allowed <= 0) && "pointer-events-none opacity-50")}>
                  {uploading ? <Loader2 className="animate-spin" /> : <FileUp />}
                  {uploading ? t("editor.uploading", { name: uploading }) : t("editor.addFiles")}
                  <input
                    type="file"
                    multiple
                    className="sr-only"
                    accept="application/pdf,image/png,image/jpeg,image/webp,application/zip,.zip"
                    onChange={(event) => {
                      if (event.target.files) void uploadFiles(event.target.files);
                      event.target.value = "";
                    }}
                  />
                </label>
              </Button>
            </div>
            <div className="flex flex-col gap-1">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className={cn("h-full", quotaPercent >= 90 ? "bg-destructive" : "bg-primary")} style={{ width: `${quotaPercent}%` }} />
              </div>
              <p className="text-xs text-muted-foreground">
                {t("editor.quota", { used: formatBytes(quota.used, locale), quota: formatBytes(quota.quota, locale) })}
                {!subscriber ? (
                  <>
                    {" · "}
                    <Link href="/pricing" className="underline">
                      {t("editor.quotaUpsell")}
                    </Link>
                  </>
                ) : null}
              </p>
              {quota.allowed <= 0 ? <p className="text-xs text-destructive">{t("editor.quotaFull")}</p> : null}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t("editor.filesSaveFirst")}</p>
        )}
      </Section>

      <Section title={t("editor.links")}>
        {links.map((link, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t("editor.linkLabel")}
              placeholder={t("editor.linkLabel")}
              value={link.label}
              maxLength={80}
              className="min-w-32 flex-1"
              onChange={(event) => setLinks(links.map((entry, i) => (i === index ? { ...entry, label: event.target.value } : entry)))}
            />
            <Input
              aria-label={t("editor.linkUrl")}
              placeholder="https://"
              value={link.url}
              className="min-w-48 flex-[2]"
              onChange={(event) => setLinks(links.map((entry, i) => (i === index ? { ...entry, url: event.target.value } : entry)))}
            />
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("editor.removeLink")} onClick={() => setLinks(links.filter((_, i) => i !== index))}>
              <X />
            </Button>
          </div>
        ))}
        {links.length < 10 ? (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => setLinks([...links, { label: "", url: "" }])}>
              <ExternalLink />
              {t("editor.addLink")}
            </Button>
          </div>
        ) : null}
        <Field label={t("editor.tags")} htmlFor="resource-tags">
          <Input id="resource-tags" value={tags} placeholder={t("editor.tagsPlaceholder")} onChange={(event) => setTags(event.target.value)} />
        </Field>
      </Section>

      <Section title={t("editor.visibility")}>
        <SegmentedControl
          label={t("editor.visibility")}
          value={visibility}
          options={RESOURCE_VISIBILITIES.map((value) => ({
            value,
            label: t(`visibility.${value}`),
            hint: t(`visibilityHints.${value}`),
          }))}
          onChange={setVisibility}
          className="flex-wrap"
        />
        <p className="text-xs text-muted-foreground">{t(`visibilityHints.${visibility}`)}</p>
        {visibility === "group" ? (
          groups.length > 0 ? (
            <Field label={t("editor.group")} htmlFor="resource-group">
              <Select value={playGroupId} onValueChange={setPlayGroupId}>
                <SelectTrigger id="resource-group">
                  <SelectValue placeholder={t("editor.groupPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  {groups.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : (
            <p className="text-sm text-destructive">{t("editor.noGroups")}</p>
          )
        ) : null}
        <Field label={t("editor.license")} htmlFor="resource-license">
          <Select value={license} onValueChange={(value) => setLicense(value as ResourceLicense)}>
            <SelectTrigger id="resource-license">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RESOURCE_LICENSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`licenses.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {needsRights ? (
          <div className="flex flex-col gap-1 rounded-lg border p-3">
            <label className="flex items-start gap-2 text-sm font-medium">
              <Checkbox checked={rights} onCheckedChange={(checked) => setRights(checked === true)} className="mt-0.5" />
              {t("editor.rights")}
            </label>
            <p className="text-xs text-muted-foreground">{t("editor.rightsHint")}</p>
            <p className="text-xs text-muted-foreground">{t("editor.reviewNotice")}</p>
          </div>
        ) : null}
      </Section>

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()} disabled={saving}>
          {t("editor.cancel")}
        </Button>
        <Button
          type="button"
          onClick={() => void save()}
          disabled={saving || !title.trim() || (needsRights && !rights) || (visibility === "group" && !playGroupId)}
        >
          {saving ? <Loader2 className="animate-spin" /> : resource ? null : <Plus />}
          {saving ? t("editor.saving") : resource ? t("editor.save") : t("editor.create")}
        </Button>
      </div>
    </div>
  );
}

function Section({ title, hint, children }: { title?: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      {title ? (
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

/** Les produits du catalogue que la ressource accompagne, cherchés dans le jeu choisi. */
function ProductPicker({
  game,
  value,
  onChange,
}: {
  game: EditorGame;
  value: EditorProduct[];
  onChange: (value: EditorProduct[]) => void;
}) {
  const t = useTranslations("Library.editor");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<EditorProduct[]>([]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ search: query.trim(), limit: "12", edition: "all" });
      void fetch(`/api/games/${game.slug ?? game.id}/products?${params.toString()}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : { items: [] }))
        .then((data: { items?: { id: string; name: string }[] }) =>
          setResults((data.items ?? []).map((item) => ({ id: item.id, name: item.name })))
        )
        .catch(() => undefined);
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, game.id, game.slug]);

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="resource-products">{t("products")}</Label>
      <p className="text-xs text-muted-foreground">{t("productsHint")}</p>
      {value.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((product) => (
            <span key={product.id} className="inline-flex items-center gap-1 rounded-full border bg-muted px-2.5 py-1 text-xs">
              {product.name}
              <button type="button" aria-label={product.name} onClick={() => onChange(value.filter((entry) => entry.id !== product.id))}>
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {value.length < 10 ? (
        <>
          <Input id="resource-products" value={query} placeholder={t("productSearch")} onChange={(event) => setQuery(event.target.value)} />
          {results.length > 0 ? (
            <ul className="flex max-h-48 flex-col overflow-y-auto rounded-lg border">
              {results
                .filter((result) => !value.some((entry) => entry.id === result.id))
                .map((result) => (
                  <li key={result.id}>
                    <button
                      type="button"
                      className="w-full px-3 py-1.5 text-left text-sm hover:bg-muted"
                      onClick={() => {
                        onChange([...value, result]);
                        setQuery("");
                      }}
                    >
                      {result.name}
                    </button>
                  </li>
                ))}
            </ul>
          ) : query.trim().length >= 2 ? (
            <p className="text-xs text-muted-foreground">{t("productNone")}</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

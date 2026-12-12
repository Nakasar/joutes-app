"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  BookMarked,
  Check,
  Crown,
  Download,
  ExternalLink,
  FileArchive,
  FileImage,
  FileText,
  Heart,
  History,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import ReportButton from "@/components/ReportButton";
import ProductTracking from "@/components/products/ProductTracking";
import { CommunityLine } from "@/components/products/ProductAbout";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import type { LibraryReview } from "@/lib/db/library-resources";
import {
  formatBytes,
  isPlayableKind,
  nextVersionNumber,
  type FileKind,
  type LibraryResource,
  type ResourceFile,
} from "@/lib/library/model";
import type { CommunityStats, Tracking } from "@/lib/products/tracking";
import { AddToCollectionDialog } from "./AddToCollectionDialog";
import { KIND_ICONS } from "./kind-icons";
import { playFacts } from "./play-facts";
import { ResourceBody } from "./ResourceBody";
import { ResourceCard } from "./ResourceCard";
import { ReviewsSection } from "./ReviewsSection";

export type LinkedProduct = { id: string; name: string; image?: string; href: string };

const FILE_ICONS: Record<FileKind, typeof FileText> = { pdf: FileText, image: FileImage, zip: FileArchive };

/**
 * La fiche d'une ressource : le texte (blocs meneur repliés), les fichiers, la
 * table (joueurs, séances, durée), mon suivi pour un scénario, les avis, et
 * ce que l'auteur ou un modérateur peut en faire.
 */
export function ResourceView({
  resource,
  favorite: initialFavorite,
  myReview,
  reviews,
  isAuthor,
  moderator,
  signedIn,
  products,
  authorOthers,
  tracking,
  community: initialCommunity,
  shareKey: viewedWithKey,
}: {
  /** La clé `?k=` avec laquelle la page a été ouverte (ressource « par lien »). */
  shareKey?: string;
  resource: LibraryResource;
  favorite: boolean;
  myReview: LibraryReview | null;
  reviews: { reviews: LibraryReview[]; total: number };
  isAuthor: boolean;
  moderator: boolean;
  signedIn: boolean;
  products: LinkedProduct[];
  authorOthers: LibraryResource[];
  tracking: Tracking | null;
  community: CommunityStats | null;
}) {
  const t = useTranslations("Library");
  const locale = useLocale();
  const router = useRouter();
  const [favorite, setFavorite] = useState(initialFavorite);
  const [favorites, setFavorites] = useState(resource.stats.favorites);
  const [showGmFiles, setShowGmFiles] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [community, setCommunity] = useState(initialCommunity);
  // Une ressource « par lien » se lit avec sa clé : chaque appel la reporte.
  const shareKey = resource.visibility === "unlisted" ? (resource.shareKey ?? viewedWithKey) : undefined;
  const keyQuery = shareKey ? `?k=${shareKey}` : "";

  const Icon = KIND_ICONS[resource.kind];
  const playable = isPlayableKind(resource.kind) && Boolean(resource.gameId);
  const facts = playFacts(resource.play, t);
  const date = (iso?: string) => (iso ? DateTime.fromISO(iso).setLocale(locale).toLocaleString(DateTime.DATE_MED) : "");

  const playerFiles = resource.files.filter((file) => !file.gmOnly);
  const gmFiles = resource.files.filter((file) => file.gmOnly);

  const toggleFavorite = async () => {
    if (!signedIn) {
      toast.info(t("resource.signInToFavorite"));
      return;
    }
    const next = !favorite;
    setFavorite(next);
    const response = await fetch(`/api/library/resources/${resource.id}/favorite${keyQuery}`, {
      method: next ? "PUT" : "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      setFavorite(!next);
      return;
    }
    const data: { count: number } = await response.json();
    setFavorites(data.count);
  };

  const copyLink = async () => {
    const link = `${window.location.href.split("?")[0]!}${keyQuery}`;
    await navigator.clipboard?.writeText(link).catch(() => undefined);
    toast.success(t("resource.copied"));
  };

  const remove = async () => {
    setBusy(true);
    const response = await fetch(`/api/library/resources/${resource.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      toast.error(t("editor.error"));
      return;
    }
    router.push("/account?tab=library");
  };

  const moderate = async (decision: "approve" | "reject", reason?: string) => {
    setBusy(true);
    const response = await fetch(`/api/library/resources/${resource.id}/moderation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, ...(reason ? { reason } : {}) }),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      toast.error(t("editor.error"));
      return;
    }
    setRejectOpen(false);
    router.refresh();
  };

  const about: { label: string; value: React.ReactNode }[] = [
    facts.players ? { label: t("resource.players"), value: facts.players } : null,
    facts.sessions ? { label: t("resource.sessions"), value: facts.sessions } : null,
    facts.hours ? { label: t("resource.duration"), value: facts.hours } : null,
    resource.play?.era ? { label: t("resource.era"), value: resource.play.era } : null,
    resource.play?.level ? { label: t("resource.level"), value: resource.play.level } : null,
    resource.play?.themes?.length ? { label: t("resource.themes"), value: resource.play.themes.join(", ") } : null,
    resource.game
      ? {
          label: t("resource.game"),
          value: <Link href={`/games/${resource.game.slug ?? resource.game.id}`} className="hover:underline">{resource.game.name}</Link>,
        }
      : null,
    { label: t("resource.language"), value: t(`languages.${resource.language}`) },
    { label: t("resource.license"), value: t(`licenseShort.${resource.license}`) },
    resource.playGroup && resource.visibility === "group"
      ? {
          label: t("resource.group"),
          value: <Link href={`/play-groups/${resource.playGroup.id}`} className="hover:underline">{resource.playGroup.name}</Link>,
        }
      : null,
  ].filter(Boolean) as { label: string; value: React.ReactNode }[];

  return (
    <div className="container mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <Link href="/library" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        {t("resource.back")}
      </Link>

      {resource.status === "pending" ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{t("resource.pendingNotice")}</p>
      ) : resource.status === "rejected" ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <p>{t("resource.rejectedNotice")}</p>
          {resource.statusReason ? <p className="mt-1">{t("resource.rejectedReason", { reason: resource.statusReason })}</p> : null}
        </div>
      ) : null}

      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 font-medium text-primary">
            <Icon className="size-4" />
            {t(`kinds.${resource.kind}`)}
          </span>
          {resource.game ? <span>{resource.game.name}</span> : null}
          {resource.visibility !== "public" ? (
            <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
              <Lock className="size-3" />
              {t(`visibility.${resource.visibility}`)}
            </span>
          ) : null}
        </div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{resource.title}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {resource.author ? (
            <Link href={resource.author.path} className="inline-flex items-center gap-2 font-medium text-foreground hover:underline">
              {resource.author.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={resource.author.avatar} alt="" className="size-6 rounded-full" />
              ) : null}
              {resource.author.name}
            </Link>
          ) : null}
          <span>{t("resource.version", { version: resource.version })}</span>
          <span>{t("resource.updated", { date: date(resource.updatedAt) })}</span>
          <span>{t("resource.stats", { favorites, downloads: resource.stats.downloads })}</span>
        </div>
        {resource.summary ? <p className="max-w-3xl text-lg text-muted-foreground">{resource.summary}</p> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant={favorite ? "default" : "outline"} onClick={() => void toggleFavorite()}>
            <Heart className={favorite ? "fill-current" : undefined} />
            {favorite ? t("resource.favorite") : t("resource.addFavorite")}
          </Button>
          {signedIn ? (
            <Button type="button" variant="outline" onClick={() => setCollectionOpen(true)}>
              <BookMarked />
              {t("resource.addToCollection")}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={() => void copyLink()}>
            <Link2 />
            {t("resource.share")}
          </Button>
          {isAuthor ? (
            <>
              <Button asChild variant="outline">
                <Link href={`/library/${resource.id}?edit=1`}>
                  <Pencil />
                  {t("resource.edit")}
                </Link>
              </Button>
              <Button type="button" variant="outline" onClick={() => setVersionOpen(true)}>
                <Sparkles />
                {t("resource.newVersion")}
              </Button>
            </>
          ) : null}
          {isAuthor || moderator ? (
            <Button type="button" variant="ghost" className="text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 />
              {t("resource.delete")}
            </Button>
          ) : null}
          {!isAuthor ? <ReportButton contentType="library-resource" contentId={resource.id} withLabel size="sm" /> : null}
        </div>

        {moderator && resource.status === "pending" ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
            <span className="text-sm font-semibold">{t("resource.moderation")}</span>
            <Button type="button" size="sm" disabled={busy} onClick={() => void moderate("approve")}>
              <Check />
              {t("resource.approve")}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setRejectOpen(true)}>
              {t("resource.reject")}
            </Button>
          </div>
        ) : null}
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {resource.files.length > 0 ? (
            <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <h2 className="text-lg font-semibold">{t("resource.files")}</h2>
              <ul className="flex flex-col gap-2">
                {playerFiles.map((file) => (
                  <FileRow key={file.id} resourceId={resource.id} file={file} locale={locale} keyQuery={keyQuery} />
                ))}
              </ul>
              {gmFiles.length > 0 ? (
                showGmFiles ? (
                  <ul className="flex flex-col gap-2">
                    {gmFiles.map((file) => (
                      <FileRow key={file.id} resourceId={resource.id} file={file} locale={locale} keyQuery={keyQuery} />
                    ))}
                  </ul>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowGmFiles(true)}
                    className="inline-flex w-fit items-center gap-2 rounded-lg border border-dashed border-amber-500/50 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
                  >
                    <Crown className="size-4" />
                    {t("resource.gmFilesHidden", { count: gmFiles.length })} · {t("resource.showGmFiles")}
                  </button>
                )
              ) : null}
            </section>
          ) : null}

          <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <h2 className="text-lg font-semibold">{t("resource.content")}</h2>
            {resource.body ? (
              <ResourceBody body={resource.body} />
            ) : (
              <p className="text-sm text-muted-foreground">{t("resource.noContent")}</p>
            )}
          </section>

          {resource.links.length > 0 ? (
            <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <h2 className="text-lg font-semibold">{t("resource.links")}</h2>
              <ul className="flex flex-col gap-1">
                {resource.links.map((link) => (
                  <li key={link.url}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                      className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
                    >
                      <ExternalLink className="size-4" />
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {playable && signedIn ? (
            <ProductTracking
              baseUrl={`/api/library/resources/${resource.id}/tracking`}
              query={keyQuery}
              productName={resource.title}
              adventure
              scenarios={[]}
              tracking={tracking}
              onCommunity={setCommunity}
            />
          ) : null}

          <ReviewsSection
            resourceId={resource.id}
            stats={resource.stats}
            initial={reviews}
            myReview={myReview}
            playable={playable}
            signedIn={signedIn}
            isAuthor={isAuthor}
            moderator={moderator}
            shareKey={shareKey}
          />
        </div>

        <aside className="flex flex-col gap-4">
          {resource.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={resource.coverUrl} alt="" className="w-full rounded-xl border object-cover" />
          ) : null}

          <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            <h2 className="text-sm font-semibold">{t("resource.about")}</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              {about.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="min-w-0 break-words">{row.value}</dd>
                </div>
              ))}
            </dl>
            {community && community.members > 0 ? <CommunityLine community={community} adventure /> : null}
            {resource.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-1">
                {resource.tags.map((tag) => (
                  <span key={tag} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    {tag}
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          {products.length > 0 ? (
            <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <h2 className="text-sm font-semibold">{t("resource.products")}</h2>
              <ul className="flex flex-col gap-2">
                {products.map((product) => (
                  <li key={product.id}>
                    <Link href={product.href} className="flex items-center gap-2 text-sm hover:underline">
                      {product.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={product.image} alt="" className="h-10 w-8 shrink-0 rounded object-cover" />
                      ) : null}
                      <span className="min-w-0">{product.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {resource.versions.length > 0 ? (
            <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
                <History className="size-4" />
                {t("resource.versions")}
              </h2>
              <ol className="flex flex-col gap-2">
                {[...resource.versions].reverse().slice(0, 8).map((version) => (
                  <li key={`${version.number}-${version.at}`} className="text-sm">
                    <span className="font-medium">{t("resource.versionAt", { version: version.number, date: date(version.at) })}</span>
                    {version.notes ? <p className="text-xs text-muted-foreground">{version.notes}</p> : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {authorOthers.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t("resource.authorResources")}</h2>
              {authorOthers.map((other) => (
                <ResourceCard key={other.id} resource={other} compact />
              ))}
            </section>
          ) : null}
        </aside>
      </div>

      {signedIn ? (
        <AddToCollectionDialog
          open={collectionOpen}
          onOpenChange={setCollectionOpen}
          item={{ type: "resource", id: resource.id }}
          gameId={resource.gameId}
        />
      ) : null}
      {isAuthor ? (
        <VersionDialog
          open={versionOpen}
          onOpenChange={setVersionOpen}
          resourceId={resource.id}
          suggested={nextVersionNumber(resource.version)}
          onDone={() => router.refresh()}
        />
      ) : null}
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("resource.delete")}
        description={t("resource.deleteConfirm")}
        confirmLabel={t("resource.delete")}
        cancelLabel={t("versionDialog.cancel")}
        destructive
        busy={busy}
        onConfirm={() => void remove()}
      />
      {moderator ? (
        <RejectDialog open={rejectOpen} onOpenChange={setRejectOpen} busy={busy} onReject={(reason) => void moderate("reject", reason)} />
      ) : null}
    </div>
  );
}

function FileRow({
  resourceId,
  file,
  locale,
  keyQuery,
}: {
  resourceId: string;
  file: ResourceFile;
  locale: string;
  keyQuery: string;
}) {
  const t = useTranslations("Library.resource");
  const FileIcon = FILE_ICONS[file.kind];
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border p-2">
      <FileIcon className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{file.label ?? file.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {file.label ? `${file.name} · ` : ""}
          {formatBytes(file.size, locale)}
          {file.gmOnly ? ` · ${t("gmFile")}` : ""}
        </p>
      </div>
      <Button asChild size="sm" variant="outline">
        <a href={`/api/library/resources/${resourceId}/files/${file.id}${keyQuery}`} target="_blank" rel="noopener">
          <Download />
          {t("download")}
        </a>
      </Button>
    </li>
  );
}

function VersionDialog({
  open,
  onOpenChange,
  resourceId,
  suggested,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceId: string;
  suggested: string;
  onDone: () => void;
}) {
  const t = useTranslations("Library.versionDialog");
  const [number, setNumber] = useState(suggested);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const response = await fetch(`/api/library/resources/${resourceId}/versions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ number: number.trim() || undefined, notes: notes.trim() || undefined }),
    }).catch(() => null);
    setBusy(false);
    const data = await response?.json().catch(() => null);
    if (!response?.ok) {
      toast.error(typeof data?.error === "string" ? data.error : "Erreur");
      return;
    }
    onOpenChange(false);
    setNotes("");
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <label htmlFor="version-number" className="text-xs font-medium">
            {t("number")}
          </label>
          <Input id="version-number" value={number} maxLength={20} onChange={(event) => setNumber(event.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="version-notes" className="text-xs font-medium">
            {t("notes")}
          </label>
          <Textarea
            id="version-notes"
            value={notes}
            maxLength={500}
            rows={3}
            placeholder={t("notesPlaceholder")}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {t("cancel")}
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({
  open,
  onOpenChange,
  busy,
  onReject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onReject: (reason: string) => void;
}) {
  const t = useTranslations("Library.resource");
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("reject")}</DialogTitle>
        </DialogHeader>
        <label htmlFor="reject-reason" className="text-xs font-medium">
          {t("rejectReason")}
        </label>
        <Textarea id="reject-reason" value={reason} maxLength={500} rows={3} onChange={(event) => setReason(event.target.value)} />
        <DialogFooter>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => onReject(reason.trim())}>
            {t("reject")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

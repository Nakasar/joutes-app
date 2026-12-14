"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowLeft, ArrowUp, BookMarked, Check, Link2, Loader2, Package, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import ReportButton from "@/components/ReportButton";
import { SegmentedControl } from "@/components/decks/SegmentedControl";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import type { CollectionEntry, HydratedCollection } from "@/lib/db/library-collections";
import { COLLECTION_VISIBILITIES, type CollectionItem, type CollectionVisibility } from "@/lib/library/model";
import { ResourceCard } from "./ResourceCard";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import RichText from "@/components/rich-text/RichText";

const sameItem = (item: CollectionItem, entry: CollectionEntry) =>
  entry.type === "resource"
    ? item.type === "resource" && item.id === entry.resource.id
    : item.type === "product" && item.id === entry.product.id && item.gameId === entry.product.gameId;

/**
 * Une collection thématique : une liste ordonnée et commentée de ressources
 * et de produits du catalogue, que d'autres membres peuvent suivre.
 */
export function CollectionView({
  collection: initial,
  following: initialFollowing,
  isOwner,
  moderator,
  signedIn,
  shareKey: viewedWithKey,
}: {
  collection: HydratedCollection;
  following: boolean;
  isOwner: boolean;
  moderator: boolean;
  signedIn: boolean;
  /** La clé `?k=` avec laquelle la page a été ouverte (collection « par lien »). */
  shareKey?: string;
}) {
  const t = useTranslations("Library");
  const router = useRouter();
  const [collection, setCollection] = useState(initial);
  const [following, setFollowing] = useState(initialFollowing);
  const [followers, setFollowers] = useState(initial.followers);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description ?? "");
  const [visibility, setVisibility] = useState<CollectionVisibility>(initial.visibility);
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const entries = collection.entries ?? [];
  // Une collection « par lien » se lit avec sa clé : le suivi et le lien copié la reportent.
  const shareKey = collection.visibility === "unlisted" ? (collection.shareKey ?? viewedWithKey) : undefined;
  const keyQuery = shareKey ? `?k=${shareKey}` : "";

  const copyLink = async () => {
    await navigator.clipboard?.writeText(`${window.location.href.split("?")[0]!}${keyQuery}`).catch(() => undefined);
    toast.success(t("resource.copied"));
  };

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    const response = await fetch(`/api/library/collections/${collection.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      toast.error(t("editor.error"));
      return false;
    }
    router.refresh();
    return true;
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = entries[index + direction];
    const current = entries[index];
    if (!target || !current) return;
    const items = [...collection.items];
    const from = items.findIndex((item) => sameItem(item, current));
    const to = items.findIndex((item) => sameItem(item, target));
    if (from < 0 || to < 0) return;
    [items[from], items[to]] = [items[to]!, items[from]!];
    const nextEntries = [...entries];
    [nextEntries[index], nextEntries[index + direction]] = [target, current];
    setCollection({ ...collection, items, entries: nextEntries });
    await patch({ items });
  };

  const removeEntry = async (entry: CollectionEntry) => {
    const items = collection.items.filter((item) => !sameItem(item, entry));
    setCollection({ ...collection, items, entries: entries.filter((other) => other !== entry) });
    await patch({ items });
  };

  const saveDetails = async () => {
    const ok = await patch({ title: title.trim(), description: description.trim() || null, visibility });
    if (ok) {
      setCollection({ ...collection, title: title.trim(), description: description.trim() || undefined, visibility });
      setEditing(false);
    }
  };

  const toggleFollow = async () => {
    const next = !following;
    setFollowing(next);
    const response = await fetch(`/api/library/collections/${collection.id}/follow${keyQuery}`, {
      method: next ? "PUT" : "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      setFollowing(!next);
      return;
    }
    const data: { followers: number } = await response.json();
    setFollowers(data.followers);
  };

  const remove = async () => {
    setBusy(true);
    const response = await fetch(`/api/library/collections/${collection.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      toast.error(t("editor.error"));
      return;
    }
    router.push("/library?vue=collections");
  };

  return (
    <div className="container mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <Link
        href="/library?vue=collections"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t("collections.title")}
      </Link>

      {editing ? (
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("collections.titleField")}
            <Input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("collections.description")}
            <RichTextEditor variant="compact" value={description} maxLength={1000} rows={3} onChange={setDescription} />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">{t("collections.visibility")}</span>
            <SegmentedControl
              label={t("collections.visibility")}
              value={visibility}
              options={COLLECTION_VISIBILITIES.map((value) => ({ value, label: t(`visibility.${value}`) }))}
              onChange={setVisibility}
            />
            <p className="text-xs text-muted-foreground">{t(`collectionVisibilityHints.${visibility}`)}</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
              {t("collections.cancel")}
            </Button>
            <Button type="button" onClick={() => void saveDetails()} disabled={busy || !title.trim()}>
              {busy ? <Loader2 className="animate-spin" /> : <Check />}
              {t("collections.save")}
            </Button>
          </div>
        </div>
      ) : (
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <BookMarked className="size-5 text-primary" />
            <span>{t("collections.items", { count: entries.length })}</span>
            <span>·</span>
            <span>{t("collections.followers", { count: followers })}</span>
            {collection.visibility !== "public" ? (
              <span className="rounded-full border px-2 py-0.5 text-xs">{t(`visibility.${collection.visibility}`)}</span>
            ) : null}
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{collection.title}</h1>
          {collection.owner ? (
            <Link href={collection.owner.path} className="w-fit text-sm font-medium hover:underline">
              {t("collections.by", { name: collection.owner.name })}
            </Link>
          ) : null}
          {collection.description ? (
            <RichText markdown={collection.description} size="base" inheritColor className="max-w-3xl text-muted-foreground" />
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {signedIn && !isOwner ? (
              <Button type="button" variant={following ? "default" : "outline"} onClick={() => void toggleFollow()}>
                {following ? <Check /> : null}
                {following ? t("collections.following") : t("collections.follow")}
              </Button>
            ) : null}
            {collection.visibility !== "private" ? (
              <Button type="button" variant="ghost" onClick={() => void copyLink()}>
                <Link2 />
                {t("resource.share")}
              </Button>
            ) : null}
            {isOwner ? (
              <Button type="button" variant="outline" onClick={() => setEditing(true)}>
                <Pencil />
                {t("collections.edit")}
              </Button>
            ) : null}
            {isOwner || moderator ? (
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => setDeleteOpen(true)}>
                <Trash2 />
                {t("collections.delete")}
              </Button>
            ) : null}
            {!isOwner ? <ReportButton contentType="library-collection" contentId={collection.id} withLabel size="sm" /> : null}
          </div>
        </header>
      )}

      {entries.length === 0 ? (
        <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">{t("collections.emptyCollection")}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {entries.map((entry, index) => (
            <li key={entry.type === "resource" ? entry.resource.id : `${entry.product.gameId}:${entry.product.id}`} className="flex gap-3">
              <span className="mt-4 w-6 shrink-0 text-right text-sm font-semibold text-muted-foreground">{index + 1}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {entry.type === "resource" ? (
                  <ResourceCard resource={entry.resource} />
                ) : (
                  <Link
                    href={`/games/${entry.product.gameSlug ?? entry.product.gameId}/products?product=${encodeURIComponent(entry.product.id)}`}
                    className="flex items-center gap-3 rounded-xl border bg-card p-4 hover:border-primary/50"
                  >
                    {entry.product.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={entry.product.image} alt="" className="h-16 w-12 shrink-0 rounded object-cover" />
                    ) : (
                      <Package className="size-8 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">
                        {t("collections.product")}
                        {entry.product.gameName ? ` · ${entry.product.gameName}` : ""}
                      </p>
                      <p className="font-semibold">{entry.product.name}</p>
                    </div>
                  </Link>
                )}
                {entry.note ? (
                  <p className="rounded-lg bg-muted px-3 py-2 text-sm italic">{entry.note}</p>
                ) : null}
              </div>
              {isOwner ? (
                <div className="flex shrink-0 flex-col gap-1">
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("collections.moveUp")} disabled={busy || index === 0} onClick={() => void move(index, -1)}>
                    <ArrowUp />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("collections.moveDown")} disabled={busy || index === entries.length - 1} onClick={() => void move(index, 1)}>
                    <ArrowDown />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("collections.remove")} disabled={busy} onClick={() => void removeEntry(entry)}>
                    <X />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {collection.hiddenCount ? (
        <p className="text-sm text-muted-foreground">{t("collections.hidden", { count: collection.hiddenCount })}</p>
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("collections.delete")}
        description={t("collections.deleteConfirm")}
        confirmLabel={t("collections.delete")}
        cancelLabel={t("collections.cancel")}
        destructive
        busy={busy}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

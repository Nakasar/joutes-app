"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BookMarked, Check, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import type { CollectionItem, LibraryCollection } from "@/lib/library/model";

/**
 * Range une ressource (ou un produit du catalogue) dans une de mes
 * collections, avec une note facultative ; crée la collection au besoin.
 */
export function AddToCollectionDialog({
  open,
  onOpenChange,
  item,
  gameId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: CollectionItem;
  /** Le jeu donné à une collection créée ici. */
  gameId?: string;
}) {
  const t = useTranslations("Library.collectionDialog");
  const [collections, setCollections] = useState<LibraryCollection[] | null>(null);
  const [note, setNote] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch("/api/library/me?only=collections")
      .then((response) => (response.ok ? response.json() : { collections: [] }))
      .then((data: { collections: LibraryCollection[] }) => {
        if (!cancelled) setCollections(data.collections);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const contains = (collection: LibraryCollection) =>
    collection.items.some(
      (entry) =>
        entry.type === item.type &&
        entry.id === item.id &&
        (entry.type !== "product" || item.type !== "product" || entry.gameId === item.gameId),
    );

  const entry = { ...item, ...(note.trim() ? { note: note.trim() } : {}) };

  const add = async (collection: LibraryCollection) => {
    setBusy(collection.id);
    const response = await fetch(`/api/library/collections/${collection.id}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    }).catch(() => null);
    setBusy(null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok) {
      toast.error(typeof data?.error === "string" ? data.error : "Erreur");
      return;
    }
    setCollections((current) => current?.map((entry) => (entry.id === collection.id ? data : entry)) ?? null);
    toast.success(collection.title);
  };

  const create = async () => {
    if (!title.trim()) return;
    setBusy("new");
    const response = await fetch("/api/library/collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim(), ...(gameId ? { gameId } : {}), visibility: "public", items: [entry] }),
    }).catch(() => null);
    setBusy(null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok) {
      toast.error(typeof data?.error === "string" ? data.error : "Erreur");
      return;
    }
    setCollections((current) => [data, ...(current ?? [])]);
    setTitle("");
    toast.success(data.title);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1">
          <label htmlFor="collection-note" className="text-xs font-medium">
            {t("note")}
          </label>
          <Input
            id="collection-note"
            value={note}
            maxLength={300}
            placeholder={t("notePlaceholder")}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        {collections === null ? (
          <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
        ) : collections.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {collections.map((collection) => {
              const inside = contains(collection);
              return (
                <li key={collection.id} className="flex items-center gap-2 rounded-lg border p-2">
                  <BookMarked className="size-4 shrink-0 text-primary" />
                  <Link
                    href={`/library/collections/${collection.id}`}
                    className="min-w-0 flex-1 truncate text-sm hover:underline"
                  >
                    {collection.title}
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    variant={inside ? "ghost" : "outline"}
                    disabled={inside || busy !== null}
                    onClick={() => void add(collection)}
                  >
                    {busy === collection.id ? <Loader2 className="animate-spin" /> : inside ? <Check /> : <Plus />}
                    {inside ? t("added") : t("add")}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-col gap-1 border-t pt-3">
          <label htmlFor="collection-title" className="text-xs font-medium">
            {t("newTitle")}
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="collection-title"
              className="min-w-40 flex-1"
              value={title}
              maxLength={120}
              placeholder={t("newTitlePlaceholder")}
              onChange={(event) => setTitle(event.target.value)}
            />
            <Button type="button" disabled={!title.trim() || busy !== null} onClick={() => void create()}>
              {busy === "new" ? <Loader2 className="animate-spin" /> : <Plus />}
              {t("create")}
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

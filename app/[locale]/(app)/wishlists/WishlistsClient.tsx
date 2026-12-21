"use client";

import { useState } from "react";
import { Link } from "@/i18n/navigation.ts";
import { useTranslations } from "next-intl";
import { DateTime } from "luxon";
import { toast } from "sonner";
import { Heart, Loader2, Lock, Plus, Globe, Link as LinkIcon, Pencil, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { SUBSCRIPTION_PLANS } from "@/lib/constants/subscription-plans.ts";
import { canCreateWishlist, isWishlistReadOnly } from "@/lib/wishlists/limits.ts";
import { invalidateMyWishlists } from "@/lib/wishlists/my-wishlists-client.ts";
import { cn } from "@/lib/utils.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog.tsx";
import type { Wishlist, WishlistVisibility } from "@/lib/types/Wishlist.ts";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import { markdownToText } from "@/lib/rich-text/markdown";

type WishlistsClientProps = {
  initialWishlists: Wishlist[];
  apiBasePath: string;
  /**
   * Le propriétaire a la gestion avancée de collection — pour un groupe de jeu,
   * si l'un de ses membres l'a. Reflet d'une règle appliquée au serveur, dans
   * `createWishlist` : la masquer ici ne protégerait rien.
   */
  advanced: boolean;
};

/**
 * Le palier mis en avant : le moins cher qui ouvre la gestion avancée. Lu dans
 * la table plutôt qu'écrit dans la traduction, pour qu'un renommage suive.
 */
const UNLOCKING_PLAN_LABEL = SUBSCRIPTION_PLANS.expert.label;

const VISIBILITY_ICONS: Record<WishlistVisibility, React.ReactNode> = {
  private: <Lock className="size-3.5" />,
  unlisted: <LinkIcon className="size-3.5" />,
  public: <Globe className="size-3.5" />,
};

function WishlistFormFields({
  name,
  setName,
  description,
  setDescription,
  visibility,
  setVisibility,
  t,
}: {
  name: string;
  setName: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  visibility: WishlistVisibility;
  setVisibility: (v: WishlistVisibility) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <div className="space-y-4 pt-2">
      <div className="space-y-1">
        <Label htmlFor="wishlist-name">{t("form.name")}</Label>
        <Input id="wishlist-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="wishlist-description">{t("form.description")}</Label>
        <RichTextEditor
          id="wishlist-description"
          variant="compact"
          value={description}
          onChange={setDescription}
          maxLength={2000}
          rows={3}
        />
      </div>
      <div className="space-y-1">
        <Label>{t("form.visibility")}</Label>
        <Select value={visibility} onValueChange={(v) => setVisibility(v as WishlistVisibility)}>
          <SelectTrigger aria-label={t("form.visibility")} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="private">{t("visibility.private")}</SelectItem>
            <SelectItem value="unlisted">{t("visibility.unlisted")}</SelectItem>
            <SelectItem value="public">{t("visibility.public")}</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{t(`visibility.${visibility}Hint`)}</p>
      </div>
    </div>
  );
}

export default function WishlistsClient({
  initialWishlists,
  apiBasePath,
  advanced,
}: WishlistsClientProps) {
  const t = useTranslations("Wishlists");
  const [wishlists, setWishlists] = useState(initialWishlists);

  // Recalculé à chaque rendu, et non reçu tout fait : supprimer une liste doit
  // rendre le bouton de création, sans aller redemander au serveur.
  const canCreate = canCreateWishlist({ existing: wishlists.length, advanced });

  const [settingDefault, setSettingDefault] = useState<string | null>(null);

  /**
   * Désigne une liste comme liste par défaut.
   *
   * L'état local suit la réponse plutôt que de l'anticiper : marquer la nouvelle
   * avant confirmation laisserait, en cas d'échec, deux listes affichées par
   * défaut alors que la base n'en connaît qu'une.
   */
  async function handleSetDefault(wishlistId: string) {
    setSettingDefault(wishlistId);
    try {
      const res = await fetch(`/api/wishlists/${wishlistId}/default`, { method: "PUT" });
      if (!res.ok) {
        toast.error(t("errors.setDefault"));
        return;
      }

      setWishlists((current) =>
        current.map((wishlist) => ({ ...wishlist, isDefault: wishlist.id === wishlistId }))
      );
      // Le raccourci d'ajout rapide vise la liste par défaut : son cache doit
      // apprendre le changement, sinon il continue de viser l'ancienne.
      invalidateMyWishlists();
      toast.success(t("card.defaultSet"));
    } catch (error) {
      console.error("Failed to set the default wishlist:", error);
      toast.error(t("errors.setDefault"));
    } finally {
      setSettingDefault(null);
    }
  }

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [createVisibility, setCreateVisibility] = useState<WishlistVisibility>("private");
  const [creating, setCreating] = useState(false);

  const [editing, setEditing] = useState<Wishlist | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editVisibility, setEditVisibility] = useState<WishlistVisibility>("private");
  const [saving, setSaving] = useState(false);

  async function handleCreate() {
    if (!createName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch(apiBasePath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: createName.trim(),
          description: createDescription.trim() || undefined,
          visibility: createVisibility,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || t("errors.create"));
        return;
      }
      const wishlist: Wishlist = await res.json();
      setWishlists((prev) => [wishlist, ...prev]);
      setCreateOpen(false);
      setCreateName("");
      setCreateDescription("");
      setCreateVisibility("private");
    } finally {
      setCreating(false);
    }
  }

  function openEdit(wishlist: Wishlist) {
    setEditing(wishlist);
    setEditName(wishlist.name);
    setEditDescription(wishlist.description ?? "");
    setEditVisibility(wishlist.visibility);
  }

  async function handleSaveEdit() {
    if (!editing) return;
    setSaving(true);
    try {
      const res = await fetch(`${apiBasePath}/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim() || undefined,
          visibility: editVisibility,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || t("errors.update"));
        return;
      }
      const updated: Wishlist = await res.json();
      setWishlists((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
      setEditing(null);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(wishlistId: string) {
    const res = await fetch(`${apiBasePath}/${wishlistId}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("errors.delete"));
      return;
    }
    setWishlists((prev) => prev.filter((w) => w.id !== wishlistId));
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
            <Heart className="size-7 text-primary" />
            {t("title")}
          </h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>

        {/* Le bouton verrouillé plutôt que le bouton absent : la fonctionnalité
            se montre, éteinte, et dit où la débloquer. Il reste cliquable — un
            bouton inerte serait un cul-de-sac. La même règle est appliquée au
            serveur, dans `createWishlist` : ceci n'en est que le reflet. */}
        {!canCreate ? (
          <div className="flex flex-col items-end gap-1">
            <Button asChild variant="outline" className="gap-2 text-muted-foreground">
              <Link href="/pricing">
                <Lock className="size-4" />
                {t("create.locked", { plan: UNLOCKING_PLAN_LABEL })}
              </Link>
            </Button>
            <p className="max-w-xs text-right text-xs text-muted-foreground">
              {t("create.lockedHint")}
            </p>
          </div>
        ) : (
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button className="gap-2">
              <Plus className="size-4" />
              {t("create.trigger")}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("create.title")}</DialogTitle>
            </DialogHeader>
            <WishlistFormFields
              name={createName}
              setName={setCreateName}
              description={createDescription}
              setDescription={setCreateDescription}
              visibility={createVisibility}
              setVisibility={setCreateVisibility}
              t={t}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={creating}>
                {t("form.cancel")}
              </Button>
              <Button onClick={handleCreate} disabled={creating || !createName.trim()}>
                {creating && <Loader2 className="mr-2 size-4 animate-spin" />}
                {t("create.submit")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      </div>

      {wishlists.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <Heart className="size-10 text-muted-foreground" />
          <p className="font-semibold">{t("empty.title")}</p>
          <p className="text-sm text-muted-foreground">{t("empty.description")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {wishlists.map((wishlist) => {
            const readOnly = isWishlistReadOnly({ isDefault: wishlist.isDefault, advanced });

            return (
            <div
              key={wishlist.id}
              /* Grisée, pas cachée : la liste reste consultable, et son
                 propriétaire doit voir ce qu'il retrouvera en s'abonnant. */
              className={cn(
                "flex flex-col gap-3 rounded-xl border bg-card p-4",
                readOnly && "border-dashed bg-muted/30"
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link
                  href={`/wishlists/${wishlist.id}`}
                  className={cn(
                    "font-semibold leading-tight hover:text-primary",
                    readOnly && "text-muted-foreground"
                  )}
                >
                  {wishlist.name}
                </Link>
                <span className="flex flex-wrap items-center gap-1">
                  {wishlist.isDefault && (
                    <Badge variant="outline" className="shrink-0 gap-1">
                      <Star className="size-3.5" />
                      {t("card.default")}
                    </Badge>
                  )}
                  {readOnly && (
                    <Badge variant="outline" className="shrink-0 gap-1 text-muted-foreground">
                      <Lock className="size-3.5" />
                      {t("card.readOnly")}
                    </Badge>
                  )}
                  <Badge variant="outline" className="shrink-0 gap-1">
                    {VISIBILITY_ICONS[wishlist.visibility]}
                    {t(`visibility.${wishlist.visibility}`)}
                  </Badge>
                </span>
              </div>
              {wishlist.description && (
                <p className="line-clamp-2 text-sm text-muted-foreground">{markdownToText(wishlist.description)}</p>
              )}
              <p className="text-xs text-muted-foreground">
                {t("card.itemsCount", { count: wishlist.itemsCount })} ·{" "}
                {t("card.updatedAt", {
                  date: DateTime.fromJSDate(new Date(wishlist.updatedAt)).toRelative() ?? "",
                })}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                <Button asChild size="sm" variant={readOnly ? "outline" : "default"} className="flex-1">
                  <Link href={`/wishlists/${wishlist.id}`}>{t("card.open")}</Link>
                </Button>
                {/* Désigner sa liste par défaut reste permis même sur une liste
                    verrouillée : cela ne donne aucune capacité de plus, cela
                    déplace seulement celle dont on se sert. */}
                {!wishlist.isDefault && (
                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={() => void handleSetDefault(wishlist.id)}
                    disabled={settingDefault === wishlist.id}
                    aria-label={t("card.setDefault")}
                    title={t("card.setDefault")}
                  >
                    {settingDefault === wishlist.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Star className="size-3.5" />
                    )}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={() => openEdit(wishlist)}
                  disabled={readOnly}
                  aria-label={t("card.edit")}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="text-destructive hover:text-destructive"
                      aria-label={t("card.delete")}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("delete.title")}</AlertDialogTitle>
                      <AlertDialogDescription>{t("delete.description", { name: wishlist.name })}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("form.cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleDelete(wishlist.id)}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      >
                        {t("delete.confirm")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("edit.title")}</DialogTitle>
          </DialogHeader>
          <WishlistFormFields
            name={editName}
            setName={setEditName}
            description={editDescription}
            setDescription={setEditDescription}
            visibility={editVisibility}
            setVisibility={setEditVisibility}
            t={t}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditing(null)} disabled={saving}>
              {t("form.cancel")}
            </Button>
            <Button onClick={handleSaveEdit} disabled={saving || !editName.trim()}>
              {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
              {t("edit.submit")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

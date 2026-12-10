"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Tag } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";

const CURRENCIES = ["EUR", "USD", "GBP", "JPY", "CNY"] as const;

export type ForSale = { itemId: string; sellListId: string; price?: number; currency?: string; note?: string };

/**
 * Mettre en vente un exemplaire de produit, ou modifier son annonce. Le prix
 * est facultatif, comme pour une carte.
 */
export default function SellCopyDialog({
  open,
  onOpenChange,
  entryId,
  gameSlug,
  name,
  detail,
  acquisitionPrice,
  playGroupId,
  forSale,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entryId: string;
  gameSlug: string;
  name: string;
  detail?: string;
  /** Prix d'achat noté sur l'exemplaire, rappelé sous le prix. */
  acquisitionPrice?: { amount: number; currency?: string };
  playGroupId?: string;
  /** Annonce existante : on la modifie. */
  forSale?: ForSale;
  onSaved: (forSale: ForSale) => void;
}) {
  const t = useTranslations("Loans.sell");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<string>("EUR");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPrice(forSale?.price !== undefined ? String(forSale.price) : "");
    setCurrency(forSale?.currency ?? "EUR");
    setNote(forSale?.note ?? "");
  }, [open, forSale]);

  async function save() {
    const amount = price.trim() === "" ? undefined : Number(price.replace(",", "."));
    if (amount !== undefined && (!Number.isFinite(amount) || amount < 0)) {
      toast.error(t("invalidPrice"));
      return;
    }
    setSaving(true);
    try {
      const res = forSale
        ? await fetch(`/api/sell-lists/${forSale.sellListId}/items/${forSale.itemId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ price: amount ?? null, ...(amount !== undefined ? { currency } : {}), note: note.trim() }),
          })
        : await fetch(playGroupId ? `/api/play-groups/${playGroupId}/sell-list/items` : "/api/sell-lists/mine/items", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collectionEntryId: entryId,
              itemType: "product",
              gameSlug,
              ...(amount !== undefined ? { price: amount, currency } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
            }),
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? t("error"));
        return;
      }
      onSaved({ itemId: data.id, sellListId: data.sellListId, price: data.price, currency: data.currency, note: data.note });
      toast.success(forSale ? t("updated") : t("listed"));
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{forSale ? t("editTitle") : t("title")}</DialogTitle>
          <DialogDescription>
            {name}
            {detail ? ` · ${detail}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-[2fr_1fr] gap-3">
            <div className="space-y-2">
              <Label htmlFor="sell-price">{t("price")}</Label>
              <Input
                id="sell-price"
                inputMode="decimal"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sell-currency">{t("currency")}</Label>
              <select
                id="sell-currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
              >
                {CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {acquisitionPrice ? (
            <p className="text-xs text-muted-foreground">
              {t("acquisition", { price: `${acquisitionPrice.amount} ${acquisitionPrice.currency ?? ""}`.trim() })}
            </p>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="sell-note">{t("note")}</Label>
            <Input id="sell-note" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground">{t("hint")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Tag />}
              {forSale ? t("save") : t("submit")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { HandHelping, Loader2, Users } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Avatar } from "@/components/loans/LendDialog.tsx";
import type { SocialOwner } from "@/lib/types/Loan.ts";

type Target =
  | { itemType: "card"; cardId: string; gameSlug?: string }
  | { itemType: "product"; productId: string; gameSlug: string; anyLanguage?: boolean };

function query(target: Target): string {
  return target.itemType === "card"
    ? `itemType=card&cardId=${encodeURIComponent(target.cardId)}`
    : `itemType=product&game=${encodeURIComponent(target.gameSlug)}&productId=${encodeURIComponent(target.productId)}${
        target.anyLanguage ? "&anyLanguage=1" : ""
      }`;
}

function price(owner: SocialOwner, locale: string): string | null {
  if (owner.forSale?.price === undefined) return null;
  return new Intl.NumberFormat(locale, { style: "currency", currency: owner.forSale.currency ?? "EUR" }).format(
    owner.forSale.price
  );
}

/**
 * « Chez mes amis et mes groupes » : qui possède cette carte ou ce produit
 * dans mon cercle, et ce que je peux faire — demander à emprunter, voir une
 * annonce. Rien ne s'affiche quand personne n'en a.
 */
export default function SocialOwnershipPanel({ target, name }: { target: Target; name: string }) {
  const t = useTranslations("Loans");
  const locale = useLocale();
  const [owners, setOwners] = useState<SocialOwner[] | null>(null);
  const [asking, setAsking] = useState<SocialOwner | null>(null);
  const key = query(target);

  const load = useCallback(() => {
    fetch(`/api/social-ownership?${key}`)
      .then((res) => (res.ok ? res.json() : { owners: [] }))
      .then((data: { owners: SocialOwner[] }) => setOwners(data.owners))
      .catch(() => setOwners([]));
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  if (!owners || owners.length === 0) return null;
  const copies = owners.reduce((sum, owner) => sum + owner.copies, 0);
  const itemId = target.itemType === "card" ? target.cardId : target.productId;

  return (
    <section className="space-y-2">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <Users className="size-4" />
        {t("socialTitle")}
        <span className="font-normal text-muted-foreground">
          · {t("copies", { count: copies })}
          {target.itemType === "product" && target.anyLanguage ? ` · ${t("anyLanguage")}` : ""}
        </span>
      </h3>
      <div className="divide-y rounded-lg border">
        {owners.map((owner) => (
          <div key={`${owner.kind}-${owner.id}`} className="flex flex-wrap items-center gap-3 p-3">
            <Avatar name={owner.name} avatar={owner.avatar} size={32} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">
                {owner.kind === "playGroup" ? (
                  <Link href={`/play-groups/${owner.id}/collection`} className="text-primary hover:underline">
                    {owner.name}
                  </Link>
                ) : (
                  owner.name
                )}
                <span className="text-xs text-muted-foreground">
                  {" · "}
                  {owner.kind === "playGroup"
                    ? t("groupCollection")
                    : owner.relation === "friend"
                      ? t("friend")
                      : t("memberOf", { groups: (owner.groups ?? []).join(", ") })}
                </span>
              </div>
              <div className="text-xs text-muted-foreground">
                {[owner.languages?.join(" / "), t("copies", { count: owner.copies })].filter(Boolean).join(" · ")}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {owner.available > 0 ? (
                <Badge variant="outline" className="border-green-500/50 text-green-700 dark:text-green-300">
                  {t("available")}
                </Badge>
              ) : owner.lentTo ? (
                <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300">
                  {t("lentToShort", { name: owner.lentTo })}
                </Badge>
              ) : null}
              {owner.forSale ? (
                <Badge variant="outline" className="border-green-500/50 text-green-700 dark:text-green-300">
                  {price(owner, locale) ? t("forSalePrice", { price: price(owner, locale)! }) : t("forSale")}
                </Badge>
              ) : null}
              {owner.forSale ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/sell-lists/${owner.forSale.sellListId}`}>{t("seeListing")}</Link>
                </Button>
              ) : null}
              {owner.kind === "user" && owner.available > 0 ? (
                owner.requested ? (
                  <Badge variant="secondary">{t("requested")}</Badge>
                ) : (
                  <Button size="sm" onClick={() => setAsking(owner)}>
                    <HandHelping />
                    {t("askToBorrow")}
                  </Button>
                )
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <BorrowRequestDialog
        owner={asking}
        onClose={() => setAsking(null)}
        name={name}
        itemType={target.itemType}
        itemId={asking?.itemId ?? itemId}
        gameSlug={target.gameSlug}
        onSent={load}
      />
    </section>
  );
}

function BorrowRequestDialog({
  owner,
  onClose,
  name,
  itemType,
  itemId,
  gameSlug,
  onSent,
}: {
  owner: SocialOwner | null;
  onClose: () => void;
  name: string;
  itemType: "card" | "product";
  itemId: string;
  gameSlug?: string;
  onSent: () => void;
}) {
  const t = useTranslations("Loans");
  const [until, setUntil] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (owner) {
      setUntil(DateTime.now().plus({ days: 14 }).toISODate()!);
      setMessage("");
    }
  }, [owner]);

  async function send() {
    if (!owner) return;
    setSending(true);
    try {
      const res = await fetch("/api/loan-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerId: owner.id,
          itemType,
          itemId,
          ...(gameSlug ? { gameSlug } : {}),
          ...(until ? { wantedUntil: until } : {}),
          ...(message.trim() ? { message: message.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? t("errors.request"));
        return;
      }
      toast.success(t("requestSent", { name: owner.name }));
      onSent();
      onClose();
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={owner !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("askTitle", { name: owner?.name ?? "" })}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="borrow-until">{t("wantedUntil")}</Label>
            <Input
              id="borrow-until"
              type="date"
              value={until}
              min={DateTime.now().toISODate()!}
              onChange={(event) => setUntil(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="borrow-message">{t("message")}</Label>
            <Input
              id="borrow-message"
              value={message}
              maxLength={300}
              placeholder={t("messagePlaceholder")}
              onChange={(event) => setMessage(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button onClick={send} disabled={sending}>
              {sending ? <Loader2 className="animate-spin" /> : <HandHelping />}
              {t("sendRequest")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

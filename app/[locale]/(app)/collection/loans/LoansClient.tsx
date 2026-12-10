"use client";

import { useState } from "react";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeft, BellRing, Check, HandHelping, Loader2, Undo2, X } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";
import type { Loan, LoanRequest, LoansOverview } from "@/lib/types/Loan.ts";

type Tab = "incoming" | "lent" | "borrowed" | "history";

/** Fiche de la carte ou du produit prêté. */
/** Le lien de l'objet, ou rien quand son jeu est inconnu (vieux prêt d'une carte hors catalogue). */
function itemHref(item: { itemType: "card" | "product"; itemId: string; gameSlug?: string; gameId: string }): string | null {
  const game = item.gameSlug || item.gameId;
  if (!game) return null;
  return item.itemType === "card"
    ? `/games/${game}/cards/${encodeURIComponent(item.itemId)}`
    : `/games/${game}/products?product=${encodeURIComponent(item.itemId)}`;
}

function daysLate(dueAt: string | undefined): number {
  if (!dueAt) return 0;
  const today = DateTime.now().setZone("Europe/Paris").startOf("day");
  return Math.max(0, Math.floor(today.diff(DateTime.fromISO(dueAt, { zone: "Europe/Paris" }), "days").days));
}

export default function LoansClient({ initialOverview }: { initialOverview: LoansOverview }) {
  const t = useTranslations("Loans");
  const locale = useLocale();
  const [overview, setOverview] = useState(initialOverview);
  const [tab, setTab] = useState<Tab>(initialOverview.incoming.length > 0 ? "incoming" : "lent");
  const [busy, setBusy] = useState<string | null>(null);

  const date = (iso: string) => DateTime.fromISO(iso).setLocale(locale).toLocaleString(DateTime.DATE_MED);

  async function refresh() {
    const res = await fetch("/api/loans");
    if (res.ok) setOverview(await res.json());
  }

  async function act(key: string, url: string, body?: Record<string, unknown>, success?: string) {
    setBusy(key);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? t("errors.generic"));
        return;
      }
      if (success) toast.success(success);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  const overdue = overview.lent.filter((loan) => daysLate(loan.dueAt) > 0).length;
  const tabs: { key: Tab; label: string; count?: number; alert?: boolean }[] = [
    { key: "incoming", label: t("page.tabs.incoming"), count: overview.incoming.length, alert: overview.incoming.length > 0 },
    { key: "lent", label: t("page.tabs.lent"), count: overview.lent.length, alert: overdue > 0 },
    { key: "borrowed", label: t("page.tabs.borrowed"), count: overview.borrowed.length + overview.outgoing.length },
    { key: "history", label: t("page.tabs.history") },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/collection" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
          <ArrowLeft className="size-4" aria-hidden />
          {t("page.back")}
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <HandHelping className="size-6" aria-hidden />
          {t("page.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("page.subtitle")}</p>
      </div>

      <div role="tablist" className="flex flex-wrap gap-2 border-b pb-2">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors",
              tab === item.key ? "bg-primary text-primary-foreground" : "hover:bg-muted"
            )}
          >
            {item.label}
            {item.count !== undefined && item.count > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs",
                  item.alert ? "bg-destructive text-white" : tab === item.key ? "bg-primary-foreground/20" : "bg-muted"
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === "incoming" && (
        <Section empty={overview.incoming.length === 0 ? t("page.empty.incoming") : null}>
          {overview.incoming.map((request) => (
            <RequestRow key={request.id} request={request}>
              <p className="text-sm">
                {t("page.requestFrom", { name: request.requesterName ?? "?" })}
                {request.wantedUntil && <> · {t("page.until", { date: date(request.wantedUntil) })}</>}
              </p>
              {request.message && <p className="text-sm italic text-muted-foreground">« {request.message} »</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={() =>
                    void act(
                      `accept:${request.id}`,
                      `/api/loan-requests/${request.id}`,
                      // Le serveur reprend la date demandée, sauf si elle est déjà passée.
                      { action: "accept" },
                      t("page.accepted", { name: request.requesterName ?? "?" })
                    )
                  }
                >
                  {busy === `accept:${request.id}` ? <Loader2 className="mr-1 size-4 animate-spin" /> : <Check className="mr-1 size-4" />}
                  {t("page.accept")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void act(`decline:${request.id}`, `/api/loan-requests/${request.id}`, { action: "decline" })}
                >
                  <X className="mr-1 size-4" />
                  {t("page.decline")}
                </Button>
              </div>
            </RequestRow>
          ))}
        </Section>
      )}

      {tab === "lent" && (
        <Section empty={overview.lent.length === 0 ? t("page.empty.lent") : null}>
          {overview.lent.map((loan) => {
            const late = daysLate(loan.dueAt);
            return (
              <LoanRow key={loan.id} loan={loan}>
                <p className="text-sm">
                  {t("lentToShort", { name: loan.borrowerName })}
                  {loan.ownerType === "playGroup" && loan.ownerName && (
                    <span className="text-muted-foreground"> · {loan.ownerName}</span>
                  )}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {loan.legacy ? (
                    <Badge variant="outline">{t("page.noDates")}</Badge>
                  ) : (
                    <Badge variant="outline">{t("page.since", { date: date(loan.lentAt) })}</Badge>
                  )}
                  {loan.dueAt &&
                    (late > 0 ? (
                      <Badge variant="destructive">{t("page.late", { count: late })}</Badge>
                    ) : (
                      <Badge variant="outline">{t("dueOn", { date: date(loan.dueAt) })}</Badge>
                    ))}
                  {!loan.borrowerUserId && !loan.legacy && <Badge variant="secondary">{t("page.offJoutes")}</Badge>}
                </div>
                {loan.note && <p className="text-sm italic text-muted-foreground">{loan.note}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {loan.borrowerUserId && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void act(`remind:${loan.id}`, `/api/loans/${loan.id}/remind`, undefined, t("reminded"))}
                    >
                      <BellRing className="mr-1 size-4" />
                      {t("remind")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void act(`return:${loan.id}`, `/api/loans/${encodeURIComponent(loan.id)}/return`)}
                  >
                    {busy === `return:${loan.id}` ? <Loader2 className="mr-1 size-4 animate-spin" /> : <Undo2 className="mr-1 size-4" />}
                    {t("returned")}
                  </Button>
                </div>
              </LoanRow>
            );
          })}
        </Section>
      )}

      {tab === "borrowed" && (
        <div className="space-y-6">
          <Section empty={overview.borrowed.length === 0 ? t("page.empty.borrowed") : null}>
            {overview.borrowed.map((loan) => {
              const late = daysLate(loan.dueAt);
              return (
                <LoanRow key={loan.id} loan={loan}>
                  <p className="text-sm">{t("page.lentBy", { name: loan.ownerName ?? "?" })}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="outline">{t("page.since", { date: date(loan.lentAt) })}</Badge>
                    {loan.dueAt &&
                      (late > 0 ? (
                        <Badge variant="destructive">{t("page.late", { count: late })}</Badge>
                      ) : (
                        <Badge variant="outline">{t("dueOn", { date: date(loan.dueAt) })}</Badge>
                      ))}
                  </div>
                  {loan.note && <p className="text-sm italic text-muted-foreground">{loan.note}</p>}
                </LoanRow>
              );
            })}
          </Section>
          {overview.outgoing.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg font-semibold">{t("page.myRequests")}</h2>
              <Section empty={null}>
                {overview.outgoing.map((request) => (
                  <RequestRow key={request.id} request={request}>
                    <p className="text-sm">
                      {t("page.askedTo", { name: request.ownerName ?? "?" })}
                      {request.wantedUntil && <> · {t("page.until", { date: date(request.wantedUntil) })}</>}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== null}
                        onClick={() => void act(`cancel:${request.id}`, `/api/loan-requests/${request.id}`, { action: "cancel" })}
                      >
                        <X className="mr-1 size-4" />
                        {t("page.cancelRequest")}
                      </Button>
                    </div>
                  </RequestRow>
                ))}
              </Section>
            </div>
          )}
        </div>
      )}

      {tab === "history" && (
        <Section empty={overview.history.length === 0 ? t("page.empty.history") : null}>
          {overview.history.map((loan) => (
            <LoanRow key={loan.id} loan={loan}>
              <p className="text-sm">
                {loan.borrowerName}
                {loan.ownerName && <span className="text-muted-foreground"> · {t("page.lentBy", { name: loan.ownerName })}</span>}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("page.period", { from: date(loan.lentAt), to: loan.returnedAt ? date(loan.returnedAt) : "?" })}
              </p>
            </LoanRow>
          ))}
        </Section>
      )}
    </div>
  );
}

function Section({ empty, children }: { empty: string | null; children: React.ReactNode }) {
  if (empty) return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return <div className="divide-y rounded-lg border">{children}</div>;
}

function Thumb({ image, name }: { image?: string; name: string }) {
  return image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image} alt={name} className="h-20 w-14 shrink-0 rounded object-cover" />
  ) : (
    <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded bg-muted text-lg font-semibold">
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

function LoanRow({ loan, children }: { loan: Loan; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 p-3">
      <Thumb image={loan.image} name={loan.name} />
      <div className="min-w-0 flex-1 space-y-1">
        <ItemName href={itemHref(loan)} name={loan.name} />
        {loan.detail && <p className="text-xs text-muted-foreground">{loan.detail}</p>}
        {children}
      </div>
    </div>
  );
}

function ItemName({ href, name }: { href: string | null; name: string }) {
  return href ? (
    <Link href={href} className="font-medium hover:underline">
      {name}
    </Link>
  ) : (
    <p className="font-medium">{name}</p>
  );
}

function RequestRow({ request, children }: { request: LoanRequest; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 p-3">
      <Thumb image={request.image} name={request.name} />
      <div className="min-w-0 flex-1 space-y-1">
        <ItemName href={itemHref(request)} name={request.name} />
        {children}
      </div>
    </div>
  );
}

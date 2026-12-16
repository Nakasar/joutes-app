"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BellPlus, BellRing, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Link } from "@/i18n/navigation";

/**
 * L'abonnement au quiz du jour d'un jeu : s'abonner d'un clic (notification de
 * l'application, 9 h), puis choisir ses canaux et son heure.
 */

export type SubscriptionValue = { channels: { push: boolean; discord: boolean }; hour: number } | null;

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

export default function SubscribeControl({
  gameId,
  initial,
  signedIn,
  compact = false,
  onChange,
}: {
  gameId: string;
  initial: SubscriptionValue;
  signedIn: boolean;
  compact?: boolean;
  onChange?: (value: SubscriptionValue) => void;
}) {
  const t = useTranslations("DailyQuiz.subscription");
  const locale = useLocale();
  const [value, setValue] = useState<SubscriptionValue>(initial);
  const [busy, setBusy] = useState(false);

  const save = async (next: SubscriptionValue) => {
    setBusy(true);
    try {
      const response = next
        ? await fetch("/api/daily-quiz/subscriptions", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "daily-rules-quiz", gameId, ...next, lang: locale }),
          })
        : await fetch(`/api/daily-quiz/subscriptions?kind=daily-rules-quiz&gameId=${gameId}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      setValue(next);
      onChange?.(next);
    } catch {
      toast.error(t("error"));
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn) {
    return (
      <Button asChild variant="outline" size="sm">
        <Link href="/login">
          <BellPlus />
          {t("subscribe")}
        </Link>
      </Button>
    );
  }

  if (!value) {
    return (
      <Button size="sm" disabled={busy} onClick={() => save({ channels: { push: true, discord: false }, hour: 9 })}>
        {busy ? <Loader2 className="animate-spin" /> : <BellPlus />}
        {t("subscribe")}
      </Button>
    );
  }

  return (
    <div className={"flex flex-wrap items-center gap-x-4 gap-y-2 text-sm " + (compact ? "" : "rounded-xl border bg-card px-3 py-2")}>
      <span className="inline-flex items-center gap-1.5 font-medium">
        <BellRing className="size-4 text-primary" />
        {t("subscribed")}
      </span>
      <label className="inline-flex items-center gap-2">
        <Switch checked={value.channels.push} disabled={busy} onCheckedChange={(push) => save({ ...value, channels: { ...value.channels, push } })} />
        {t("push")}
      </label>
      <label className="inline-flex items-center gap-2">
        <Switch checked={value.channels.discord} disabled={busy} onCheckedChange={(discord) => save({ ...value, channels: { ...value.channels, discord } })} />
        {t("discord")}
      </label>
      <label className="inline-flex items-center gap-2">
        {t("hour")}
        <select
          className="h-8 rounded-md border bg-background px-2"
          value={value.hour}
          disabled={busy}
          onChange={(event) => save({ ...value, hour: Number(event.target.value) })}
        >
          {HOURS.map((hour) => (
            <option key={hour} value={hour}>
              {t("hourValue", { hour })}
            </option>
          ))}
        </select>
      </label>
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => save(null)}>
        {t("unsubscribe")}
      </Button>
    </div>
  );
}

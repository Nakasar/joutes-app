"use client";

import { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { Crown, Loader2, Lock, Pencil, Plus, Trash2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  TRACKING_STATUSES,
  type CommunityStats,
  type Play,
  type Tracking,
  type TrackingStatus,
} from "@/lib/products/tracking";
import { formatPlayDuration } from "@/lib/products/play-format";
import PlayDialog from "./PlayDialog";
import { Stars } from "./ProductAbout";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import RichText from "@/components/rich-text/RichText";

type TrackingResponse = { tracking: Tracking | null; community: CommunityStats | null };

/**
 * « Mon suivi » d'un titre (issue #460) : statut, scénarios cochés d'un
 * recueil, parties jouées ou menées, notes. Tout est privé, sauf l'avis
 * rapide et la durée des parties, qui nourrissent la ligne « Sur Joutes »
 * sans nom ni groupe.
 */
export default function ProductTracking({
  baseUrl,
  productName,
  adventure,
  scenarios,
  tracking: initial,
  onCommunity,
  query = "",
}: {
  /** `/api/collection/games/<jeu>/products/<id>/tracking` */
  baseUrl: string;
  /** Ajouté à chaque adresse (`?k=…` : la clé du lien de partage d'une ressource de la librairie). */
  query?: string;
  productName: string;
  adventure: boolean;
  scenarios: string[];
  tracking: Tracking | null;
  onCommunity: (community: CommunityStats | null) => void;
}) {
  const t = useTranslations("Collection.products");
  const locale = useLocale();

  const [tracking, setTracking] = useState<Tracking | null>(initial);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; play?: Play }>({ open: false });

  // Les notes tapées et pas encore enregistrées : une fiche rechargée (un
  // exemplaire ajouté) ne doit pas les écraser, ni une fiche fermée les perdre.
  const pendingNotes = useRef<string | null>(null);

  useEffect(() => {
    setTracking(initial);
    if (pendingNotes.current === null) setNotes(initial?.notes ?? "");
  }, [initial]);

  // Enregistre les notes une seconde après la dernière frappe…
  useEffect(() => {
    if (pendingNotes.current === null) return;
    const timer = setTimeout(() => saveNotes(), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);

  // … et au plus tard quand la fiche se ferme (Échap ne déclenche pas de blur).
  useEffect(
    () => () => {
      const value = pendingNotes.current;
      if (value === null) return;
      void fetch(`${baseUrl}${query}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: value.trim().length > 0 ? value.trim() : null }),
        keepalive: true,
      });
    },
    [baseUrl, query]
  );

  const apply = (data: TrackingResponse) => {
    setTracking(data.tracking);
    onCommunity(data.community);
  };

  /** Envoie une requête ; rend le message d'erreur, ou `null` si tout va bien. */
  const send = async (url: string, method: string, body?: unknown): Promise<string | null> => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const message = typeof data?.error === "string" ? data.error : t("tracking.error");
        setError(message);
        return message;
      }
      apply(data as TrackingResponse);
      return null;
    } catch {
      setError(t("tracking.error"));
      return t("tracking.error");
    } finally {
      setBusy(false);
    }
  };

  const status = tracking?.status;
  const parts = tracking?.parts ?? [];
  const plays = [...(tracking?.plays ?? [])].reverse();

  const setStatus = (next: TrackingStatus) => void send(`${baseUrl}${query}`, "PATCH", { status: status === next ? null : next });

  const togglePart = (scenario: string, checked: boolean) => {
    const next = checked ? [...parts, scenario] : parts.filter((part) => part !== scenario);
    void send(`${baseUrl}${query}`, "PATCH", { parts: next });
  };

  const saveNotes = () => {
    const pending = pendingNotes.current;
    if (pending === null) return;
    pendingNotes.current = null;
    const value = pending.trim();
    if (value === (tracking?.notes ?? "")) return;
    void send(`${baseUrl}${query}`, "PATCH", { notes: value.length > 0 ? value : null });
  };

  const removePlay = (play: Play) => {
    if (!confirm(t("tracking.deletePlayConfirm"))) return;
    void send(`${baseUrl}/plays/${encodeURIComponent(play.id)}${query}`, "DELETE");
  };

  const statusLabel = (value: TrackingStatus) =>
    value === "done" && !adventure ? t("tracking.statuses.read") : t(`tracking.statuses.${value}`);

  return (
    <section className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("tracking.title")}</h3>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          {busy ? <Loader2 className="size-3 animate-spin" /> : <Lock className="size-3" />}
          {t("tracking.private")}
        </span>
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label={t("tracking.status")}>
        {TRACKING_STATUSES.map((value) => (
          <button
            key={value}
            type="button"
            disabled={busy}
            aria-pressed={status === value}
            onClick={() => setStatus(value)}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
              status === value ? statusClass(value) : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {statusLabel(value)}
          </button>
        ))}
      </div>

      {scenarios.length > 0 ? (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {t("tracking.parts", { done: parts.length, total: scenarios.length })}
          </p>
          <ul className="grid gap-1 sm:grid-cols-2">
            {scenarios.map((scenario) => (
              <li key={scenario}>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={parts.includes(scenario)}
                    disabled={busy}
                    onCheckedChange={(checked) => togglePart(scenario, checked === true)}
                  />
                  <span className="min-w-0 truncate">{scenario}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {adventure ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium">{t("tracking.plays", { count: plays.length })}</span>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setDialog({ open: true })}>
              <Plus className="size-4" />
              {t("tracking.addPlay")}
            </Button>
          </div>
          {plays.length > 0 ? (
            <ul className="space-y-1.5">
              {plays.map((play) => (
                <PlayRow
                  key={play.id}
                  play={play}
                  locale={locale}
                  disabled={busy}
                  onEdit={() => setDialog({ open: true, play })}
                  onDelete={() => removePlay(play)}
                />
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">{t("tracking.noPlays")}</p>
          )}
        </div>
      ) : null}

      <div>
        <label htmlFor="tracking-notes" className="mb-1 block text-xs font-medium">
          {t("tracking.notes")}
        </label>
        <RichTextEditor
          id="tracking-notes"
          variant="compact"
          value={notes}
          maxLength={5000}
          rows={3}
          placeholder={t("tracking.notesPlaceholder")}
          onChange={(text) => {
            pendingNotes.current = text;
            setNotes(text);
          }}
          onBlur={saveNotes}
        />
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      <PlayDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        productName={productName}
        scenarios={scenarios}
        play={dialog.play}
        onSubmit={(body) =>
          dialog.play
            ? send(`${baseUrl}/plays/${encodeURIComponent(dialog.play.id)}${query}`, "PUT", body)
            : send(`${baseUrl}/plays${query}`, "POST", body)
        }
      />
    </section>
  );
}

function statusClass(status: TrackingStatus): string {
  switch (status) {
    case "done":
      return "border-emerald-500/50 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200";
    case "inProgress":
      return "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200";
    case "abandoned":
      return "border-muted-foreground/40 bg-muted text-foreground";
    default:
      return "border-primary bg-primary/10 text-primary";
  }
}

function PlayRow({
  play,
  locale,
  disabled,
  onEdit,
  onDelete,
}: {
  play: Play;
  locale: string;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("Collection.products");
  const date = (iso?: string) => (iso ? DateTime.fromISO(iso).setLocale(locale).toLocaleString(DateTime.DATE_MED) : null);
  const when = [date(play.startedAt), date(play.endedAt)].filter(Boolean);
  const facts = [
    play.with ?? null,
    when.length === 2 && when[0] !== when[1] ? `${when[0]} → ${when[1]}` : (when[0] ?? null),
    play.sessions ? t("tracking.sessions", { count: play.sessions }) : null,
    play.minutes ? formatPlayDuration(play.minutes, locale) : null,
    play.players ? t("tracking.players", { count: play.players }) : null,
  ].filter(Boolean);

  return (
    <li className="flex items-start gap-2 rounded-lg border p-2 text-sm">
      <span className="mt-0.5 text-muted-foreground" title={t(`play.roles.${play.role}`)}>
        {play.role === "gm" ? <Crown className="size-4" /> : <User className="size-4" />}
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-medium">{t(`play.roles.${play.role}`)}</span>
          {play.scenario ? <span className="text-muted-foreground">· {play.scenario}</span> : null}
          <span className="rounded-full border px-1.5 text-[10px] leading-4 text-muted-foreground">
            {t(`play.outcomes.${play.outcome}`)}
          </span>
          {play.rating ? <Stars value={play.rating} className="size-3" /> : null}
        </div>
        {facts.length > 0 ? <p className="text-xs text-muted-foreground">{facts.join(" · ")}</p> : null}
        {play.tags?.length ? (
          <div className="flex flex-wrap gap-1">
            {play.tags.map((tag) => (
              <span key={tag} className="rounded-full border px-1.5 text-[10px] leading-4">
                {t(`review.tags.${tag}`)}
              </span>
            ))}
          </div>
        ) : null}
        {play.note ? <RichText markdown={play.note} inheritColor className="text-xs prose-p:my-0.5" /> : null}
      </div>
      <div className="flex shrink-0 flex-wrap gap-0.5">
        <Button variant="ghost" size="icon" className="size-7" disabled={disabled} onClick={onEdit} aria-label={t("tracking.editPlay")}>
          <Pencil className="size-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="size-7" disabled={disabled} onClick={onDelete} aria-label={t("tracking.deletePlay")}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </li>
  );
}

"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { DateTime } from "luxon";
import { CalendarDays, CalendarPlus, Flag, Loader2, MapPin, Pencil } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { sheetFetch } from "@/components/characters/api";
import { buildEventIcs } from "@/lib/events/ics";
import type { Campaign } from "@/lib/types/Character";

/**
 * Les heures d'une séance se saisissent et se lisent à l'heure de Paris, comme
 * celles des événements du site : le serveur et le navigateur montrent ainsi
 * la même heure, et l'agenda du joueur (.ics) la ramène à son fuseau.
 */
const ZONE = "Europe/Paris";
const DURATIONS = [3, 4, 5] as const;
const DEFAULT_HOURS = 4;

type Form = { date: string; start: string; end: string; place: string; notify: boolean };

function formFor(campaign: Campaign): Form {
  const next = campaign.nextSession;
  if (next) {
    const start = DateTime.fromISO(next.startsAt).setZone(ZONE);
    const end = DateTime.fromISO(next.endsAt).setZone(ZONE);
    return { date: start.toISODate() ?? "", start: start.toFormat("HH:mm"), end: end.toFormat("HH:mm"), place: next.place ?? "", notify: true };
  }
  const start = DateTime.now().setZone(ZONE).plus({ days: 1 }).set({ hour: 20, minute: 0, second: 0, millisecond: 0 });
  return { date: start.toISODate() ?? "", start: "20:00", end: start.plus({ hours: DEFAULT_HOURS }).toFormat("HH:mm"), place: "", notify: true };
}

/** Début et fin de la saisie ; une fin plus tôt que le début tombe le lendemain. */
function instants(form: Form): { start: DateTime; end: DateTime } | null {
  const start = DateTime.fromISO(`${form.date}T${form.start}`, { zone: ZONE });
  let end = DateTime.fromISO(`${form.date}T${form.end}`, { zone: ZONE });
  if (!start.isValid || !end.isValid) return null;
  if (end <= start) end = end.plus({ days: 1 });
  return { start, end };
}

/**
 * La prochaine séance d'une campagne, entre amis ou de groupe : sa date, de
 * quoi l'ajouter à son agenda, et pour qui la gère, de quoi la fixer, la
 * déplacer ou l'effacer. Passée la fin, le MJ se voit proposer de clore la
 * séance (ce qui efface la date) et les joueurs ne la voient plus.
 */
export function NextSessionCard({
  campaign,
  canManage,
  isGm,
  onCloseSession,
}: {
  campaign: Campaign;
  canManage: boolean;
  isGm: boolean;
  /** Ouvre la fenêtre « Clore la séance » de la page. */
  onCloseSession?: () => void;
}) {
  const t = useTranslations("Campaigns.nextSession");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form>(() => formFor(campaign));
  const next = campaign.nextSession;
  if (campaign.status !== "active") return null;

  const now = DateTime.now();
  const start = next ? DateTime.fromISO(next.startsAt).setZone(ZONE).setLocale(locale) : null;
  const end = next ? DateTime.fromISO(next.endsAt).setZone(ZONE).setLocale(locale) : null;
  const over = Boolean(end && end <= now);
  const span = instants(form);
  const hours = span ? span.end.diff(span.start, "hours").hours : 0;

  function plan() {
    setForm(formFor(campaign));
    setOpen(true);
  }

  async function save() {
    if (!span) return;
    setBusy(true);
    try {
      await sheetFetch(`/api/campaigns/${campaign.id}/next-session`, {
        method: "PUT",
        json: { startsAt: span.start.toUTC().toISO(), endsAt: span.end.toUTC().toISO(), ...(form.place.trim() ? { place: form.place.trim() } : {}), notify: form.notify },
      });
      toast.success(t("saved"));
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    try {
      await sheetFetch(`/api/campaigns/${campaign.id}/next-session`, { method: "DELETE" });
      toast.success(t("cleared"));
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Le fichier s'écrit sur place, comme celui d'un événement.
  function downloadIcs() {
    if (!next) return;
    const url = `${window.location.origin}${campaign.playGroupId ? `/play-groups/${campaign.playGroupId}?view=characters&campaign=${campaign.id}` : `/campaigns/${campaign.id}`}`;
    const ics = buildEventIcs({
      id: `campaign-${campaign.id}-${campaign.sessionCount + 1}`,
      name: `${campaign.name} · ${t("sessionNumber", { session: campaign.sessionCount + 1 })}`,
      startDateTime: next.startsAt,
      endDateTime: next.endsAt,
      ...(next.place ? { location: next.place } : {}),
      url,
    });
    const href = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = href;
    link.download = `${campaign.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "seance"}.ics`;
    link.click();
    URL.revokeObjectURL(href);
  }

  let body: ReactNode = null;
  if (next && start && end && !over) {
    const sameDay = start.hasSame(end, "day");
    const days = Math.round(start.startOf("day").diff(now.setZone(ZONE).startOf("day"), "days").days);
    body = (
      <section className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="size-4 text-primary" aria-hidden />
          <h2 className="flex-1 font-semibold">{t("title")}</h2>
          {canManage && (
            <Button size="sm" variant="outline" onClick={plan}>
              <Pencil /> {t("edit")}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={downloadIcs}>
            <CalendarPlus /> {t("addToCalendar")}
          </Button>
        </div>
        <div className="flex items-center gap-4">
          <span className="flex w-14 shrink-0 flex-col items-center leading-none">
            <span className="text-3xl font-bold tracking-tight">{start.toFormat("dd")}</span>
            <span className="mt-1 font-mono text-[11px] tracking-wider text-primary uppercase">{start.toFormat("LLL")}</span>
          </span>
          <span className="min-w-0 space-y-1">
            <span className="block font-semibold first-letter:uppercase">
              {sameDay
                ? t("range", { start: start.toFormat("cccc d LLLL, HH:mm"), end: end.toFormat("HH:mm") })
                : t("range", { start: start.toFormat("cccc d LLLL, HH:mm"), end: end.toFormat("cccc d LLLL, HH:mm") })}
            </span>
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground" suppressHydrationWarning>
              {next.place && (
                <>
                  <MapPin className="size-3.5" aria-hidden />
                  <span>{next.place}</span>
                  <span aria-hidden>·</span>
                </>
              )}
              <span>{t("sessionNumber", { session: campaign.sessionCount + 1 })}</span>
              <span aria-hidden>·</span>
              <span>{days <= 0 ? t("today") : t("inDays", { count: days })}</span>
            </span>
          </span>
        </div>
      </section>
    );
  } else if (next && over && canManage) {
    body = (
      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
        <Flag className="size-4 text-amber-500" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{t("overTitle")}</span> <span className="text-muted-foreground">{t("overHelp")}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {isGm && onCloseSession && (
            <Button size="sm" onClick={onCloseSession}>
              <Flag /> {t("closeSession")}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={plan}>
            {t("postpone")}
          </Button>
        </div>
      </section>
    );
  } else if (!next && canManage) {
    body = (
      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4">
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{t("emptyTitle")}</span> <span className="text-muted-foreground">{t("emptyHelp")}</span>
        </p>
        <Button size="sm" onClick={plan}>
          <CalendarPlus /> {t("plan")}
        </Button>
      </section>
    );
  }

  return (
    <>
      {body}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("dialogTitle")}</DialogTitle>
            <DialogDescription>{t("dialogHelp")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="next-session-date">{t("date")}</Label>
              <Input id="next-session-date" type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="next-session-start">{t("start")}</Label>
                <Input id="next-session-start" type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="next-session-end">{t("end")}</Label>
                <Input id="next-session-end" type="time" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} />
                {span && !span.start.hasSame(span.end, "day") && <p className="text-xs text-muted-foreground">{t("nextDay")}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("duration")}</span>
              {DURATIONS.map((duration) => (
                <button
                  key={duration}
                  type="button"
                  onClick={() => {
                    const begin = DateTime.fromISO(`${form.date}T${form.start}`, { zone: ZONE });
                    if (begin.isValid) setForm({ ...form, end: begin.plus({ hours: duration }).toFormat("HH:mm") });
                  }}
                  className={cn(
                    "h-8 rounded-full border px-3 text-sm",
                    Math.abs(hours - duration) < 0.01 ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  {t("hours", { count: duration })}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="next-session-place">{t("place")}</Label>
              <Input id="next-session-place" value={form.place} maxLength={120} placeholder={t("placeHint")} onChange={(event) => setForm({ ...form, place: event.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.notify} onCheckedChange={(value) => setForm({ ...form, notify: value === true })} />
              {t("notify")}
            </label>
          </div>
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            {next ? (
              <Button variant="ghost" className="text-destructive" disabled={busy} onClick={clear}>
                {t("clear")}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                {t("cancel")}
              </Button>
              <Button disabled={busy || !span} onClick={save}>
                {busy && <Loader2 className="animate-spin" />} {t("save")}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { Download, QrCode, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { ticketPath } from "@/lib/events/tickets.ts";
import type { MyTicket } from "@/lib/events/check-in-service.ts";

const EVENT_ZONE = "Europe/Paris";

/**
 * Le billet de la personne inscrite : un petit QR dans la carte
 * « Inscription », et le billet en grand dans une fenêtre, à montrer à
 * l'accueil. Le QR porte l'adresse `/b/<code>` ; le code se dicte si la
 * caméra ne lit pas. `?billet=1` dans l'adresse ouvre la fenêtre (lien
 * qu'ouvre le titulaire en scannant son propre QR).
 */
export default function EventTicket({ eventId }: { eventId: string }) {
  const t = useTranslations("EventDetail.ticket");
  const locale = useLocale();
  const [ticket, setTicket] = useState<MyTicket | null>(null);
  const [qr, setQr] = useState<string>("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);

  const load = useCallback(async (regenerate = false) => {
    const response = await fetch(`/api/events/${eventId}/ticket`, { method: regenerate ? "POST" : "GET" });
    if (!response.ok) return;
    const data = (await response.json()) as { ticket: MyTicket };
    setTicket(data.ticket);
  }, [eventId]);

  useEffect(() => {
    void load();
    if (new URLSearchParams(window.location.search).get("billet") === "1") setOpen(true);
  }, [load]);

  useEffect(() => {
    if (!ticket) return;
    QRCode.toDataURL(`${window.location.origin}${ticketPath(ticket.code)}`, {
      width: 560,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0a0f14", light: "#ffffff" },
    }).then(setQr).catch(() => setQr(""));
  }, [ticket]);

  if (!ticket) return null;

  // Les heures d'un événement se lisent à l'heure du lieu, comme sur la page.
  const start = DateTime.fromISO(ticket.event.startDateTime, { zone: EVENT_ZONE, locale });
  const end = DateTime.fromISO(ticket.event.endDateTime, { zone: EVENT_ZONE, locale });
  const when = `${start.toLocaleString(DateTime.DATE_HUGE)} · ${start.toFormat("HH:mm")} – ${end.toFormat("HH:mm")}`;
  const pending = ticket.validity === "pending";

  const regenerate = async () => {
    setBusy(true);
    try {
      await load(true);
      setConfirmRegenerate(false);
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    const png = await drawTicket({
      qr,
      code: ticket.display,
      title: ticket.event.name,
      when,
      place: ticket.event.place,
      holder: ticket.holder.name,
    });
    const link = document.createElement("a");
    link.href = png;
    link.download = `billet-${ticket.code}.png`;
    link.click();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3.5 rounded-xl border border-dashed p-3 text-left transition-colors hover:bg-accent"
      >
        <span className="flex h-[84px] w-[84px] shrink-0 items-center justify-center rounded-lg bg-white p-1.5">
          {qr && <img src={qr} alt="" className="h-full w-full" />}
        </span>
        <span className="min-w-0 space-y-1">
          <span className="block text-sm font-semibold">{t("title")}</span>
          <span className="block text-xs text-muted-foreground">{pending ? t("pendingHint") : t("hint")}</span>
          <span className="block font-mono text-sm tracking-wider">{ticket.display}</span>
        </span>
      </button>
      <Button type="button" className="h-11 w-full text-base font-semibold" onClick={() => setOpen(true)}>
        <QrCode className="mr-2 h-4 w-4" />
        {t("show")}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm gap-0 overflow-hidden p-0">
          <DialogHeader className="px-5 pt-5 pb-4 text-left">
            <DialogTitle className="text-lg font-extrabold uppercase">{ticket.event.name}</DialogTitle>
            <DialogDescription>
              {when}
              {ticket.event.place && <> · {ticket.event.place}</>}
            </DialogDescription>
          </DialogHeader>
          <div className="mx-4 border-t-2 border-dashed" />
          <div className="flex flex-col items-center gap-3 px-5 py-5">
            <div className="rounded-xl bg-white p-3">
              {qr && <img src={qr} alt={t("qrAlt", { name: ticket.holder.name })} className="h-56 w-56" />}
            </div>
            <span className="font-mono text-xl font-semibold tracking-[0.2em]">{ticket.display}</span>
            <span className="text-center text-xs text-muted-foreground">{t("codeHelp")}</span>
          </div>
          <div className="mx-4 border-t-2 border-dashed" />
          <div className="flex items-center gap-3 px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{ticket.holder.name}</p>
              {ticket.checkedInAt ? (
                <p className="text-xs text-muted-foreground">
                  {t("checkedInAt", { time: DateTime.fromISO(ticket.checkedInAt, { zone: EVENT_ZONE, locale }).toFormat("HH:mm") })}
                </p>
              ) : null}
            </div>
            <span
              className={
                pending
                  ? "rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
                  : "rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
              }
            >
              {pending ? t("statusPending") : t("statusValid")}
            </span>
          </div>
          <div className="space-y-2 border-t px-5 py-4">
            <p className="text-center text-xs text-muted-foreground">{t("offlineHint")}</p>
            <Button type="button" variant="outline" className="w-full" onClick={() => void download()} disabled={!qr}>
              <Download className="mr-2 h-4 w-4" />
              {t("download")}
            </Button>
            {confirmRegenerate ? (
              <div className="space-y-2 rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">{t("regenerateConfirm")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" className="min-w-[8rem] flex-1" onClick={() => setConfirmRegenerate(false)} disabled={busy}>
                    {t("cancel")}
                  </Button>
                  <Button type="button" size="sm" className="min-w-[8rem] flex-1" onClick={() => void regenerate()} disabled={busy}>
                    {t("regenerate")}
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setConfirmRegenerate(true)}>
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                {t("regenerate")}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Le billet en image (fond blanc, pour l'impression ou la galerie du téléphone). */
async function drawTicket(input: { qr: string; code: string; title: string; when: string; place?: string; holder: string }): Promise<string> {
  const width = 720;
  const height = 1040;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#0a0f14";
  ctx.textAlign = "center";
  const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.font = `800 40px ${font}`;
  ctx.fillText(input.title.toUpperCase().slice(0, 34), width / 2, 90);
  ctx.font = `400 26px ${font}`;
  ctx.fillText(input.when, width / 2, 140);
  if (input.place) ctx.fillText(input.place, width / 2, 178);
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = reject;
    image.src = input.qr;
  });
  ctx.drawImage(image, 110, 220, 500, 500);
  ctx.font = `600 48px ui-monospace, Menlo, monospace`;
  ctx.fillText(input.code, width / 2, 800);
  ctx.font = `600 32px ${font}`;
  ctx.fillText(input.holder, width / 2, 880);
  ctx.font = `400 22px ${font}`;
  ctx.fillStyle = "#55606b";
  ctx.fillText("joutes.app", width / 2, 980);
  return canvas.toDataURL("image/png");
}

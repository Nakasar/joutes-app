"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { Camera, CameraOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { cn } from "@/lib/utils";
import { normalizeTicketCode, type CheckInParticipant } from "@/lib/events/tickets.ts";
import type { CheckInBoard } from "@/lib/events/check-in-service.ts";
import CheckInOutcomeCard, { type CheckInResult } from "./CheckInOutcomeCard.tsx";
import ListPagination from "./ListPagination.tsx";

const SCAN_INTERVAL_MS = 250;
/** Un même code relu par la caméra pendant ce délai n'est pas renvoyé. */
const SAME_CODE_COOLDOWN_MS = 4000;
const PAGE_SIZE = 10;

type Filter = "all" | "absent" | "present";

/**
 * L'onglet « Accueil » de l'organisation : la caméra lit les billets et pointe
 * les joueurs à leur arrivée ; à côté, la liste des inscrits pour pointer à la
 * main, avec le compteur de présents. Tout passe par `/api/events/{id}/check-in`,
 * comme le scanner de l'app mobile.
 */
export default function CheckInPanel({ eventId, onCountsChange }: {
  eventId: string;
  onCountsChange?: (counts: { present: number; total: number }) => void;
}) {
  const t = useTranslations("EventDetail.checkIn");
  const locale = useLocale();
  const [board, setBoard] = useState<CheckInBoard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);

  const loadBoard = useCallback(async () => {
    const response = await fetch(`/api/events/${eventId}/check-in`, { cache: "no-store" });
    if (!response.ok) {
      setLoadError(true);
      return;
    }
    const data = (await response.json()) as CheckInBoard;
    setBoard(data);
    setLoadError(false);
    onCountsChange?.({ present: data.present, total: data.total });
  }, [eventId, onCountsChange]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const send = useCallback(async (init: RequestInit & { query?: string }) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/events/${eventId}/check-in${init.query ?? ""}`, {
        ...init,
        headers: { "Content-Type": "application/json" },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setResult({ kind: "error", message: data.error });
        return null;
      }
      await loadBoard();
      return data;
    } catch {
      setResult({ kind: "error" });
      return null;
    } finally {
      setBusy(false);
    }
  }, [eventId, loadBoard]);

  const submitCode = useCallback(async (raw: string) => {
    const normalized = normalizeTicketCode(raw);
    if (!normalized) {
      setResult({ kind: "unknown" });
      return;
    }
    const data = await send({ method: "POST", body: JSON.stringify({ code: normalized }) });
    if (data?.outcome) {
      setResult(data.outcome);
      if (data.outcome.kind === "checked-in") navigator.vibrate?.(80);
    }
  }, [send]);

  const checkIn = async (participantId: string, approve = false) => {
    const data = await send({ method: "POST", body: JSON.stringify({ participantId, approve }) });
    if (data?.outcome) setResult(data.outcome);
  };

  const undo = async (participantId: string) => {
    const data = await send({ method: "DELETE", query: `?participantId=${encodeURIComponent(participantId)}` });
    if (data) setResult(null);
  };

  const participants = useMemo(() => board?.participants ?? [], [board]);
  // Même règle que le serveur (checkInCounts) : exclus et désinscrits ne comptent pas.
  const counted = useMemo(
    () => participants.filter((p) => p.registrationStatus !== "EXCLUDED" && p.registrationStatus !== "NOT_REGISTERED"),
    [participants]
  );
  const presentCount = counted.filter((p) => p.checkedInAt).length;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return counted
      .filter((p) => (filter === "present" ? p.checkedInAt : filter === "absent" ? !p.checkedInAt : true))
      .filter((p) => !q || p.name.toLowerCase().includes(q));
  }, [counted, query, filter]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const total = board?.total ?? 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start">
      <section className="space-y-3.5">
        <TicketScanner onCode={submitCode} paused={busy} />
        {result && (
          <CheckInOutcomeCard
            result={result}
            busy={busy}
            onUndo={(id) => void undo(id)}
            onApprove={(id) => void checkIn(id, true)}
          />
        )}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submitCode(code).then(() => setCode(""));
          }}
        >
          <label htmlFor="ticket-code" className="sr-only">{t("codeLabel")}</label>
          <Input
            id="ticket-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={t("codePlaceholder")}
            autoComplete="off"
            className="font-mono"
          />
          <Button type="submit" disabled={busy || !code.trim()}>{t("verify")}</Button>
        </form>
        <p className="text-xs leading-relaxed text-muted-foreground">{t("phoneCameraHint")}</p>
      </section>

      <section className="space-y-3.5 rounded-2xl border bg-card p-4 sm:p-5">
        <div>
          <p className="text-2xl font-bold tabular-nums">
            {presentCount}{" "}
            <span className="text-base font-medium text-muted-foreground">{t("presentOf", { total })}</span>
          </p>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={presentCount}
            aria-label={t("progressLabel")}
          >
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: total ? `${(presentCount / total) * 100}%` : "0%" }} />
          </div>
          {board?.tournamentId && <p className="mt-2 text-xs text-muted-foreground">{t("tournamentSync")}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label={t("searchLabel")}
            placeholder={t("searchPlaceholder")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            className="min-w-0 flex-1 basis-48"
          />
          <div className="flex overflow-hidden rounded-md border text-sm" role="group" aria-label={t("filterLabel")}>
            {(["all", "absent", "present"] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  setPage(1);
                }}
                className={cn(
                  "h-9 px-3 transition-colors",
                  filter === key ? "bg-secondary font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {key === "all"
                  ? t("filters.all")
                  : key === "absent"
                    ? t("filters.absent", { count: counted.length - presentCount })
                    : t("filters.present", { count: presentCount })}
              </button>
            ))}
          </div>
        </div>

        {loadError ? (
          <p className="text-sm text-destructive">{t("loadError")}</p>
        ) : !board ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("loading")}</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-muted-foreground">{counted.length === 0 ? t("empty") : t("noMatch")}</p>
        ) : (
          <ul className="divide-y">
            {visible.map((participant) => (
              <ParticipantRow
                key={participant.id}
                participant={participant}
                locale={locale}
                busy={busy}
                onCheckIn={() => void checkIn(participant.id, participant.registrationStatus === "PRE_REGISTERED")}
                onUndo={() => void undo(participant.id)}
              />
            ))}
          </ul>
        )}
        {pageCount > 1 && (
          <ListPagination page={currentPage - 1} pageCount={pageCount} onPageChange={(next) => setPage(next + 1)} />
        )}
      </section>
    </div>
  );
}

function ParticipantRow({ participant, locale, busy, onCheckIn, onUndo }: {
  participant: CheckInParticipant;
  locale: string;
  busy: boolean;
  onCheckIn: () => void;
  onUndo: () => void;
}) {
  const t = useTranslations("EventDetail.checkIn");
  const pending = participant.registrationStatus === "PRE_REGISTERED";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
      <span className="min-w-0 flex-1 truncate font-semibold">
        {participant.name}
        {pending && (
          <span className="ml-2 rounded-full border border-amber-300 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:border-amber-800 dark:text-amber-300">
            {t("preRegistered")}
          </span>
        )}
        {participant.type === "guest" && (
          <span className="ml-2 rounded-full border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{t("guest")}</span>
        )}
      </span>
      <span className={cn("w-44 text-xs", participant.checkedInAt ? "text-emerald-600 dark:text-emerald-300" : "text-muted-foreground")}>
        {participant.checkedInAt
          ? t(participant.checkedInMethod === "scan" ? "presentScan" : "presentManual", {
              time: DateTime.fromISO(participant.checkedInAt, { zone: "Europe/Paris", locale }).toFormat("HH:mm"),
            })
          : t("notArrived")}
      </span>
      {participant.checkedInAt ? (
        <Button type="button" size="sm" variant="outline" className="w-36" disabled={busy} onClick={onUndo}>
          {t("undo")}
        </Button>
      ) : (
        <Button type="button" size="sm" className="w-36" disabled={busy} onClick={onCheckIn}>
          {pending ? t("approveAndCheckIn") : t("checkIn")}
        </Button>
      )}
    </li>
  );
}

/** La caméra de l'accueil : lit les QR en continu tant qu'elle est allumée. */
function TicketScanner({ onCode, paused }: { onCode: (code: string) => Promise<void>; paused: boolean }) {
  const t = useTranslations("EventDetail.checkIn.camera");
  const [phase, setPhase] = useState<"idle" | "starting" | "scanning" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopRef = useRef(true);
  const pausedRef = useRef(paused);
  const lastRef = useRef<{ code: string; at: number } | null>(null);
  const onCodeRef = useRef(onCode);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  const stop = useCallback(() => {
    stopRef.current = true;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setPhase("idle");
  }, []);

  useEffect(() => () => {
    stopRef.current = true;
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const loop = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { willReadFrequently: true });
    if (!video || !canvas || !ctx) return;
    while (!stopRef.current) {
      if (!pausedRef.current && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(image.data, image.width, image.height);
        if (found?.data) {
          const now = Date.now();
          const last = lastRef.current;
          if (!last || last.code !== found.data || now - last.at > SAME_CODE_COOLDOWN_MS) {
            lastRef.current = { code: found.data, at: now };
            await onCodeRef.current(found.data);
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, SCAN_INTERVAL_MS));
    }
  }, []);

  const start = async () => {
    setError(null);
    setPhase("starting");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(t("unsupported"));
      setPhase("error");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      stopRef.current = false;
      setPhase("scanning");
      void loop();
    } catch {
      setError(t("denied"));
      setPhase("error");
    }
  };

  return (
    <div className="relative flex h-[300px] items-center justify-center overflow-hidden rounded-2xl border bg-black/90">
      <video ref={videoRef} className={cn("absolute inset-0 h-full w-full object-cover", phase !== "scanning" && "hidden")} muted playsInline />
      <canvas ref={canvasRef} className="hidden" />
      {phase === "scanning" ? (
        <>
          <div aria-hidden className="relative h-[190px] w-[190px] rounded-2xl border-[3px] border-primary" />
          <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-3">
            <span className="rounded-full bg-black/60 px-3 py-1 text-xs text-white/80">{t("hint")}</span>
            <Button type="button" size="sm" variant="secondary" onClick={stop}>
              <CameraOff className="mr-1.5 h-4 w-4" />
              {t("stop")}
            </Button>
          </div>
        </>
      ) : (
        <div className="relative flex flex-col items-center gap-3 px-6 text-center text-white/80">
          <Camera className="h-9 w-9" aria-hidden />
          {error && <p className="text-sm text-red-300">{error}</p>}
          <Button type="button" onClick={() => void start()} disabled={phase === "starting"}>
            {phase === "starting" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("start")}
          </Button>
        </div>
      )}
    </div>
  );
}

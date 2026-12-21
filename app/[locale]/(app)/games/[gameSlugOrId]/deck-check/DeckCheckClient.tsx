"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { upload } from "@vercel/blob/client";
import { ArrowLeft, Camera, ImagePlus, Loader2, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { deckImageUploadPathname } from "@/lib/games/deck-images";
import { DECK_CHECK_MAX_PHOTOS } from "@/lib/deck-check/games";
import type { DeckCheckResult, DeckCheckSeenCard } from "@/lib/deck-check/compare";
import {
  compareDeckCheckAction,
  readDeckCheckListPhotoAction,
  readDeckCheckSpreadPhotoAction,
  saveDeckCheckAction,
} from "./actions";

export type DeckCheckContext = {
  tournamentId: string;
  tournamentName: string;
  playerId: string;
  playerName: string;
  decklist: string;
  decklistChecked: boolean;
};

type Photo = {
  id: number;
  preview: string;
  status: "reading" | "done" | "error";
  cards: DeckCheckSeenCard[];
  total?: number;
};

// Une photo de téléphone pèse plusieurs Mo : réduite à 2 048 px de côté, les
// titres restent lisibles et l'envoi passe par une action serveur.
const MAX_SIDE = 2048;
const MAX_INLINE_LENGTH = 3_500_000;
const IGNORE = "__ignore";

async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** Une photo trop lourde pour une action serveur passe par le magasin de blobs, effacée après lecture. */
async function toImage(dataUrl: string, name: string): Promise<string> {
  if (dataUrl.length <= MAX_INLINE_LENGTH) return dataUrl;
  const blob = await (await fetch(dataUrl)).blob();
  const stored = await upload(deckImageUploadPathname(name.replace(/\.\w+$/, "") + ".jpg"), blob, {
    access: "public",
    handleUploadUrl: "/api/deck-images/upload",
  });
  return stored.url;
}

export default function DeckCheckClient({
  gameSlug,
  gameName,
  context,
}: {
  gameSlug: string;
  gameName: string;
  context: DeckCheckContext | null;
}) {
  const t = useTranslations("Games.DeckCheck");
  const [listText, setListText] = useState(context?.decklist ?? "");
  const [listReading, setListReading] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [result, setResult] = useState<DeckCheckResult | null>(null);
  const [seen, setSeen] = useState<DeckCheckSeenCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markChecked, setMarkChecked] = useState(true);
  const [saved, setSaved] = useState(false);
  const nextId = useRef(1);
  const listInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const reading = photos.some((p) => p.status === "reading");
  const seenCount = photos.reduce((sum, p) => sum + (p.status === "done" ? p.cards.length : 0), 0);

  async function onListPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setListReading(true);
    try {
      const image = await toImage(await shrink(file), file.name);
      const { text } = await readDeckCheckListPhotoAction(gameSlug, image);
      setListText(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("errors.listPhoto"));
    } finally {
      setListReading(false);
    }
  }

  async function addPhotos(files: File[]) {
    setError(null);
    const room = DECK_CHECK_MAX_PHOTOS - photos.length;
    for (const file of files.slice(0, Math.max(0, room))) {
      const id = nextId.current++;
      let dataUrl: string;
      try {
        dataUrl = await shrink(file);
      } catch {
        setError(t("errors.spreadPhoto"));
        continue;
      }
      setPhotos((current) => [...current, { id, preview: dataUrl, status: "reading", cards: [] }]);
      try {
        const image = await toImage(dataUrl, file.name);
        const reading = await readDeckCheckSpreadPhotoAction(gameSlug, image);
        setPhotos((current) =>
          current.map((p) =>
            p.id === id
              ? {
                  ...p,
                  status: "done",
                  total: reading.total,
                  cards: reading.cards.map((card) => ({ ...card, photo: 0 })),
                }
              : p
          )
        );
      } catch {
        setPhotos((current) => current.map((p) => (p.id === id ? { ...p, status: "error" } : p)));
      }
    }
  }

  async function onSpreadPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    await addPhotos(files);
  }

  async function compare(cards: DeckCheckSeenCard[]) {
    setBusy(true);
    setError(null);
    try {
      setResult(await compareDeckCheckAction(gameSlug, listText, cards));
      setSeen(cards);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("errors.compare"));
    } finally {
      setBusy(false);
    }
  }

  function startComparison() {
    // Chaque carte garde le numéro de sa photo, dans l'ordre où elles ont été prises.
    const cards = photos
      .filter((p) => p.status === "done")
      .flatMap((p, i) => p.cards.map((card) => ({ ...card, photo: i + 1 })));
    setSaved(false);
    void compare(cards);
  }

  function correct(index: number, key: string) {
    const cards = seen.map((card, i) => (i === index ? { ...card, forcedKey: key || null } : card));
    void compare(cards);
  }

  async function save() {
    if (!context || !result) return;
    setBusy(true);
    setError(null);
    try {
      await saveDeckCheckAction({
        gameSlug,
        tournamentId: context.tournamentId,
        playerId: context.playerId,
        listText,
        seen,
        photoCount: photos.filter((p) => p.status === "done").length,
        markChecked: markChecked && result.conform,
      });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("errors.save"));
    } finally {
      setBusy(false);
    }
  }

  const listed = result?.rows.filter((row) => row.listed > 0) ?? [];
  const sortedListed = [...listed].sort((a, b) => a.name.localeCompare(b.name));
  const discrepancies = result?.rows.filter((row) => row.status !== "ok") ?? [];
  const conformCount = result?.rows.filter((row) => row.status === "ok").reduce((sum, row) => sum + row.listed, 0) ?? 0;

  if (result) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" onClick={() => setResult(null)} className="-ml-2">
            <ArrowLeft className="size-4" aria-hidden />
            {t("back")}
          </Button>
          {context && (
            <p className="text-sm text-muted-foreground">
              {t("context", { player: context.playerName, tournament: context.tournamentName })}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label={t("result.conform")} value={`${conformCount} / ${result.listedTotal}`} tone={result.conform ? "good" : undefined} />
          <Stat label={t("result.missing")} value={result.missing} tone={result.missing ? "bad" : undefined} />
          <Stat label={t("result.extra")} value={result.extra} tone={result.extra ? "bad" : undefined} />
          <Stat label={t("result.doubts")} value={result.doubts.length} tone={result.doubts.length ? "warn" : undefined} />
        </div>

        {result.conform && (
          <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm">{t("result.allGood")}</p>
        )}

        {result.doubts.length > 0 && (
          <section className="space-y-3 rounded-xl border border-amber-500/50 bg-card p-4">
            <h2 className="font-semibold text-amber-600 dark:text-amber-400">{t("result.doubtsTitle")}</h2>
            {result.doubts.map((doubt) => (
              <div key={doubt.index} className="flex flex-wrap items-center gap-3">
                <div className="min-w-48 flex-1 text-sm">
                  <span className="font-medium">« {doubt.read} »</span>
                  <span className="text-muted-foreground">
                    {" · "}
                    {doubt.column
                      ? t("result.whereColumn", { photo: doubt.photo, column: doubt.column })
                      : t("result.where", { photo: doubt.photo })}
                  </span>
                </div>
                <CardPicker
                  label={t("result.pick")}
                  value=""
                  candidates={doubt.candidates}
                  listed={sortedListed}
                  onChange={(key) => correct(doubt.index, key)}
                  disabled={busy}
                />
              </div>
            ))}
          </section>
        )}

        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-2 font-semibold">{t("result.discrepancies")}</h2>
          {discrepancies.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("result.noDiscrepancy")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 font-normal">{t("result.card")}</th>
                    <th className="py-2 text-right font-normal">{t("result.listed")}</th>
                    <th className="py-2 text-right font-normal">{t("result.table")}</th>
                    <th className="py-2 text-right font-normal">{t("result.gap")}</th>
                  </tr>
                </thead>
                <tbody>
                  {discrepancies.map((row) => (
                    <tr key={row.key} className="border-b last:border-0">
                      <td className="py-2">{row.name}</td>
                      <td className="py-2 text-right">{row.listed}</td>
                      <td className="py-2 text-right">{row.seen}</td>
                      <td className="py-2 text-right font-semibold text-destructive">
                        {row.status === "missing"
                          ? t("result.missingCount", { count: row.listed - row.seen })
                          : t("result.extraCount", { count: row.seen - row.listed })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {(result.renamed.length > 0 || result.unknownListNames.length > 0) && (
          <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
            {result.renamed.length > 0 && (
              <>
                <p className="text-muted-foreground">{t("result.renamed")}</p>
                <div className="flex flex-wrap gap-2">
                  {result.renamed.map((r) => (
                    <Badge key={`${r.read}|${r.name}`} variant="secondary">
                      {r.read} = {r.name}
                    </Badge>
                  ))}
                </div>
              </>
            )}
            {result.unknownListNames.length > 0 && (
              <p className="text-muted-foreground">
                {t("result.unknown", { names: result.unknownListNames.join(", ") })}
              </p>
            )}
          </section>
        )}

        <details className="rounded-xl border bg-card p-4">
          <summary className="cursor-pointer font-semibold">{t("result.reads", { count: seen.length })}</summary>
          <p className="mt-2 text-sm text-muted-foreground">{t("result.readsHint")}</p>
          <ul className="mt-3 space-y-2">
            {seen.map((card, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
                  {card.column ? `${card.photo}·${card.column}` : card.photo}
                </span>
                <span className={cn("min-w-40 flex-1", !card.legible && "text-amber-600 dark:text-amber-400")}>
                  {card.subtitle ? `${card.title}, ${card.subtitle}` : card.title}
                </span>
                <CardPicker
                  label={t("result.correct")}
                  value={card.forcedKey ?? ""}
                  candidates={[]}
                  listed={sortedListed}
                  onChange={(key) => correct(i, key)}
                  disabled={busy}
                  allowAuto
                />
              </li>
            ))}
          </ul>
        </details>

        {context ? (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
            <label className={cn("flex items-center gap-2 text-sm", !result.conform && "text-muted-foreground")}>
              <Checkbox
                checked={markChecked && result.conform}
                disabled={!result.conform || saved}
                onCheckedChange={(v) => setMarkChecked(v === true)}
              />
              {result.conform ? t("save.markChecked") : t("save.markCheckedDisabled")}
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {saved && (
                <Link
                  href={`/tournaments/${context.tournamentId}/organizer/players/${context.playerId}`}
                  className="text-sm underline"
                >
                  {t("save.backToPlayer")}
                </Link>
              )}
              <Button onClick={save} disabled={busy || saved}>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {saved ? t("save.saved") : t("save.button")}
              </Button>
            </div>
          </section>
        ) : null}

        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {context && (
        <p className="rounded-lg border bg-card px-4 py-3 text-sm">
          {t("context", { player: context.playerName, tournament: context.tournamentName })}
          {context.decklistChecked && <Badge className="ml-2" variant="secondary">{t("alreadyChecked")}</Badge>}
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-xl border bg-card p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Step n={1} />
            {t("list.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("list.hint", { gameName })}</p>
          <Textarea
            value={listText}
            onChange={(e) => setListText(e.target.value)}
            placeholder={t("list.placeholder")}
            className="min-h-56 font-mono text-xs"
            aria-label={t("list.title")}
          />
          <div className="flex flex-wrap items-center gap-2">
            <input ref={listInput} type="file" accept="image/*" className="hidden" onChange={onListPhoto} />
            <Button variant="outline" onClick={() => listInput.current?.click()} disabled={listReading}>
              {listReading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}
              {listReading ? t("list.reading") : t("list.photo")}
            </Button>
            {listText && (
              <span className="text-xs text-muted-foreground">{t("list.reread")}</span>
            )}
          </div>
        </section>

        <section className="space-y-3 rounded-xl border bg-card p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Step n={2} />
            {t("spread.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("spread.hint")}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((photo, i) => (
              <figure key={photo.id} className="relative aspect-[4/3] overflow-hidden rounded-lg border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local, jamais servi */}
                <img src={photo.preview} alt={t("spread.photoAlt", { n: i + 1 })} className="size-full object-cover" />
                <figcaption className="absolute inset-x-1 bottom-1 rounded bg-black/70 px-2 py-0.5 text-xs text-white">
                  {photo.status === "reading" && t("spread.reading")}
                  {photo.status === "error" && t("spread.failed")}
                  {photo.status === "done" &&
                    (photo.total !== undefined && photo.total !== photo.cards.length
                      ? t("spread.readMismatch", { count: photo.cards.length, total: photo.total })
                      : t("spread.read", { count: photo.cards.length }))}
                </figcaption>
                <button
                  type="button"
                  aria-label={t("spread.remove")}
                  onClick={() => setPhotos((current) => current.filter((p) => p.id !== photo.id))}
                  className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white hover:bg-black"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </figure>
            ))}
            {photos.length < DECK_CHECK_MAX_PHOTOS && (
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-primary hover:bg-muted/50"
              >
                <ImagePlus className="size-6" aria-hidden />
                {t("spread.add")}
              </button>
            )}
          </div>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={onSpreadPhotos}
          />

          <fieldset className="space-y-2 rounded-lg border p-3">
            <legend className="px-1 text-xs text-muted-foreground">{t("mode.legend")}</legend>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="mode" defaultChecked className="mt-1" />
              <span>
                <span className="font-medium">{t("mode.server")}</span>
                <br />
                <span className="text-xs text-muted-foreground">{t("mode.serverHint")}</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-muted-foreground">
              <input type="radio" name="mode" disabled className="mt-1" />
              <span>
                <span className="font-medium">{t("mode.device")}</span>
                <br />
                <span className="text-xs">{t("mode.deviceHint")}</span>
              </span>
            </label>
          </fieldset>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {error && <p className="mr-auto text-sm text-destructive">{error}</p>}
        <span className="text-sm text-muted-foreground">{t("summary", { photos: photos.length, cards: seenCount })}</span>
        {photos.length > 0 && (
          <Button variant="outline" onClick={() => setPhotos([])} disabled={reading}>
            <RotateCcw className="size-4" aria-hidden />
            {t("reset")}
          </Button>
        )}
        <Button onClick={startComparison} disabled={busy || reading || !listText.trim() || seenCount === 0}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {t("compare")}
        </Button>
      </div>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
      {n}
    </span>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "text-2xl font-bold",
          tone === "good" && "text-emerald-600 dark:text-emerald-400",
          tone === "bad" && "text-destructive",
          tone === "warn" && "text-amber-600 dark:text-amber-400"
        )}
      >
        {value}
      </div>
    </div>
  );
}

/**
 * Choisir la carte qu'une lecture désigne : d'abord les cartes proposées, puis
 * toute la liste, et « ce n'est pas une carte » pour une lecture à écarter.
 */
function CardPicker({
  label,
  value,
  candidates,
  listed,
  onChange,
  disabled,
  allowAuto,
}: {
  label: string;
  value: string;
  candidates: { key: string; name: string }[];
  listed: { key: string; name: string }[];
  onChange: (key: string) => void;
  disabled?: boolean;
  allowAuto?: boolean;
}) {
  const t = useTranslations("Games.DeckCheck");
  const others = listed.filter((row) => !candidates.some((c) => c.key === row.key));
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 min-w-52 rounded-md border bg-background px-2 text-sm"
    >
      <option value="">{allowAuto ? t("picker.auto") : t("picker.choose")}</option>
      {candidates.length > 0 && (
        <optgroup label={t("picker.suggested")}>
          {candidates.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label={t("picker.list")}>
        {others.map((c) => (
          <option key={c.key} value={c.key}>
            {c.name}
          </option>
        ))}
      </optgroup>
      <option value={IGNORE}>{t("picker.ignore")}</option>
    </select>
  );
}

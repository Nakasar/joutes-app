"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  PLAY_OUTCOMES,
  PLAY_ROLES,
  REVIEW_TAGS,
  type Play,
  type PlayOutcome,
  type PlayRole,
  type ReviewTag,
} from "@/lib/products/tracking";
import { fromMinutes, toMinutes } from "@/lib/products/play-format";
import RichTextEditor from "@/components/rich-text/RichTextEditor";

type Group = { id: string; name: string };

/**
 * Ajouter ou corriger une partie (issue #460). Seuls le rôle et l'issue sont
 * exigés ; le reste se remplit si on le sait.
 *
 * L'avis rapide n'apparaît qu'une fois la partie terminée ou abandonnée : il
 * est partagé, anonyme, dans la moyenne de la fiche. La note de la partie,
 * elle, reste privée.
 */
export default function PlayDialog({
  open,
  onOpenChange,
  productName,
  scenarios,
  play,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productName: string;
  /** Scénarios d'un recueil : la partie peut porter sur l'un d'eux. */
  scenarios: string[];
  /** La partie à corriger ; absente, la fenêtre en crée une. */
  play?: Play;
  onSubmit: (body: Record<string, unknown>) => Promise<string | null>;
}) {
  const t = useTranslations("Collection.products");

  const [role, setRole] = useState<PlayRole>("player");
  const [withText, setWithText] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [startedAt, setStartedAt] = useState("");
  const [endedAt, setEndedAt] = useState("");
  const [sessions, setSessions] = useState("");
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const [players, setPlayers] = useState("");
  const [outcome, setOutcome] = useState<PlayOutcome>("finished");
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<ReviewTag[]>([]);
  const [scenario, setScenario] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La fenêtre se remplit à chaque ouverture : la partie à corriger, ou du vide.
  useEffect(() => {
    if (!open) return;
    const duration = fromMinutes(play?.minutes);
    setRole(play?.role ?? "player");
    setWithText(play?.with ?? "");
    setStartedAt(play?.startedAt ?? "");
    setEndedAt(play?.endedAt ?? "");
    setSessions(play?.sessions ? String(play.sessions) : "");
    setHours(duration.hours);
    setMinutes(duration.minutes);
    setPlayers(play?.players ? String(play.players) : "");
    setOutcome(play?.outcome ?? "finished");
    setRating(play?.rating ?? 0);
    setTags(play?.tags ?? []);
    setScenario(play?.scenario ?? "");
    setNote(play?.note ?? "");
    setError(null);
  }, [open, play]);

  // Mes groupes de jeu, proposés sous « Avec qui ».
  useEffect(() => {
    if (!open || groups.length > 0) return;
    const controller = new AbortController();
    fetch("/api/play-groups", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : { groups: [] }))
      .then((data: { groups?: Group[] }) => setGroups((data.groups ?? []).map(({ id, name }) => ({ id, name }))))
      .catch(() => undefined);
    return () => controller.abort();
  }, [open, groups.length]);

  const reviewable = outcome !== "inProgress";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    // Une partie déjà liée à un groupe le reste tant que « Avec qui » n'a pas
    // changé, même si le groupe a été renommé depuis ou que la liste n'est pas
    // encore chargée.
    const keptGroupId =
      play?.playGroupId && withText.trim() === (play.with ?? "").trim() ? play.playGroupId : undefined;
    const group = keptGroupId
      ? { id: keptGroupId }
      : groups.find((candidate) => candidate.name === withText.trim());
    const total = toMinutes(hours, minutes);
    const body: Record<string, unknown> = {
      role,
      outcome,
      ...(group ? { playGroupId: group.id } : withText.trim() ? { with: withText.trim() } : {}),
      ...(startedAt ? { startedAt } : {}),
      ...(endedAt ? { endedAt } : {}),
      ...(Number(sessions) > 0 ? { sessions: Math.round(Number(sessions)) } : {}),
      ...(total ? { minutes: total } : {}),
      ...(Number(players) > 0 ? { players: Math.round(Number(players)) } : {}),
      ...(reviewable && rating > 0 ? { rating } : {}),
      ...(reviewable && tags.length > 0 ? { tags } : {}),
      ...(scenario ? { scenario } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const failure = await onSubmit(body);
    setBusy(false);
    if (failure) {
      setError(failure);
    } else {
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{play ? t("play.editTitle") : t("play.newTitle")}</DialogTitle>
          <DialogDescription>{productName}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="flex flex-col gap-4">
          <Segmented
            label={t("play.role")}
            values={PLAY_ROLES}
            active={role}
            onChange={setRole}
            labelOf={(value) => t(`play.roles.${value}`)}
          />

          <div>
            <Label htmlFor="play-with" className="mb-1.5 block text-xs">
              {t("play.with")}
            </Label>
            <Input
              id="play-with"
              list="play-groups"
              value={withText}
              onChange={(event) => setWithText(event.target.value)}
              placeholder={t("play.withPlaceholder")}
              maxLength={120}
            />
            <datalist id="play-groups">
              {groups.map((group) => (
                <option key={group.id} value={group.name} />
              ))}
            </datalist>
            <p className="mt-1 text-xs text-muted-foreground">{t("play.withHint")}</p>
          </div>

          {scenarios.length > 0 ? (
            <div>
              <Label htmlFor="play-scenario" className="mb-1.5 block text-xs">
                {t("play.scenario")}
              </Label>
              <select
                id="play-scenario"
                value={scenario}
                onChange={(event) => setScenario(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
              >
                <option value="">{t("play.wholeBook")}</option>
                {scenarios.map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="play-start" className="mb-1.5 block text-xs">
                {t("play.startedAt")}
              </Label>
              <Input id="play-start" type="date" value={startedAt} onChange={(event) => setStartedAt(event.target.value)} />
            </div>
            <div>
              <Label htmlFor="play-end" className="mb-1.5 block text-xs">
                {t("play.endedAt")}
              </Label>
              <Input id="play-end" type="date" value={endedAt} min={startedAt || undefined} onChange={(event) => setEndedAt(event.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <Label htmlFor="play-sessions" className="mb-1.5 block text-xs">
                {t("play.sessions")}
              </Label>
              <Input id="play-sessions" type="number" min={1} max={500} inputMode="numeric" value={sessions} onChange={(event) => setSessions(event.target.value)} />
            </div>
            <div>
              <Label htmlFor="play-hours" className="mb-1.5 block text-xs">
                {t("play.hours")}
              </Label>
              <Input id="play-hours" type="number" min={0} step="0.5" inputMode="decimal" value={hours} onChange={(event) => setHours(event.target.value)} />
            </div>
            <div>
              <Label htmlFor="play-minutes" className="mb-1.5 block text-xs">
                {t("play.minutes")}
              </Label>
              <Input id="play-minutes" type="number" min={0} max={59} inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} />
            </div>
            <div>
              <Label htmlFor="play-players" className="mb-1.5 block text-xs">
                {t("play.players")}
              </Label>
              <Input id="play-players" type="number" min={1} max={30} inputMode="numeric" value={players} onChange={(event) => setPlayers(event.target.value)} />
            </div>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">{t("play.durationHint")}</p>

          <Segmented
            label={t("play.outcome")}
            values={PLAY_OUTCOMES}
            active={outcome}
            onChange={setOutcome}
            labelOf={(value) => t(`play.outcomes.${value}`)}
          />

          {reviewable ? (
            <div className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{t("review.title")}</span>
                <span className="text-xs text-muted-foreground">{t("review.optional")}</span>
              </div>
              <div className="flex items-center gap-1" role="radiogroup" aria-label={t("review.rating")}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={rating === value}
                    aria-label={t("review.stars", { count: value })}
                    onClick={() => setRating(rating === value ? 0 : value)}
                    className="rounded p-0.5"
                  >
                    <Star className={`size-6 ${value <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/50"}`} />
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {REVIEW_TAGS.map((tag) => {
                  const active = tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTags(active ? tags.filter((other) => other !== tag) : [...tags, tag])}
                      className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                        active ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {t(`review.tags.${tag}`)}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{t("review.hint")}</p>
            </div>
          ) : null}

          <div>
            <Label htmlFor="play-note" className="mb-1.5 block text-xs">
              {t("play.note")}
            </Label>
            <RichTextEditor
              id="play-note"
              variant="compact"
              value={note}
              onChange={setNote}
              placeholder={t("play.notePlaceholder")}
              maxLength={2000}
              rows={3}
            />
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter className="flex-wrap">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("play.cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {t("play.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Un choix exclusif en boutons collés, comme la barre de statut. */
export function Segmented<T extends string>({
  label,
  values,
  active,
  onChange,
  labelOf,
}: {
  label?: string;
  values: readonly T[];
  active: T | undefined;
  onChange: (value: T) => void;
  labelOf: (value: T) => string;
}) {
  return (
    <div>
      {label ? <span className="mb-1.5 block text-xs font-medium">{label}</span> : null}
      <div className="inline-flex flex-wrap gap-0.5 rounded-lg border p-0.5" role="group" aria-label={label}>
        {values.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={active === value}
            onClick={() => onChange(value)}
            className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
              active === value ? "bg-secondary font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {labelOf(value)}
          </button>
        ))}
      </div>
    </div>
  );
}

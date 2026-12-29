"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, Maximize, Minimize, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLockedScroll, useWakeLock } from "@/lib/screen";
import { DRAFT_BOOSTER_CARDS, freeSteps, MAX_FREE_MINUTES, presetSteps, type GameTimers as GameTimersConfig, type TimerPresetId } from "@/lib/timers/presets";
import {
  advanceTimer,
  formatCountdown,
  goToStep,
  initialTimer,
  isFinished,
  parseTimerState,
  pauseTimer,
  remainingMs,
  startTimer,
  timerPhases,
  type TimerState,
  type TimerStep,
} from "@/lib/timers/sequence";
import { cn } from "@/lib/utils";

import { playStepEnd, playTick, unlockSound } from "./sound";

const URGENT_MS = 5000;

type Settings = { sound: boolean; autoAdvance: boolean };
type Saved = { state?: unknown; settings?: Partial<Settings>; minutes?: number; cards?: number };

const storageKey = (gameSlug: string, preset: TimerPresetId) => `joutes.timers.${gameSlug}.${preset}`;

function readSaved(key: string): Saved {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as Saved) : {};
  } catch {
    return {};
  }
}

/** Les minuteurs d'un jeu. Tous restent montés : changer d'onglet n'arrête ni ne fait taire celui qui tourne. */
export function GameTimers({ gameSlug, config }: { gameSlug: string; config: GameTimersConfig }) {
  const t = useTranslations("Games.Timers");
  const [selected, setSelected] = useState<TimerPresetId>(config.presets[0]);

  return (
    <div className="space-y-6">
      {config.presets.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("choose")}>
          {config.presets.map((preset) => (
            <Button
              key={preset}
              variant={preset === selected ? "default" : "outline"}
              aria-pressed={preset === selected}
              onClick={() => setSelected(preset)}
            >
              {t(`presets.${preset}`)}
            </Button>
          ))}
        </div>
      )}
      {config.presets.map((preset) => (
        <div key={preset} hidden={preset !== selected}>
          <TimerPanel gameSlug={gameSlug} preset={preset} freeMinutes={config.freeMinutes} boosterCards={config.boosterCards} />
        </div>
      ))}
    </div>
  );
}

function TimerPanel({
  gameSlug,
  preset,
  freeMinutes,
  boosterCards,
}: {
  gameSlug: string;
  preset: TimerPresetId;
  freeMinutes: number[];
  boosterCards: number;
}) {
  const t = useTranslations("Games.Timers");
  const key = storageKey(gameSlug, preset);
  const [minutes, setMinutes] = useState(freeMinutes[0]);
  const [cards, setCards] = useState(boosterCards);
  const steps = useMemo(() => presetSteps(preset, { minutes, cards }), [preset, minutes, cards]);

  const [state, setState] = useState<TimerState>(() => initialTimer(steps));
  const [settings, setSettings] = useState<Settings>({ sound: true, autoAdvance: false });
  const [now, setNow] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const lastTick = useRef("");

  // Le premier rendu est celui du serveur ; le minuteur enregistré le remplace
  // ensuite. Un minuteur lancé avant un rechargement a continué de courir.
  useEffect(() => {
    const saved = readSaved(key);
    const savedSettings: Settings = {
      sound: saved.settings?.sound !== false,
      autoAdvance: saved.settings?.autoAdvance === true,
    };
    const savedMinutes = freeSteps(typeof saved.minutes === "number" ? saved.minutes : freeMinutes[0])[0].seconds / 60;
    const savedCards = saved.cards && DRAFT_BOOSTER_CARDS.includes(saved.cards) ? saved.cards : boosterCards;
    const savedSteps = presetSteps(preset, { minutes: savedMinutes, cards: savedCards });
    setMinutes(savedMinutes);
    setCards(savedCards);
    const restored = parseTimerState(savedSteps, saved.state) ?? initialTimer(savedSteps);
    const present = Date.now();
    setNow(present);
    setSettings(savedSettings);
    setState(advanceTimer(savedSteps, restored, present, savedSettings.autoAdvance));
    setHydrated(true);
  }, [key, preset, freeMinutes, boosterCards]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(key, JSON.stringify({ state, settings, minutes, cards }));
    } catch {
      // Navigation privée : le minuteur vit le temps de la page.
    }
  }, [cards, hydrated, key, minutes, settings, state]);

  const running = state.endsAt !== null;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const present = Date.now();
      setNow(present);
      const next = advanceTimer(steps, state, present, settings.autoAdvance);
      if (next !== state) {
        if (settings.sound) playStepEnd();
        setState(next);
        return;
      }
      const left = Math.ceil(remainingMs(state, present) / 1000);
      const tick = `${state.endsAt}:${left}`;
      if (settings.sound && left >= 1 && left <= 3 && lastTick.current !== tick) {
        lastTick.current = tick;
        playTick();
      }
    }, 100);
    return () => clearInterval(id);
  }, [running, settings, state, steps]);

  useWakeLock(running);
  useLockedScroll(fullscreen);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    // Échap sort du plein écran du navigateur sans envoyer la touche à la page.
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, [fullscreen]);

  /** Un geste sur le minuteur, à l'heure du clic. */
  const act = (change: (current: TimerState, present: number) => TimerState) => {
    unlockSound();
    const present = Date.now();
    setNow(present);
    setState((current) => change(advanceTimer(steps, current, present, settings.autoAdvance), present));
  };

  const toggleFullscreen = () => {
    if (fullscreen) {
      setFullscreen(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      return;
    }
    setFullscreen(true);
    // Refusé ou absent (iPhone) : la surcouche couvre déjà la page.
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const chooseMinutes = (value: number) => {
    const next = freeSteps(value);
    setMinutes(next[0].seconds / 60);
    setState(initialTimer(next));
  };

  const chooseCards = (value: number) => {
    setCards(value);
    setState(initialTimer(presetSteps(preset, { minutes, cards: value })));
  };

  const step = steps[state.index];
  const left = remainingMs(state, now);
  const finished = isFinished(steps, state);
  const urgent = finished || (running && left <= URGENT_MS);
  /** L'étape n'a pas commencé : elle attend qu'on la lance. */
  const waiting = !running && left === step.seconds * 1000;
  const untouched = waiting && state.index === 0;
  const phases = timerPhases(steps);
  const multiple = steps.length > 1;
  const nextStep = steps[state.index + 1];

  const stepLabel = (target: TimerStep) =>
    target.kind === "pick"
      ? t("pickOf", { pick: target.pick ?? 1, picks: target.picks ?? 1 })
      : target.kind === "main"
        ? t(`phases.${target.phase}`)
        : t(`steps.${target.kind}`);

  return (
    <div className="space-y-6">
      <section
        aria-label={t(`presets.${preset}`)}
        className={cn(
          "flex flex-col items-center gap-5 text-center transition-colors",
          fullscreen ? "fixed inset-0 z-[100] justify-center overflow-y-auto bg-background p-6" : "rounded-2xl border bg-card px-4 py-8 sm:px-8",
          urgent && (fullscreen ? "bg-red-600 text-white" : "border-red-500"),
        )}
      >
        {multiple && (
          <div className="space-y-1">
            <p className={cn("font-bold", fullscreen ? "text-3xl md:text-5xl" : "text-2xl")}>{t(`phases.${step.phase}`)}</p>
            {step.kind !== "main" && (
              <p className={cn(fullscreen ? "text-xl md:text-3xl" : "text-base", urgent && fullscreen ? "text-white/85" : "text-muted-foreground")}>
                {stepLabel(step)}
                {step.cards ? ` · ${t("cardsInHand", { count: step.cards })}` : null}
              </p>
            )}
          </div>
        )}

        <div
          role="timer"
          className={cn(
            "font-mono font-bold leading-none tabular-nums",
            fullscreen ? "text-[24vw] md:text-[20vw]" : "text-7xl sm:text-9xl",
            urgent && !fullscreen && "text-red-500",
          )}
        >
          {formatCountdown(left)}
        </div>

        <div className={cn("h-2 w-full max-w-xl overflow-hidden rounded-full", urgent && fullscreen ? "bg-white/25" : "bg-muted")} aria-hidden>
          <div
            className={cn("h-full rounded-full", urgent ? (fullscreen ? "bg-white" : "bg-red-500") : "bg-primary")}
            style={{ width: `${(left / (step.seconds * 10)).toFixed(2)}%` }}
          />
        </div>

        {step.pass && (
          <p className={cn("flex items-center gap-2 font-semibold", fullscreen ? "text-2xl md:text-4xl" : "text-lg")}>
            {step.pass === "left" && <ArrowLeft className="size-[1.2em]" aria-hidden />}
            {t(step.pass === "left" ? "passLeft" : "passRight")}
            {step.pass === "right" && <ArrowRight className="size-[1.2em]" aria-hidden />}
          </p>
        )}

        {/* L'état seul est annoncé : lire chaque seconde noierait un lecteur d'écran. */}
        <p aria-live="polite" className={cn("min-h-6 text-sm", urgent && fullscreen ? "text-white/85" : "text-muted-foreground")}>
          {finished
            ? t("finished")
            : multiple && waiting
              ? t(step.kind === "review" || step.kind === "setAside" ? `hint.${step.kind}` : step.hold ? `hint.${step.phase === "deckBuilding" ? "deckBuilding" : "openBooster"}` : "hint.ready")
              : multiple && nextStep
                ? t("next", { step: nextStep.phase === step.phase ? stepLabel(nextStep) : t(`phases.${nextStep.phase}`) })
                : ""}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 text-foreground">
          {multiple && (
            <Button
              variant="outline"
              size="icon"
              aria-label={t("previousStep")}
              title={t("previousStep")}
              disabled={state.index === 0}
              onClick={() => act((current, present) => goToStep(steps, current, current.index - 1, present))}
            >
              <SkipBack className="size-4" aria-hidden />
            </Button>
          )}
          {running ? (
            <Button size="lg" onClick={() => act(pauseTimer)}>
              <Pause className="size-4" aria-hidden />
              {t("pause")}
            </Button>
          ) : (
            <Button size="lg" disabled={finished} onClick={() => act((current, present) => startTimer(steps, current, present))}>
              <Play className="size-4" aria-hidden />
              {waiting || finished ? t("start") : t("resume")}
            </Button>
          )}
          {multiple && (
            <Button
              variant="outline"
              size="icon"
              aria-label={t("nextStep")}
              title={t("nextStep")}
              disabled={state.index === steps.length - 1}
              onClick={() => act((current, present) => goToStep(steps, current, current.index + 1, present))}
            >
              <SkipForward className="size-4" aria-hidden />
            </Button>
          )}
          <Button variant="outline" disabled={untouched} onClick={() => act(() => initialTimer(steps))}>
            <RotateCcw className="size-4" aria-hidden />
            {t("reset")}
          </Button>
          <Button variant="outline" onClick={toggleFullscreen}>
            {fullscreen ? <Minimize className="size-4" aria-hidden /> : <Maximize className="size-4" aria-hidden />}
            {t(fullscreen ? "exitFullscreen" : "fullscreen")}
          </Button>
        </div>
      </section>

      {preset === "free" && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${key}-minutes`}>{t("minutes")}</Label>
            <Input
              id={`${key}-minutes`}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_FREE_MINUTES}
              className="w-28"
              value={minutes}
              disabled={running}
              onChange={(event) => {
                if (event.target.value !== "") chooseMinutes(Number(event.target.value));
              }}
            />
          </div>
          {freeMinutes.map((value) => (
            <Button key={value} variant={value === minutes ? "secondary" : "outline"} disabled={running} onClick={() => chooseMinutes(value)}>
              {t("minutesShort", { minutes: value })}
            </Button>
          ))}
        </div>
      )}

      {/* Réglage de départ : en cours de draft, il ferait tout recommencer. */}
      {preset === "draft" && (
        <div className="space-y-1.5" role="group" aria-label={t("cardsPerBooster")}>
          <p className="text-sm font-medium">{t("cardsPerBooster")}</p>
          <div className="flex flex-wrap gap-2">
            {DRAFT_BOOSTER_CARDS.map((value) => (
              <Button
                key={value}
                variant={value === cards ? "default" : "outline"}
                aria-pressed={value === cards}
                disabled={!untouched}
                onClick={() => chooseCards(value)}
              >
                {value}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        <div className="flex items-center gap-2">
          <Switch id={`${key}-sound`} checked={settings.sound} onCheckedChange={(sound) => setSettings((s) => ({ ...s, sound }))} />
          <Label htmlFor={`${key}-sound`}>{t("sound")}</Label>
        </div>
        {multiple && (
          <div className="flex items-center gap-2">
            <Switch
              id={`${key}-auto`}
              checked={settings.autoAdvance}
              onCheckedChange={(autoAdvance) => setSettings((s) => ({ ...s, autoAdvance }))}
            />
            <Label htmlFor={`${key}-auto`}>{t("autoAdvance")}</Label>
          </div>
        )}
      </div>

      {multiple && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t("phasesTitle")}</h2>
          <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {phases.map((phase, position) => {
              const current = state.index >= phase.from && state.index <= phase.to;
              const done = state.index > phase.to || (finished && current);
              return (
                <li key={phase.phase}>
                  <button
                    type="button"
                    aria-current={current ? "step" : undefined}
                    onClick={() => act((previous, present) => goToStep(steps, previous, phase.from, present))}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:border-primary",
                      current && "border-primary bg-primary/10",
                      done && !current && "opacity-60",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">
                        {position + 1}. {t(`phases.${phase.phase}`)}
                      </span>
                      {steps[phase.from].pass && (
                        <span className="block text-xs text-muted-foreground">{t(steps[phase.from].pass === "left" ? "passLeft" : "passRight")}</span>
                      )}
                    </span>
                    <span className="font-mono text-sm tabular-nums text-muted-foreground">{formatCountdown(phase.seconds * 1000)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="text-xs text-muted-foreground">{t(preset === "swuDraft" ? "swuSource" : "draftSource")}</p>
        </section>
      )}
    </div>
  );
}

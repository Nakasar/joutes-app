"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Check, Dices, LayoutList, RotateCcw, Shuffle } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { TE_DEUM_DATA as DATA } from "@/lib/sheets/wizards/te-deum/data";
import { formatPurse, randomStage, TE_DEUM_STEPS, type TeDeumDraft, type TeDeumResult, type TeDeumStageDraft, type TeDeumStep } from "@/lib/sheets/wizards/te-deum/engine";
import { originCardSvg, portraitSvg, PORTRAIT_HAIRS, PORTRAIT_MARKS, PORTRAIT_SKINS, sceneSvg, vignetteSvg } from "@/lib/sheets/wizards/te-deum/art";
import type { SkillEntry } from "@/lib/sheets/wizards/te-deum/types";

/** Les textes du jeu, en police de la fiche Te Deum. */
const SERIF = { fontFamily: "var(--font-sheet-td), Georgia, serif" } as const;
const SMALL_CAPS = {
  fontFamily: "var(--font-sheet-td-sc), Georgia, serif",
} as const;
const GOLD = "#f2c46a";

type SetDraft = React.Dispatch<React.SetStateAction<TeDeumDraft>>;

/**
 * Une illustration du module `art` : chaîne SVG produite par le code, sans texte du joueur.
 * Un `span` pour pouvoir vivre dans un bouton ; décorative sauf si `label` la décrit.
 */
function Art({ svg, className, label }: { svg: string; className?: string; label?: string }) {
  return <span className={cn("block", className)} role={label ? "img" : undefined} aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Défilement doux, sauf pour qui a demandé moins d'animations. */
function scrollBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/** Donne le focus à un titre (sans faire défiler) pour que le lecteur d'écran suive la scène. */
function focusHeading(element: HTMLElement | null | undefined) {
  if (!element) return;
  element.setAttribute("tabindex", "-1");
  element.focus({ preventScroll: true });
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function entryLabel(entry: SkillEntry, sex: "H" | "F"): string {
  if (typeof entry === "string") return entry;
  if ("bySex" in entry) return entry.bySex[sex];
  return `${entry.pick} parmi ${entry.from.join(", ")}`;
}

const STAGE_FALLBACK = ["identity", "Collège", "Université"];

/**
 * La mise en scène de l'assistant Te Deum : chaque âge est une scène plein écran
 * illustrée, les origines sont des cartes, les questions viennent une à une et un
 * portrait du personnage s'habille au fil des choix. Même brouillon et même moteur
 * que l'assistant simple, vers lequel un bouton ramène à tout moment.
 */
export function TeDeumScene({
  draft,
  setDraft,
  result,
  step,
  go,
  charactersHref,
  onSimple,
  onRestart,
  resumed,
  bonus,
  sheet,
}: {
  draft: TeDeumDraft;
  setDraft: SetDraft;
  result: TeDeumResult;
  step: TeDeumStep;
  go: (step: TeDeumStep) => void;
  charactersHref: string;
  onSimple: () => void;
  onRestart: () => void;
  resumed: boolean;
  bonus: React.ReactNode;
  sheet: React.ReactNode;
}) {
  const t = useTranslations("Characters.wizard.scene");
  const w = useTranslations("Characters.wizard");
  const router = useRouter();
  const [preview, setPreview] = useState<string | null>(null);
  // Le message « brouillon repris » reste sur l'étape où l'on revient.
  const [resumedStep] = useState(resumed ? step : null);
  const stageIndex = step === "stage0" ? 0 : step === "stage1" ? 1 : step === "stage2" ? 2 : -1;

  // Le décor : la scène du parcours survolé ou choisi, sinon celle de l'étape.
  const backdrop =
    stageIndex >= 0
      ? (preview ?? draft.stages[stageIndex]?.path ?? STAGE_FALLBACK[stageIndex])
      : step === "identity"
        ? "identity"
        : step === "origin"
          ? "origin"
          : step === "job" || step === "bonus"
            ? "job"
            : "epilogue";

  // Pas de défilement de la page derrière la scène.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Chaque étape repart du haut de la scène, et le focus va à son titre :
  // l'étape précédente vient de disparaître avec l'élément qui avait le focus.
  const mainRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    focusHeading(mainRef.current?.querySelector<HTMLElement>("h1, h2"));
  }, [step]);

  // Le focus reste dans la scène ; Échap revient aux personnages (le brouillon est gardé).
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      router.push(charactersHref);
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  const index = TE_DEUM_STEPS.indexOf(step);
  const next = () => go(TE_DEUM_STEPS[Math.min(index + 1, TE_DEUM_STEPS.length - 1)]);
  const previous = () => go(TE_DEUM_STEPS[Math.max(index - 1, 0)]);
  const reachable = (target: TeDeumStep) => TE_DEUM_STEPS.indexOf(target) <= TE_DEUM_STEPS.indexOf(result.current);

  return (
    <div ref={dialogRef} onKeyDown={onKeyDown} className="dark fixed inset-0 z-50 flex flex-col bg-[#0b0a12] text-[#fff3d6]" role="dialog" aria-modal="true" aria-label={t("label")}>
      <Art key={backdrop} svg={sceneSvg(backdrop)} className="absolute inset-0 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,#0000_0%,#000a_75%)]" />

      <header className="relative z-10 flex flex-wrap items-center gap-2 px-3 py-3 sm:px-6">
        <Button variant="outline" size="sm" className="border-white/25 bg-black/40 text-[#fff3d6] hover:bg-black/60" asChild>
          <Link href={charactersHref}>
            <ArrowLeft /> {t("quit")}
          </Link>
        </Button>
        <Ages step={step} reachable={reachable} onGo={go} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="border-white/25 bg-black/40 text-[#fff3d6] hover:bg-black/60" onClick={onRestart}>
            <RotateCcw /> <span className="sr-only sm:not-sr-only">{t("restart")}</span>
          </Button>
          <Button variant="outline" size="sm" className="border-white/25 bg-black/40 text-[#fff3d6] hover:bg-black/60" onClick={onSimple}>
            <LayoutList /> {t("simple")}
          </Button>
        </div>
      </header>

      <div ref={mainRef} className="relative z-10 min-h-0 flex-1 overflow-y-auto px-3 pb-6 sm:px-6">
        {resumedStep === step && <p className="mx-auto mt-2 max-w-6xl rounded-lg border border-[#f2c46a]/40 bg-black/50 px-3 py-2 text-sm backdrop-blur">{w("identity.resume")}</p>}
        <div key={step} className="mx-auto max-w-6xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500">
          {step === "identity" && <IdentityScene draft={draft} setDraft={setDraft} onNext={next} />}
          {step === "origin" && <OriginScene draft={draft} setDraft={setDraft} />}
          {stageIndex >= 0 && <StageScene key={stageIndex} index={stageIndex} draft={draft} setDraft={setDraft} result={result} onPreview={setPreview} />}
          {step === "job" && <JobScene draft={draft} setDraft={setDraft} result={result} />}
          {step === "bonus" && <Parchment>{bonus}</Parchment>}
          {step === "sheet" && <Epilogue draft={draft} result={result} sheet={sheet} />}
        </div>
      </div>

      {step !== "identity" && (
        <footer className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/50 px-3 py-3 backdrop-blur sm:px-6">
          <Button variant="outline" className="border-white/25 bg-transparent text-[#fff3d6] hover:bg-white/10" onClick={previous}>
            {t("previous")}
          </Button>
          {step !== "sheet" && (
            <Button className="bg-gradient-to-b from-[#f2c46a] to-[#c8913a] font-bold text-[#1d1206] hover:opacity-90" onClick={next} disabled={!result.done[step]}>
              {t("continue")}
            </Button>
          )}
        </footer>
      )}
    </div>
  );
}

/** La frise des âges, en haut de la scène. */
function Ages({ step, reachable, onGo }: { step: TeDeumStep; reachable: (step: TeDeumStep) => boolean; onGo: (step: TeDeumStep) => void }) {
  const t = useTranslations("Characters.wizard.steps");
  const current = TE_DEUM_STEPS.indexOf(step);
  return (
    <ol className="mx-auto order-last flex w-full justify-center gap-1 sm:order-none sm:w-auto sm:gap-3">
      {TE_DEUM_STEPS.map((item, index) => (
        <li key={item}>
          <button
            type="button"
            disabled={!reachable(item)}
            onClick={() => onGo(item)}
            aria-current={item === step ? "step" : undefined}
            className="flex flex-col items-center gap-1 px-1 disabled:cursor-not-allowed"
          >
            <span
              className={cn("block rounded-full transition-all", item === step ? "size-3.5" : "size-2.5")}
              style={{
                background: index <= current ? GOLD : "#ffffff40",
                boxShadow: item === step ? `0 0 0 4px ${GOLD}33, 0 0 14px ${GOLD}` : undefined,
              }}
            />
            <span className={cn("text-[11px] tracking-wide", item === step ? "text-[#fff3d6]" : "hidden text-white/60 lg:block")} style={SMALL_CAPS}>
              {t(item)}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function Glass({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-white/15 bg-[#0d0712]/75 p-4 shadow-2xl backdrop-blur-md sm:p-5", className)}>{children}</div>;
}

function Parchment({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl bg-background/95 p-4 text-foreground shadow-2xl sm:p-6">{children}</div>;
}

function Title({ act, title, children }: { act: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="py-4 text-center sm:py-8">
      <p className="text-xs tracking-[0.3em] uppercase" style={{ color: GOLD }}>
        {act}
      </p>
      <h1 className="mt-1 text-3xl drop-shadow-[0_4px_24px_#000] sm:text-5xl" style={SERIF}>
        {title}
      </h1>
      {children}
    </div>
  );
}

function Choice({
  on,
  disabled,
  title,
  onClick,
  onHover,
  children,
  className,
}: {
  on?: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
  onHover?: (on: boolean) => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
      className={cn(
        "rounded-xl border px-4 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-40",
        on ? "border-[#f2c46a] bg-[#f2c46a]/15 shadow-[0_0_24px_#f2c46a44]" : "border-white/15 bg-white/5 hover:border-white/40 hover:bg-white/10",
        className,
      )}
    >
      {children}
    </button>
  );
}

function IdentityScene({ draft, setDraft, onNext }: { draft: TeDeumDraft; setDraft: SetDraft; onNext: () => void }) {
  const t = useTranslations("Characters.wizard");
  const s = useTranslations("Characters.wizard.scene");
  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <Glass className="w-full max-w-lg space-y-5">
        <div className="text-center">
          <p className="text-xs tracking-[0.3em] uppercase" style={{ color: GOLD }}>
            {s("prologue")}
          </p>
          <h1 className="mt-1 text-3xl sm:text-4xl" style={SERIF}>
            {s("identityTitle")}
          </h1>
          <p className="mt-2 text-white/75 italic" style={SERIF}>
            {s("identityIntro")}
          </p>
        </div>
        <label className="block space-y-1.5 text-sm font-medium">
          {t("identity.name")}
          <Input className="border-white/25 bg-black/40 text-lg" value={draft.name} maxLength={120} onChange={(event) => setDraft((value) => ({ ...value, name: event.target.value }))} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(["H", "F"] as const).map((sex) => (
            <Choice
              key={sex}
              on={draft.sex === sex}
              className="text-center"
              onClick={() =>
                setDraft((value) =>
                  value.sex === sex
                    ? value
                    : {
                        ...value,
                        sex,
                        stages: value.stages.slice(0, 1).map((stage) => ({ ...stage })),
                        job: undefined,
                        jobPicks: {},
                        bonus: {},
                      },
                )
              }
            >
              <span className="text-lg" style={SERIF}>
                {sex === "H" ? t("identity.male") : t("identity.female")}
              </span>
            </Choice>
          ))}
        </div>
        <label className="flex items-start gap-2 text-sm text-white/70">
          <input
            type="checkbox"
            className="mt-1"
            checked={draft.restricted}
            onChange={(event) =>
              setDraft((value) => ({
                ...value,
                restricted: event.target.checked,
              }))
            }
          />
          {t("identity.restricted")}
        </label>
        <Button size="lg" className="w-full bg-gradient-to-b from-[#f2c46a] to-[#c8913a] font-bold text-[#1d1206] hover:opacity-90" onClick={onNext} disabled={!draft.name.trim()}>
          {s("begin")}
        </Button>
        <p className="text-center text-xs text-white/50">{t("identity.saved")}</p>
      </Glass>
    </div>
  );
}

function OriginScene({ draft, setDraft }: { draft: TeDeumDraft; setDraft: SetDraft }) {
  const t = useTranslations("Characters.wizard");
  const s = useTranslations("Characters.wizard.scene");
  const [hover, setHover] = useState<string | null>(null);
  const shown = DATA.origins.find((origin) => origin.id === (hover ?? draft.origin));
  const choose = (id: string) =>
    setDraft((value) =>
      value.origin === id
        ? value
        : {
            ...value,
            origin: id,
            stages: [],
            job: undefined,
            jobPicks: {},
            bonus: {},
          },
    );
  return (
    <>
      <Title act={s("act1")} title={s("originTitle")}>
        <p className="mx-auto mt-3 max-w-2xl text-lg text-[#f3e3c2] italic" style={SERIF}>
          {s("originIntro")}
        </p>
        <Button
          className="mt-4 rounded-full bg-gradient-to-b from-[#f2c46a] to-[#c8913a] font-bold text-[#1d1206] hover:opacity-90"
          onClick={() => choose(DATA.origins[Math.floor(Math.random() * DATA.origins.length)].id)}
        >
          <Dices /> {s("fate")}
        </Button>
      </Title>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {DATA.origins.map((origin, position) => {
          const on = draft.origin === origin.id;
          return (
            <button
              key={origin.id}
              type="button"
              aria-pressed={on}
              onClick={() => choose(origin.id)}
              onMouseEnter={() => setHover(origin.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(origin.id)}
              onBlur={() => setHover(null)}
              className={cn(
                "group relative aspect-[5/7] overflow-hidden rounded-xl border text-left shadow-[0_18px_30px_#000a] transition duration-300 motion-safe:hover:-translate-y-2",
                on ? "border-2 border-[#f2c46a] shadow-[0_0_36px_#f2c46a88] motion-safe:-translate-y-3" : "border-white/20",
                position % 2 ? "lg:rotate-1" : "lg:-rotate-1",
              )}
            >
              <Art svg={originCardSvg(origin.id)} className="absolute inset-0 transition duration-500 motion-safe:group-hover:scale-105" />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/90 px-2 pt-8 pb-2 text-center text-[15px] leading-tight" style={SMALL_CAPS}>
                {origin.name}
              </span>
              {on && <Check className="absolute top-2 right-2 size-5 rounded-full bg-[#f2c46a] p-0.5 text-[#1d1206]" />}
            </button>
          );
        })}
      </div>
      {shown && (
        <Glass className="mx-auto mt-5 max-w-2xl text-center">
          <p className="text-sm tracking-[0.2em] uppercase" style={{ color: GOLD }}>
            {shown.name}
          </p>
          <p className="mt-1 text-lg" style={SERIF}>
            {t("origin.bonus", { stats: shown.stats.join(", ") })} · {t("origin.purse", { purse: formatPurse(shown.purse) })}
          </p>
          <p className="mt-1 text-sm text-white/70">{t("origin.paths", { paths: shown.paths[0].join(", ") })}</p>
        </Glass>
      )}
    </>
  );
}

/** Le panneau du personnage : ses caractéristiques en losanges et ses dernières compétences. */
function CharacterPanel({ draft, result, highlight = [] }: { draft: TeDeumDraft; result: TeDeumResult; highlight?: string[] }) {
  const s = useTranslations("Characters.wizard.scene");
  const skills = Object.entries(result.skills).filter(([, rank]) => rank > 0 && rank >= 2);
  return (
    <Glass className="space-y-1">
      <p className="truncate text-sm tracking-[0.15em] uppercase" style={{ color: GOLD }}>
        {[draft.name.trim(), result.origin?.name].filter(Boolean).join(" · ")}
      </p>
      {DATA.stats.map((stat) => {
        const value = result.stats[stat];
        const on = highlight.includes(stat);
        return (
          <div key={stat} className={cn("flex items-center gap-2 py-0.5", highlight.length && !on && "opacity-60")}>
            <span className="w-24 text-sm">{stat}</span>
            <span className="flex gap-1.5" role="img" aria-label={`${stat} ${value}`}>
              {Array.from({ length: Math.max(6, value) }, (_, k) => (
                <span
                  key={k}
                  className="size-3 rotate-45 border"
                  style={{
                    borderColor: GOLD,
                    background: k < value ? GOLD : "transparent",
                  }}
                />
              ))}
            </span>
            {on && (
              <span className="ml-auto text-[11px] font-semibold" style={{ color: GOLD }}>
                {s("atStake")}
              </span>
            )}
          </div>
        );
      })}
      {skills.length > 0 && <p className="pt-2 text-xs leading-relaxed text-white/70">{skills.map(([name, rank]) => `${name} ${rank}`).join(" · ")}</p>}
    </Glass>
  );
}

function StageScene({ index, draft, setDraft, result, onPreview }: { index: number; draft: TeDeumDraft; setDraft: SetDraft; result: TeDeumResult; onPreview: (path: string | null) => void }) {
  const t = useTranslations("Characters.wizard.stage");
  const s = useTranslations("Characters.wizard.scene");
  const stage = DATA.stages[index];
  const view = result.stages[index];
  const stageDraft = draft.stages[index];
  const questionnaire = view.questionnaire;
  const [showIntro, setShowIntro] = useState(false);
  const [showText, setShowText] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [gained, setGained] = useState<{ text: string; key: number } | null>(null);
  // Les caractéristiques et compétences de l'âge se choisissent avant les questions.
  const [startedByHand, setStarted] = useState(false);
  const started = startedByHand || view.answered.some(Boolean);
  const firstOpen = view.answered.findIndex((answered) => !answered);
  const active = editing ?? (firstOpen >= 0 ? firstOpen : null);

  useEffect(() => () => onPreview(null), [onPreview]);
  // La question suivante se montre en entier, même sur un téléphone où la page a défilé,
  // et prend le focus : le bouton de la réponse vient de disparaître avec l'ancienne.
  const questionRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const shownOnce = useRef(false);
  useEffect(() => {
    if (shownOnce.current) {
      const target = questionRef.current ?? endRef.current;
      target?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
      focusHeading(target?.querySelector<HTMLElement>("h3"));
    }
    shownOnce.current = true;
  }, [active, started]);
  useEffect(() => {
    if (!gained) return;
    const timer = window.setTimeout(() => setGained(null), 1800);
    return () => window.clearTimeout(timer);
  }, [gained]);

  const update = (change: (stage: TeDeumStageDraft) => TeDeumStageDraft) =>
    setDraft((value) => {
      const current = value.stages[index];
      if (!current) return value;
      const stages = [...value.stages];
      stages[index] = change(current);
      return { ...value, stages };
    });
  const choosePath = (path: string) =>
    setDraft((value) =>
      value.stages[index]?.path === path
        ? value
        : {
            ...value,
            stages: [...value.stages.slice(0, index), { path, stats: [], picks: {}, answers: [] }],
            job: undefined,
            jobPicks: {},
            bonus: {},
          },
    );

  const acts = [s("act1"), s("act2"), s("act3")];

  // Premier temps : le parcours.
  if (!questionnaire || !stageDraft) {
    return (
      <>
        <Title act={`${acts[index]} · ${stage.ages}`} title={stage.title}>
          <button type="button" className="mt-2 text-sm underline underline-offset-4" style={{ color: GOLD }} onClick={() => setShowIntro((value) => !value)}>
            {showIntro ? t("hideIntro") : t("readIntro")}
          </button>
        </Title>
        {showIntro && (
          <Glass className="mx-auto mb-5 max-w-3xl">
            <p className="text-[17px] leading-relaxed whitespace-pre-line text-[#f3e3c2]" style={SERIF}>
              {stage.intro}
            </p>
          </Glass>
        )}
        <p className="mb-3 text-center text-sm text-white/70">{s("choosePath")}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {view.paths.map((item) => (
            <button
              key={item.path}
              type="button"
              disabled={!item.open}
              title={item.open ? undefined : t("closed")}
              onClick={() => choosePath(item.path)}
              onMouseEnter={() => item.open && onPreview(item.path)}
              onMouseLeave={() => onPreview(null)}
              onFocus={() => item.open && onPreview(item.path)}
              onBlur={() => onPreview(null)}
              className="group relative aspect-video overflow-hidden rounded-xl border border-white/20 text-left shadow-[0_18px_30px_#000a] transition motion-safe:hover:-translate-y-1 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Art svg={sceneSvg(item.path)} className="absolute inset-0 transition duration-500 motion-safe:group-hover:scale-105" />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/90 px-3 pt-8 pb-2 text-lg" style={SMALL_CAPS}>
                {item.path}
              </span>
              {!item.open && <span className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-xs">{t("closed")}</span>}
            </button>
          ))}
        </div>
      </>
    );
  }

  const answeredCount = view.answered.filter(Boolean).length;
  const question = active !== null ? questionnaire.questions[active] : null;
  const answer = active !== null ? stageDraft.answers[active] : null;
  const chosen = question && answer ? question.options[answer.option] : undefined;
  const choosingPicks = chosen && typeof chosen.skill === "object" && "pick" in chosen.skill ? chosen.skill : null;
  const pickSkill = (from: string[], count: number, picked: string[], name: string) =>
    picked.includes(name) ? picked.filter((item) => item !== name) : count === 1 ? [name] : [...picked, name].slice(-count);

  return (
    <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
      <div className="order-last space-y-3 lg:order-none lg:pt-24">
        <CharacterPanel draft={draft} result={result} highlight={questionnaire.stats} />
        <button
          type="button"
          className="text-sm text-white/70 underline underline-offset-4 hover:text-white"
          onClick={() =>
            setDraft((value) => ({
              ...value,
              stages: value.stages.slice(0, index),
              job: undefined,
              jobPicks: {},
              bonus: {},
            }))
          }
        >
          {s("otherPath")}
        </button>
      </div>
      <div className="relative">
        <p className="pt-4 text-xs tracking-[0.3em] uppercase" style={{ color: GOLD }}>
          {acts[index]} · {stage.ages}
        </p>
        <h2 className="text-3xl sm:text-4xl" style={SERIF}>
          {stageDraft.path}
        </h2>
        {questionnaire.description && (
          <p className={cn("mt-2 max-w-3xl text-[17px] leading-relaxed text-[#f3e3c2] italic", !showText && "line-clamp-2")} style={SERIF}>
            {questionnaire.description}
          </p>
        )}
        {questionnaire.description && (
          <button type="button" className="text-sm underline underline-offset-4" style={{ color: GOLD }} onClick={() => setShowText((value) => !value)}>
            {showText ? s("lessText") : s("moreText")}
          </button>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("answered", { count: answeredCount })}>
          {questionnaire.questions.map((item, position) => (
            <button
              key={position}
              type="button"
              title={item.text}
              aria-label={`${position + 1}. ${item.text}`}
              aria-current={active === position ? "step" : undefined}
              onClick={() => {
                setStarted(true);
                setEditing(position);
              }}
              className={cn("h-2 rounded-full transition-all", active === position ? "w-8" : "w-4")}
              style={{
                background: view.answered[position] ? GOLD : active === position ? "#fff3d6" : "#ffffff40",
              }}
            />
          ))}
          <span className="ml-2 text-xs text-white/60">{t("answered", { count: answeredCount })}</span>
          <Button
            variant="outline"
            size="sm"
            className="ml-auto border-white/25 bg-transparent text-[#fff3d6] hover:bg-white/10"
            onClick={() =>
              setDraft((value) => ({
                ...randomStage(value, index),
                job: undefined,
                jobPicks: {},
                bonus: {},
              }))
            }
          >
            <Shuffle /> {t("random")}
          </Button>
        </div>

        {!started ? (
          <StageChoices index={index} draft={draft} result={result} update={update} title={s("stageStart")} onStart={() => setStarted(true)} />
        ) : question && active !== null ? (
          <div key={active} ref={questionRef} className="mt-4 scroll-mt-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-4 motion-safe:duration-300">
            <p className="text-xs tracking-wide text-white/60 uppercase">
              {s("questionOf", {
                current: active + 1,
                count: questionnaire.questions.length,
              })}
            </p>
            <h3 className="mt-1 mb-4 text-2xl sm:text-3xl" style={SERIF}>
              {question.text}
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {question.options.map((option, optionIndex) => {
                const check = view.checks[active]?.[optionIndex];
                const on = answer?.option === optionIndex;
                return (
                  <Choice
                    key={optionIndex}
                    on={on}
                    disabled={!check?.allowed}
                    title={check?.allowed ? undefined : t("cap", { cap: stage.cap ?? 4 })}
                    className="flex items-center justify-between gap-3"
                    onClick={() => {
                      update((value) => {
                        const answers = [...value.answers];
                        answers[active] = { option: optionIndex };
                        return { ...value, answers };
                      });
                      if (typeof option.skill === "string" || "bySex" in option.skill) {
                        setGained({
                          text: `+1 ${entryLabel(option.skill, draft.sex)}`,
                          key: Date.now(),
                        });
                        setEditing(null);
                      }
                    }}
                  >
                    <span className="text-[17px] leading-snug" style={SERIF}>
                      {option.text}
                    </span>
                    <span className="shrink-0 text-xs font-semibold" style={{ color: on ? GOLD : "#ffffff99" }}>
                      +1 {entryLabel(option.skill, draft.sex)}
                    </span>
                  </Choice>
                );
              })}
            </div>
            {choosingPicks && answer && (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-white/70">{t("pickSkills", { count: choosingPicks.pick })}</p>
                <div className="flex flex-wrap gap-2">
                  {choosingPicks.from.map((name) => {
                    const picked = answer.picks ?? [];
                    const on = picked.includes(name);
                    const full = stage.cap != null && (result.beforeBonus[name] ?? 0) >= stage.cap && !on;
                    return (
                      <Choice
                        key={name}
                        on={on}
                        disabled={full}
                        className="rounded-full px-3 py-1.5 text-sm"
                        onClick={() => {
                          const picks = pickSkill(choosingPicks.from, choosingPicks.pick, picked, name);
                          update((value) => {
                            const answers = [...value.answers];
                            answers[active] = { option: answer.option, picks };
                            return { ...value, answers };
                          });
                          if (picks.length === choosingPicks.pick) {
                            setGained({
                              text: `+1 ${picks.join(", ")}`,
                              key: Date.now(),
                            });
                            setEditing(null);
                          }
                        }}
                      >
                        {name}
                      </Choice>
                    );
                  })}
                </div>
              </div>
            )}
            {stage.cap !== null && <p className="mt-3 text-xs text-white/50">{t("capNote", { cap: stage.cap })}</p>}
          </div>
        ) : (
          <div ref={endRef} className="scroll-mt-4">
            <StageChoices index={index} draft={draft} result={result} update={update} title={s("stageEnd")} />
          </div>
        )}

        <p className="sr-only" aria-live="polite">
          {gained?.text}
        </p>
        {gained && (
          <span
            key={gained.key}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-0 rounded-full px-4 py-1.5 text-sm font-bold text-[#1d1206] shadow-[0_0_30px_#f2c46a] motion-safe:animate-out motion-safe:fade-out motion-safe:slide-out-to-top-8 motion-safe:fill-mode-forwards motion-safe:delay-1000 motion-safe:duration-700"
            style={{ background: GOLD }}
          >
            {gained.text}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Les choix de l'âge : deux caractéristiques sur trois et les compétences acquises.
 * Avant les questions (avec `onStart`), puis de nouveau après la dernière, pour y revenir.
 */
function StageChoices({
  index,
  draft,
  result,
  update,
  title,
  onStart,
}: {
  index: number;
  draft: TeDeumDraft;
  result: TeDeumResult;
  update: (change: (stage: TeDeumStageDraft) => TeDeumStageDraft) => void;
  title: string;
  onStart?: () => void;
}) {
  const t = useTranslations("Characters.wizard.stage");
  const s = useTranslations("Characters.wizard.scene");
  const view = result.stages[index];
  const questionnaire = view.questionnaire!;
  const stageDraft = draft.stages[index];
  const stage = DATA.stages[index];
  return (
    <Glass className="mt-5 space-y-4">
      <h3 className="text-2xl" style={SERIF}>
        {title}
      </h3>
      <div>
        <p className="mb-2 text-sm text-white/80">
          {t("stats")} <span className="text-white/50">({t("statsHint")})</span>
        </p>
        <div className="grid grid-cols-3 gap-2">
          {questionnaire.stats.map((stat) => {
            const on = stageDraft.stats.includes(stat);
            return (
              <Choice
                key={stat}
                on={on}
                className="text-center"
                onClick={() =>
                  update((value) => ({
                    ...value,
                    stats: on ? value.stats.filter((item) => item !== stat) : [...value.stats, stat].slice(-2),
                  }))
                }
              >
                <span className="block text-lg" style={SERIF}>
                  {stat}
                </span>
                <span className="text-sm text-white/70">
                  {result.stats[stat]}
                  {on ? "" : ` → ${result.stats[stat] + 1}`}
                </span>
              </Choice>
            );
          })}
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm text-white/80">{t("acquired")}</p>
        <div className="flex flex-wrap gap-2">
          {questionnaire.skills.map((entry, position) =>
            typeof entry === "object" && "pick" in entry ? null : (
              <span key={position} className="rounded-full px-3 py-1 text-sm font-semibold text-[#1d1206]" style={{ background: GOLD }}>
                +1 {entryLabel(entry, draft.sex)}
              </span>
            ),
          )}
        </div>
        {questionnaire.skills.map((entry, position) => {
          if (typeof entry !== "object" || !("pick" in entry)) return null;
          const picked = stageDraft.picks[String(position)] ?? [];
          return (
            <div key={position} className="space-y-1.5">
              <p className="text-xs text-white/60">{t("pickSkills", { count: entry.pick })}</p>
              <div className="flex flex-wrap gap-2">
                {entry.from.map((name) => {
                  const on = picked.includes(name);
                  const full = stage.cap != null && (result.beforeBonus[name] ?? 0) >= stage.cap && !on;
                  return (
                    <Choice
                      key={name}
                      on={on}
                      disabled={full}
                      className="rounded-full px-3 py-1.5 text-sm"
                      onClick={() =>
                        update((value) => ({
                          ...value,
                          picks: {
                            ...value.picks,
                            [String(position)]: on ? picked.filter((item) => item !== name) : entry.pick === 1 ? [name] : [...picked, name].slice(-entry.pick),
                          },
                        }))
                      }
                    >
                      {name}
                    </Choice>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {onStart && (
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-white/10 pt-4">
          {!(view.statsOk && view.picksOk) && <p className="mr-auto text-sm text-white/60">{s("startHint")}</p>}
          <Button className="bg-gradient-to-b from-[#f2c46a] to-[#c8913a] font-bold text-[#1d1206] hover:opacity-90" disabled={!(view.statsOk && view.picksOk)} onClick={onStart}>
            {s("startQuestions")}
          </Button>
        </div>
      )}
    </Glass>
  );
}

function LookPicker({ draft, setDraft }: { draft: TeDeumDraft; setDraft: SetDraft }) {
  const s = useTranslations("Characters.wizard.scene");
  const look = draft.look ?? {};
  const set = (key: "skin" | "hair" | "mark", value: number) =>
    setDraft((current) => ({
      ...current,
      look: { ...current.look, [key]: value },
    }));
  const rows: {
    key: "skin" | "hair" | "mark";
    label: string;
    values: string[];
    fallback: number;
  }[] = [
    { key: "skin", label: s("lookSkin"), values: PORTRAIT_SKINS, fallback: 1 },
    { key: "hair", label: s("lookHair"), values: PORTRAIT_HAIRS, fallback: 1 },
    {
      key: "mark",
      label: s("lookMark"),
      values: Array.from({ length: PORTRAIT_MARKS }, (_, k) => s(`mark${k}` as "mark0")),
      fallback: 0,
    },
  ];
  return (
    <div className="flex flex-wrap justify-center gap-4">
      {rows.map((row) => (
        <fieldset key={row.key}>
          <legend className="mb-1 text-[11px] tracking-wider text-white/60 uppercase">{row.label}</legend>
          <div className="flex flex-wrap gap-1.5">
            {row.values.map((value, k) => {
              const on = (look[row.key] ?? row.fallback) === k;
              return row.key === "mark" ? (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set(row.key, k)}
                  className={cn("rounded-lg border px-2 py-1 text-xs", on ? "border-[#f2c46a] text-[#f2c46a]" : "border-white/20")}
                >
                  {value}
                </button>
              ) : (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${row.label} ${k + 1}`}
                  onClick={() => set(row.key, k)}
                  className={cn("size-8 rounded-lg border-2", on ? "border-[#f2c46a]" : "border-white/20")}
                  style={{ background: value }}
                />
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function JobScene({ draft, setDraft, result }: { draft: TeDeumDraft; setDraft: SetDraft; result: TeDeumResult }) {
  const t = useTranslations("Characters.wizard.job");
  const st = useTranslations("Characters.wizard.stage");
  const s = useTranslations("Characters.wizard.scene");
  const [query, setQuery] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const base = result.origin?.purse ?? 0;
  const needle = query.trim().toLowerCase();
  const open = result.jobs.filter(
    (item) => item.open && (!needle || item.job.toLowerCase().includes(needle) || DATA.jobs[item.job].skills.some((entry) => entryLabel(entry, draft.sex).toLowerCase().includes(needle))),
  );
  const shownJob = hover ?? draft.job;
  const info = shownJob ? DATA.jobs[shownJob] : undefined;
  const portrait = useMemo(
    () =>
      portraitSvg({
        origin: draft.origin,
        job: shownJob,
        sex: draft.sex,
        look: draft.look,
      }),
    [draft.origin, shownJob, draft.sex, draft.look],
  );
  const job = draft.job ? DATA.jobs[draft.job] : undefined;
  // Sur un téléphone, le détail du métier est sous la liste : on l'amène à l'écran
  // quand un métier est choisi, pour ses compétences au choix.
  const infoRef = useRef<HTMLDivElement>(null);
  const chosenOnce = useRef(false);
  useEffect(() => {
    if (chosenOnce.current && draft.job && window.matchMedia("(max-width: 1023px)").matches)
      infoRef.current?.scrollIntoView({
        block: "start",
        behavior: scrollBehavior(),
      });
    chosenOnce.current = true;
  }, [draft.job]);
  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr_320px]">
      <Glass className="order-2 flex max-h-[70vh] flex-col lg:order-none">
        <p className="text-xs tracking-[0.2em] uppercase" style={{ color: GOLD }}>
          {s("act4")}
        </p>
        <h2 className="text-2xl" style={SERIF}>
          {s("jobTitle")}
        </h2>
        <Input aria-label={t("search")} className="mt-2 border-white/25 bg-black/40" placeholder={t("search")} value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {open.map(({ job: name }) => {
            const item = DATA.jobs[name];
            return (
              <Choice
                key={name}
                on={draft.job === name}
                className="block w-full"
                onHover={(on) => setHover(on ? name : null)}
                onClick={() => setDraft((value) => (value.job === name ? value : { ...value, job: name, jobPicks: {}, bonus: {} }))}
              >
                <span className="block text-lg" style={SMALL_CAPS}>
                  {name}
                </span>
                <span className="text-xs text-white/70">
                  {t("bonus", { stats: item.stats.join(", ") })} ·{" "}
                  {t("purse", {
                    purse: formatPurse(Math.floor((base * item.purseFactor[0]) / item.purseFactor[1])),
                  })}
                </span>
              </Choice>
            );
          })}
        </div>
      </Glass>
      <div className="order-1 flex flex-col items-center gap-3 lg:order-none">
        <div className="pointer-events-none absolute left-1/2 h-72 w-[min(600px,90vw)] -translate-x-1/2 bg-[radial-gradient(ellipse_at_50%_0%,#fff3c955,#0000_70%)]" />
        <Art
          key={shownJob ?? "none"}
          svg={portrait}
          label={s("portraitLabel", {
            name: draft.name.trim(),
            who: [result.origin?.name, shownJob].filter(Boolean).join(", "),
          })}
          className="relative aspect-[13/16] w-full max-w-[380px] motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
        />
        <div className="rounded-md bg-gradient-to-b from-[#d9b862] to-[#9a7630] px-8 py-2 text-center text-[#2a1d08] shadow-lg">
          <p className="text-xl font-bold" style={SMALL_CAPS}>
            {draft.name.trim()}
          </p>
          <p className="italic" style={SERIF}>
            {[result.origin?.name, shownJob].filter(Boolean).join(", ")}
          </p>
        </div>
        <LookPicker draft={draft} setDraft={setDraft} />
      </div>
      <div ref={infoRef} className="order-3 scroll-mt-4 self-start lg:order-none">
        <Glass className="space-y-3">
          {info && shownJob ? (
            <>
              <p className="text-xs tracking-[0.2em] uppercase" style={{ color: GOLD }}>
                {shownJob}
              </p>
              <p style={SERIF} className="text-lg">
                {t("bonus", { stats: info.stats.join(", ") })}
              </p>
              <p className="text-sm leading-relaxed text-white/80">{info.skills.map((entry) => entryLabel(entry, draft.sex)).join(", ")}</p>
              <p className="text-sm font-semibold" style={{ color: GOLD }}>
                {t("purse", {
                  purse: formatPurse(Math.floor((base * info.purseFactor[0]) / info.purseFactor[1])),
                })}
              </p>
              {info.fanAddition && <p className="text-xs text-white/60 italic">{t("fan")}</p>}
            </>
          ) : (
            <p className="text-sm text-white/70">{s("jobHint")}</p>
          )}
          {job &&
            job.skills.map((entry, position) =>
              typeof entry === "object" && "pick" in entry ? (
                <div key={position} className="space-y-1.5 border-t border-white/10 pt-3">
                  <p className="text-xs text-white/60">{st("pickSkills", { count: entry.pick })}</p>
                  <div className="flex flex-wrap gap-2">
                    {entry.from.map((name) => {
                      const picked = draft.jobPicks[String(position)] ?? [];
                      const on = picked.includes(name);
                      return (
                        <Choice
                          key={name}
                          on={on}
                          className="rounded-full px-3 py-1.5 text-sm"
                          onClick={() =>
                            setDraft((value) => ({
                              ...value,
                              jobPicks: {
                                ...value.jobPicks,
                                [String(position)]: on ? picked.filter((item) => item !== name) : entry.pick === 1 ? [name] : [...picked, name].slice(-entry.pick),
                              },
                              bonus: {},
                            }))
                          }
                        >
                          {name}
                        </Choice>
                      );
                    })}
                  </div>
                </div>
              ) : null,
            )}
        </Glass>
      </div>
    </div>
  );
}

/** L'épilogue : le portrait, la chronique (les réponses du livre, dans l'ordre) puis le récapitulatif habituel. */
function Epilogue({ draft, result, sheet }: { draft: TeDeumDraft; result: TeDeumResult; sheet: React.ReactNode }) {
  const s = useTranslations("Characters.wizard.scene");
  const chapters = result.stages
    .map((stage, index) => ({
      title: DATA.stages[index].title,
      ages: DATA.stages[index].ages,
      path: stage.path,
      lines: result.journal.filter((entry) => entry.question && entry.stage === DATA.stages[index].title),
    }))
    .filter((chapter) => chapter.path);
  return (
    <div className="space-y-6">
      <div className="grid gap-6 pt-4 lg:grid-cols-[360px_1fr]">
        <div className="flex flex-col items-center gap-3">
          <Art
            svg={portraitSvg({
              origin: draft.origin,
              job: draft.job,
              sex: draft.sex,
              look: draft.look,
            })}
            label={s("portraitLabel", {
              name: draft.name.trim(),
              who: [draft.job, result.origin?.name].filter(Boolean).join(", "),
            })}
            className="aspect-[13/16] w-full max-w-[340px]"
          />
          <div className="rounded-md bg-gradient-to-b from-[#d9b862] to-[#9a7630] px-8 py-2 text-center text-[#2a1d08] shadow-lg">
            <p className="text-xl font-bold" style={SMALL_CAPS}>
              {draft.name.trim()}
            </p>
            <p className="italic" style={SERIF}>
              {[draft.job, result.origin?.name].filter(Boolean).join(", ")}
            </p>
          </div>
        </div>
        <Glass>
          <p className="text-xs tracking-[0.3em] uppercase" style={{ color: GOLD }}>
            {s("epilogue")}
          </p>
          <h1 className="text-3xl sm:text-5xl" style={SERIF}>
            {s("epilogueTitle")}
          </h1>
          <div className="mt-4 space-y-5">
            {chapters.map((chapter, index) => (
              <section key={chapter.title} className="flex gap-4">
                <Art svg={vignetteSvg(index)} className="size-16 shrink-0" />
                <div>
                  <h2 className="text-xl" style={SMALL_CAPS}>
                    {chapter.title} · {chapter.path}
                  </h2>
                  <p className="text-xs text-white/50">{chapter.ages}</p>
                  <ul className="mt-1 space-y-0.5 text-[16px] leading-snug text-[#f3e3c2]" style={SERIF}>
                    {chapter.lines.map((line, position) => (
                      <li key={position}>
                        <span className="italic opacity-70">{line.question}</span> — {line.answer}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            ))}
            {draft.job && (
              <section className="flex gap-4">
                <Art svg={vignetteSvg(3)} className="size-16 shrink-0" />
                <div>
                  <h2 className="text-xl" style={SMALL_CAPS}>
                    {s("act4")} · {draft.job}
                  </h2>
                  <p className="text-[16px] text-[#f3e3c2]" style={SERIF}>
                    {result.purse !== null ? s("purse", { purse: formatPurse(result.purse) }) : ""}
                  </p>
                </div>
              </section>
            )}
          </div>
        </Glass>
      </div>
      <Parchment>{sheet}</Parchment>
    </div>
  );
}

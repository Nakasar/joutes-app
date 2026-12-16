"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Dices, Loader2, Minus, Plus, RotateCcw, Shuffle, Sparkles, X } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { TE_DEUM_DATA as DATA } from "@/lib/sheets/wizards/te-deum/data";
import {
  autoBonus,
  BONUS_CAP,
  emptyDraft,
  evaluateDraft,
  formatPurse,
  randomStage,
  resolveEntry,
  skillsOfStat,
  statDice,
  statLevel,
  TE_DEUM_STEPS,
  type TeDeumDraft,
  type TeDeumResult,
  type TeDeumStageDraft,
  type TeDeumStep,
} from "@/lib/sheets/wizards/te-deum/engine";
import { CUSTOM_RANK_MAX, customSkillProblem, teDeumSheetValues, TE_DEUM_TEMPLATE_ID } from "@/lib/sheets/wizards/te-deum/sheet";
import type { SkillEntry } from "@/lib/sheets/wizards/te-deum/types";
import { FONTS } from "@/components/characters/sheet-theme";
import { sheetFetch } from "@/components/characters/api";
import { TeDeumScene } from "@/components/characters/wizard/TeDeumScene";

const STORAGE = (userId: string) => `joutes:wizard:te-deum:${userId}`;
/** « simple » : l'assistant en formulaire ; sinon la mise en scène plein écran (par défaut). */
const MODE_STORAGE = "joutes:wizard:te-deum:mode";

/** Les textes du jeu, en police de la fiche Te Deum. */
const SERIF = { fontFamily: "var(--font-sheet-td), Georgia, serif" } as const;
const SMALL_CAPS = { fontFamily: "var(--font-sheet-td-sc), Georgia, serif" } as const;

function loadDraft(userId: string): TeDeumDraft | null {
  try {
    const raw = window.localStorage.getItem(STORAGE(userId));
    const parsed = raw ? (JSON.parse(raw) as TeDeumDraft) : null;
    return parsed && parsed.v === 1 ? { ...emptyDraft(), ...parsed } : null;
  } catch {
    return null;
  }
}

function entryLabel(entry: SkillEntry, sex: "H" | "F"): string {
  if (typeof entry === "string") return entry;
  if ("bySex" in entry) return entry.bySex[sex];
  return `${entry.pick} parmi ${entry.from.join(", ")}`;
}

/**
 * L'assistant de création de Te Deum : identité, origine sociale, trois
 * questionnaires (pouponnière, petits grimauds, roses de la vie), métier, points
 * bonus, puis la fiche officielle remplie. Le brouillon vit dans le navigateur
 * et se recalcule entièrement à chaque choix (`evaluateDraft`).
 */
export function TeDeumWizard({ userId, gameId, charactersHref, campaigns }: { userId: string; gameId: string; charactersHref: string; campaigns: { id: string; name: string }[] }) {
  const t = useTranslations("Characters.wizard");
  const router = useRouter();
  const [draft, setDraft] = useState<TeDeumDraft>(emptyDraft);
  const [loaded, setLoaded] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [step, setStep] = useState<TeDeumStep>("identity");
  const result = useMemo(() => evaluateDraft(draft), [draft]);
  const [simple, setSimple] = useState(false);

  useEffect(() => {
    const saved = loadDraft(userId);
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- le stockage n'existe que dans le navigateur
      setDraft(saved);
      setResumed(true);
      setStep(evaluateDraft(saved).current);
    }
    try {
      setSimple(window.localStorage.getItem(MODE_STORAGE) === "simple");
    } catch {
      // Stockage refusé : la mise en scène reste le mode par défaut.
    }
    setLoaded(true);
  }, [userId]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STORAGE(userId), JSON.stringify(draft));
    } catch {
      // Stockage plein ou refusé : le brouillon reste en mémoire.
    }
  }, [draft, loaded, userId]);

  const reachable = (target: TeDeumStep) => TE_DEUM_STEPS.indexOf(target) <= TE_DEUM_STEPS.indexOf(result.current);
  const go = (target: TeDeumStep) => {
    setStep(target);
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const switchMode = (value: boolean) => {
    setSimple(value);
    try {
      window.localStorage.setItem(MODE_STORAGE, value ? "simple" : "scene");
    } catch {
      // Le choix vaut pour cette visite seulement.
    }
  };
  const nextStep = () => go(TE_DEUM_STEPS[Math.min(TE_DEUM_STEPS.indexOf(step) + 1, TE_DEUM_STEPS.length - 1)]);
  const previousStep = () => go(TE_DEUM_STEPS[Math.max(TE_DEUM_STEPS.indexOf(step) - 1, 0)]);

  function restart() {
    if (!window.confirm(t("identity.restartConfirm"))) return;
    setDraft(emptyDraft());
    setResumed(false);
    go("identity");
  }

  const stageIndex = step === "stage0" ? 0 : step === "stage1" ? 1 : step === "stage2" ? 2 : -1;

  // Rien avant d'avoir lu le brouillon et le mode : le formulaire ne clignote pas avant la scène.
  if (!loaded) return <div className="min-h-[60vh]" />;

  if (!simple) {
    return (
      <div className={FONTS.tedeum}>
        <TeDeumScene
          draft={draft}
          setDraft={setDraft}
          result={result}
          step={step}
          go={go}
          charactersHref={charactersHref}
          onSimple={() => switchMode(true)}
          onRestart={restart}
          resumed={resumed}
          bonus={<BonusStep draft={draft} setDraft={setDraft} result={result} />}
          sheet={<SheetStep draft={draft} setDraft={setDraft} result={result} campaigns={campaigns} gameId={gameId} userId={userId} onCreated={(id) => router.push(`/characters/${id}`)} />}
        />
      </div>
    );
  }

  return (
    <div className={cn("space-y-5", FONTS.tedeum)}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => switchMode(false)}>
            <Sparkles /> {t("scene.staged")}
          </Button>
          <Button variant="ghost" size="sm" onClick={restart}>
            <RotateCcw /> {t("identity.restart")}
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link href={charactersHref}>{t("previous")}</Link>
          </Button>
        </div>
      </div>

      <Stepper step={step} result={result} reachable={reachable} onGo={go} />

      <div className="flex flex-wrap items-start gap-6">
        <section className="min-w-0 flex-[999_1_560px] space-y-4">
          {step === "identity" && <IdentityStep draft={draft} setDraft={setDraft} resumed={resumed} onNext={nextStep} />}
          {step === "origin" && <OriginStep draft={draft} setDraft={setDraft} />}
          {stageIndex >= 0 && <StageStep index={stageIndex} draft={draft} setDraft={setDraft} result={result} />}
          {step === "job" && <JobStep draft={draft} setDraft={setDraft} result={result} />}
          {step === "bonus" && <BonusStep draft={draft} setDraft={setDraft} result={result} />}
          {step === "sheet" && <SheetStep draft={draft} setDraft={setDraft} result={result} campaigns={campaigns} gameId={gameId} userId={userId} onCreated={(id) => router.push(`/characters/${id}`)} />}

          {step !== "identity" && step !== "sheet" && (
            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="outline" onClick={previousStep}>
                {t("previous")}
              </Button>
              <Button onClick={nextStep} disabled={!result.done[step]}>
                {t("next")}
              </Button>
            </div>
          )}
        </section>
        {step !== "identity" && step !== "sheet" && <Summary draft={draft} result={result} />}
      </div>
    </div>
  );
}

type SetDraft = React.Dispatch<React.SetStateAction<TeDeumDraft>>;

function Stepper({ step, result, reachable, onGo }: { step: TeDeumStep; result: TeDeumResult; reachable: (step: TeDeumStep) => boolean; onGo: (step: TeDeumStep) => void }) {
  const t = useTranslations("Characters.wizard.steps");
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-2 border-b pb-3 sm:gap-x-2">
      {TE_DEUM_STEPS.map((item, index) => {
        const done = result.done[item] && item !== step;
        const current = item === step;
        return (
          <li key={item} className="flex items-center gap-2">
            {index > 0 && <span aria-hidden="true" className="hidden h-px w-4 bg-border sm:block" />}
            <button
              type="button"
              disabled={!reachable(item)}
              onClick={() => onGo(item)}
              aria-current={current ? "step" : undefined}
              className={cn("flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm disabled:cursor-not-allowed disabled:opacity-60", current ? "font-semibold" : "text-muted-foreground hover:text-foreground")}
            >
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-xs",
                  done ? "bg-primary text-primary-foreground" : current ? "border-2 border-primary text-primary" : "bg-muted text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3.5" /> : index + 1}
              </span>
              {/* Sur téléphone, seule l'étape en cours garde son nom : les autres restent des pastilles. */}
              <span className={current ? undefined : "sr-only sm:not-sr-only"}>{t(item)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Chip({ on, disabled, title, onClick, children }: { on?: boolean; disabled?: boolean; title?: string; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-sm transition-colors",
        on ? "border-primary bg-primary/10 font-semibold text-primary" : disabled ? "cursor-not-allowed border-dashed text-muted-foreground" : "hover:bg-muted/60",
      )}
    >
      {children}
    </button>
  );
}

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-xl border bg-card p-4", className)}>{children}</div>;
}

function IdentityStep({ draft, setDraft, resumed, onNext }: { draft: TeDeumDraft; setDraft: SetDraft; resumed: boolean; onNext: () => void }) {
  const t = useTranslations("Characters.wizard.identity");
  const steps = useTranslations("Characters.wizard.steps");
  return (
    <Panel className="space-y-4 border-primary/60">
      <h2 className="text-lg font-semibold">{t("heading")}</h2>
      <p className="text-sm leading-relaxed text-muted-foreground">{t("intro")}</p>
      {resumed && <p className="rounded-lg bg-primary/10 px-3 py-2 text-sm">{t("resume")}</p>}
      <ol className="divide-y text-sm">
        {TE_DEUM_STEPS.map((item, index) => (
          <li key={item} className="flex items-center gap-2 py-1.5">
            <span className="flex size-5 items-center justify-center rounded-full bg-muted text-xs">{index + 1}</span>
            {steps(item)}
          </li>
        ))}
      </ol>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm font-medium">
          {t("name")}
          <Input value={draft.name} maxLength={120} onChange={(event) => setDraft((value) => ({ ...value, name: event.target.value }))} />
        </label>
        <fieldset className="space-y-1.5">
          <legend className="pb-1.5 text-sm font-medium">{t("sex")}</legend>
          <div className="flex gap-2">
            {(["H", "F"] as const).map((sex) => (
              <Button
                key={sex}
                type="button"
                variant={draft.sex === sex ? "default" : "outline"}
                className="flex-1"
                aria-pressed={draft.sex === sex}
                onClick={() => setDraft((value) => (value.sex === sex ? value : { ...value, sex, stages: value.stages.slice(0, 1).map((stage) => ({ ...stage })), job: undefined, jobPicks: {}, bonus: {} }))}
              >
                {sex === "H" ? t("male") : t("female")}
              </Button>
            ))}
          </div>
        </fieldset>
      </div>
      <label className="flex items-start gap-2 text-sm text-muted-foreground">
        <input type="checkbox" className="mt-1" checked={draft.restricted} onChange={(event) => setDraft((value) => ({ ...value, restricted: event.target.checked }))} />
        {t("restricted")}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={onNext} disabled={!draft.name.trim()}>
          {t("start")}
        </Button>
        <span className="text-xs text-muted-foreground">{t("saved")}</span>
      </div>
    </Panel>
  );
}

function OriginStep({ draft, setDraft }: { draft: TeDeumDraft; setDraft: SetDraft }) {
  const t = useTranslations("Characters.wizard.origin");
  return (
    <>
      <div>
        <h2 className="text-xl font-semibold">{t("heading")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("intro", { count: DATA.commonSkills.length })}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {DATA.origins.map((origin) => {
          const on = draft.origin === origin.id;
          return (
            <button
              key={origin.id}
              type="button"
              aria-pressed={on}
              onClick={() => setDraft((value) => (value.origin === origin.id ? value : { ...value, origin: origin.id, stages: [], job: undefined, jobPicks: {}, bonus: {} }))}
              className={cn("flex flex-col gap-1 rounded-xl border bg-card p-3.5 text-left", on ? "border-2 border-primary bg-primary/5" : "hover:bg-muted/40")}
            >
              <span className="flex w-full items-baseline gap-2 font-semibold">
                {origin.name}
                {on && <Check className="ml-auto size-4 text-primary" />}
              </span>
              <span className="text-sm">{t("bonus", { stats: origin.stats.join(", ") })}</span>
              <span className="text-sm text-muted-foreground">{t("purse", { purse: formatPurse(origin.purse) })}</span>
              <span className="text-xs text-muted-foreground">{t("paths", { paths: origin.paths[0].join(", ") })}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Choisir `count` compétences parmi une liste (compétences « au choix »). */
function PickSkills({ from, count, picked, cap, skills, onChange }: { from: string[]; count: number; picked: string[]; cap?: number | null; skills: Record<string, number>; onChange: (picks: string[]) => void }) {
  const t = useTranslations("Characters.wizard.stage");
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">{t("pickSkills", { count })}</p>
      <div className="flex flex-wrap gap-1.5">
        {from.map((name) => {
          const on = picked.includes(name);
          const full = cap != null && (skills[name] ?? 0) >= cap && !on;
          return (
            <Chip
              key={name}
              on={on}
              disabled={full}
              title={full ? t("cap", { cap: cap! }) : undefined}
              onClick={() => onChange(on ? picked.filter((item) => item !== name) : count === 1 ? [name] : [...picked, name].slice(-count))}
            >
              {name}
            </Chip>
          );
        })}
      </div>
    </div>
  );
}

function StageStep({ index, draft, setDraft, result }: { index: number; draft: TeDeumDraft; setDraft: SetDraft; result: TeDeumResult }) {
  const t = useTranslations("Characters.wizard.stage");
  const stage = DATA.stages[index];
  const view = result.stages[index];
  const stageDraft = draft.stages[index];
  const [showIntro, setShowIntro] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const questionnaire = view.questionnaire;
  // Les rangs juste avant chaque question : ceux de la fin de l'âge précédent ne suffisent pas pour les plafonds.
  const skillsNow = result.beforeBonus;

  const update = (change: (stage: TeDeumStageDraft) => TeDeumStageDraft) =>
    setDraft((value) => {
      const current = value.stages[index];
      if (!current) return value;
      const stages = [...value.stages];
      stages[index] = change(current);
      return { ...value, stages };
    });

  const choosePath = (path: string) =>
    setDraft((value) => {
      if (value.stages[index]?.path === path) return value;
      return { ...value, stages: [...value.stages.slice(0, index), { path, stats: [], picks: {}, answers: [] }], job: undefined, jobPicks: {}, bonus: {} };
    });

  const firstOpen = view.answered.findIndex((answered) => !answered);
  const active = editing ?? (firstOpen >= 0 ? firstOpen : null);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{stage.ages}</p>
          <h2 className="text-xl font-semibold">{stage.title}</h2>
        </div>
        <Button variant="outline" size="sm" disabled={!view.paths.some((item) => item.open)} onClick={() => setDraft((value) => ({ ...randomStage(value, index), job: undefined, jobPicks: {}, bonus: {} }))}>
          <Shuffle /> {t("random")}
        </Button>
      </div>

      <div className="rounded-xl border bg-[#faf8f2] p-4 text-[#1c1a17] dark:bg-[#1f1d19] dark:text-[#efe9dc]">
        <button type="button" className="text-sm underline-offset-2 hover:underline" style={SMALL_CAPS} onClick={() => setShowIntro((value) => !value)}>
          {showIntro ? t("hideIntro") : t("readIntro")}
        </button>
        {showIntro && (
          <p className="mt-2 text-[17px] leading-relaxed whitespace-pre-line" style={SERIF}>
            {stage.intro}
          </p>
        )}
      </div>

      <Panel className="space-y-2">
        <p className="font-medium">{t("path")}</p>
        <div className="flex flex-wrap gap-2">
          {view.paths.map((item) => (
            <Chip key={item.path} on={stageDraft?.path === item.path} disabled={!item.open} title={item.open ? undefined : t("closed")} onClick={() => choosePath(item.path)}>
              {item.path}
            </Chip>
          ))}
        </div>
        {!questionnaire && <p className="text-sm text-muted-foreground">{t("choosePath")}</p>}
      </Panel>

      {questionnaire && stageDraft && (
        <>
          {questionnaire.description && (
            <article className="rounded-xl border bg-[#faf8f2] p-4 text-[17px] leading-relaxed text-[#1c1a17] dark:bg-[#1f1d19] dark:text-[#efe9dc]" style={SERIF}>
              <p className="mb-1 text-sm opacity-70" style={SMALL_CAPS}>
                {stageDraft.path}
              </p>
              {questionnaire.description}
            </article>
          )}

          <Panel className="space-y-4">
            <div>
              <p className="mb-2 font-medium">
                {t("stats")} <span className="font-normal text-muted-foreground">({t("statsHint")})</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {questionnaire.stats.map((stat) => {
                  const on = stageDraft.stats.includes(stat);
                  return (
                    <Chip key={stat} on={on} onClick={() => update((value) => ({ ...value, stats: on ? value.stats.filter((item) => item !== stat) : [...value.stats, stat].slice(-2) }))}>
                      {stat} {result.stats[stat]}
                    </Chip>
                  );
                })}
              </div>
            </div>
            <div className="space-y-2">
              <p className="font-medium">{t("acquired")}</p>
              <div className="flex flex-wrap gap-2">
                {questionnaire.skills.map((entry, position) =>
                  typeof entry === "object" && "pick" in entry ? null : (
                    <span key={position} className="rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-primary">
                      +1 {entryLabel(entry, draft.sex)}
                    </span>
                  ),
                )}
              </div>
              {questionnaire.skills.map((entry, position) =>
                typeof entry === "object" && "pick" in entry ? (
                  <PickSkills
                    key={position}
                    from={entry.from}
                    count={entry.pick}
                    picked={stageDraft.picks[String(position)] ?? []}
                    skills={skillsNow}
                    onChange={(picks) => update((value) => ({ ...value, picks: { ...value.picks, [String(position)]: picks } }))}
                  />
                ) : null,
              )}
            </div>
          </Panel>

          <div className="overflow-hidden rounded-xl border bg-card">
            <p className="px-4 py-3 font-medium">
              {t("questions", { count: questionnaire.questions.length })} <span className="font-normal text-muted-foreground">· {t("answered", { count: view.answered.filter(Boolean).length })}</span>
            </p>
            <ol>
              {questionnaire.questions.map((question, position) => {
                const answer = stageDraft.answers[position];
                const answered = view.answered[position];
                const open = active === position;
                if (!open && answered && answer) {
                  const option = question.options[answer.option];
                  const gained = resolveEntry(option.skill, draft.sex, answer.picks) ?? [];
                  return (
                    <li key={position} className="flex flex-wrap items-baseline gap-3 border-t px-4 py-3">
                      <Check className="size-4 shrink-0 self-center text-primary" />
                      <span className="min-w-0 flex-[1_1_260px]">
                        <span className="text-xs text-muted-foreground">
                          {position + 1}. {question.text}
                        </span>
                        <br />
                        <span style={SERIF} className="text-[16px]">
                          {option.text}
                        </span>
                      </span>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">+1 {gained.join(", ")}</span>
                      <button type="button" className="text-sm text-primary hover:underline" onClick={() => setEditing(position)}>
                        {t("change")}
                      </button>
                    </li>
                  );
                }
                if (!open) {
                  return (
                    <li key={position} className="border-t px-4 py-3 text-sm text-muted-foreground">
                      <button type="button" className="text-left hover:text-foreground" onClick={() => setEditing(position)}>
                        {position + 1}. {question.text}
                      </button>
                    </li>
                  );
                }
                const chosen = answer ? question.options[answer.option] : undefined;
                return (
                  <li key={position} className="space-y-3 border-t bg-muted/20 px-4 py-4">
                    <p className="font-semibold">
                      <span className="font-normal text-muted-foreground">{position + 1}.</span> {question.text}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {question.options.map((option, optionIndex) => {
                        const check = view.checks[position]?.[optionIndex];
                        const on = answer?.option === optionIndex;
                        return (
                          <button
                            key={optionIndex}
                            type="button"
                            disabled={!check?.allowed}
                            title={check?.allowed ? undefined : t("cap", { cap: stage.cap ?? 4 })}
                            onClick={() => {
                              update((value) => {
                                const answers = [...value.answers];
                                answers[position] = { option: optionIndex };
                                return { ...value, answers };
                              });
                              if (typeof option.skill === "string" || "bySex" in option.skill) setEditing(null);
                            }}
                            className={cn(
                              "flex flex-col gap-1 rounded-lg border bg-card px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50",
                              on ? "border-2 border-primary bg-primary/5" : "hover:bg-muted/40",
                            )}
                          >
                            <span style={SERIF} className="text-[16px] leading-snug">
                              {option.text}
                            </span>
                            <span className="text-xs font-semibold text-primary">+1 {entryLabel(option.skill, draft.sex)}</span>
                          </button>
                        );
                      })}
                    </div>
                    {chosen && typeof chosen.skill === "object" && "pick" in chosen.skill && (
                      <PickSkills
                        from={chosen.skill.from}
                        count={chosen.skill.pick}
                        cap={stage.cap}
                        picked={answer?.picks ?? []}
                        skills={skillsNow}
                        onChange={(picks) => {
                          update((value) => {
                            const answers = [...value.answers];
                            answers[position] = { option: answer!.option, picks };
                            return { ...value, answers };
                          });
                          if (picks.length === (chosen.skill as { pick: number }).pick) setEditing(null);
                        }}
                      />
                    )}
                    {stage.cap !== null && <p className="text-xs text-muted-foreground">{t("capNote", { cap: stage.cap })}</p>}
                  </li>
                );
              })}
            </ol>
          </div>
        </>
      )}
    </>
  );
}

function JobStep({ draft, setDraft, result }: { draft: TeDeumDraft; setDraft: SetDraft; result: TeDeumResult }) {
  const t = useTranslations("Characters.wizard.job");
  const [query, setQuery] = useState("");
  const base = result.origin?.purse ?? 0;
  const needle = query.trim().toLowerCase();
  const matches = (job: string) =>
    !needle || job.toLowerCase().includes(needle) || DATA.jobs[job].skills.some((entry) => entryLabel(entry, draft.sex).toLowerCase().includes(needle));
  const open = result.jobs.filter((item) => item.open && matches(item.job));
  const closed = result.jobs.filter((item) => !item.open);
  const job = draft.job ? DATA.jobs[draft.job] : undefined;
  return (
    <>
      <div>
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("ages")}</p>
        <h2 className="text-xl font-semibold">{t("heading")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <Input placeholder={t("search")} value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        {open.map(({ job: name }) => {
          const info = DATA.jobs[name];
          const on = draft.job === name;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={on}
              onClick={() => setDraft((value) => (value.job === name ? value : { ...value, job: name, jobPicks: {}, bonus: {} }))}
              className={cn("flex flex-col gap-1 rounded-xl border bg-card p-3.5 text-left", on ? "border-2 border-primary bg-primary/5" : "hover:bg-muted/40")}
            >
              <span className="flex w-full items-baseline gap-2 font-semibold">
                {name}
                {on && <Check className="ml-auto size-4 text-primary" />}
              </span>
              <span className="text-sm">{t("bonus", { stats: info.stats.join(", ") })}</span>
              <span className="text-xs leading-relaxed text-muted-foreground">{info.skills.map((entry) => entryLabel(entry, draft.sex)).join(", ")}</span>
              <span className="text-sm font-semibold text-primary">{t("purse", { purse: formatPurse(Math.floor((base * info.purseFactor[0]) / info.purseFactor[1])) })}</span>
              {info.fanAddition && <span className="text-xs text-muted-foreground italic">{t("fan")}</span>}
            </button>
          );
        })}
      </div>
      {closed.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t(draft.sex === "F" ? "closed" : "closedF", { count: closed.length })} : {closed.map((item) => item.job).join(", ")}
        </p>
      )}
      {job && (
        <div className="space-y-3">
          {job.skills.map((entry, position) =>
            typeof entry === "object" && "pick" in entry ? (
              <Panel key={position}>
                <PickSkills
                  from={entry.from}
                  count={entry.pick}
                  picked={draft.jobPicks[String(position)] ?? []}
                  skills={result.beforeBonus}
                  onChange={(picks) => setDraft((value) => ({ ...value, jobPicks: { ...value.jobPicks, [String(position)]: picks }, bonus: {} }))}
                />
              </Panel>
            ) : null,
          )}
        </div>
      )}
    </>
  );
}

function BonusStep({ draft, setDraft, result }: { draft: TeDeumDraft; setDraft: SetDraft; result: TeDeumResult }) {
  const t = useTranslations("Characters.wizard.bonus");
  const left = Object.values(result.bonusPools).reduce((sum, pool) => sum + pool.points - pool.used, 0);
  const setPoints = (name: string, delta: number) =>
    setDraft((value) => {
      const bonus = { ...value.bonus, [name]: Math.max(0, (value.bonus[name] ?? 0) + delta) };
      if (!bonus[name]) delete bonus[name];
      return { ...value, bonus };
    });
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("heading")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("intro")} <strong className="text-foreground">{t("left", { count: left })}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={() => setDraft((value) => ({ ...value, bonus: {} }))}>
            {t("reset")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDraft((value) => ({ ...value, bonus: autoBonus(value) }))}>
            <Dices /> {t("auto")}
          </Button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {DATA.stats.map((stat) => {
          const pool = result.bonusPools[stat];
          const all = skillsOfStat(stat);
          const shown = all.filter((name) => (result.beforeBonus[name] ?? 0) > 0 || draft.bonus[name]);
          shown.sort((a, b) => (result.skills[b] ?? 0) - (result.skills[a] ?? 0) || a.localeCompare(b, "fr"));
          const others = all.filter((name) => !shown.includes(name));
          const full = pool.used >= pool.points;
          return (
            <Panel key={stat} className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="font-semibold">
                  {stat} {result.stats[stat]}
                </h3>
                <span className={cn("ml-auto text-sm font-semibold", full ? "text-primary" : "text-amber-700 dark:text-amber-400")}>
                  {full ? t("placed", { used: pool.used, points: pool.points }) : t("toPlace", { count: pool.points - pool.used })}
                </span>
              </div>
              <ul className="space-y-1 text-sm">
                {shown.map((name) => {
                  const added = result.skills[name] - (result.beforeBonus[name] ?? 0);
                  const rank = result.skills[name] ?? 0;
                  return (
                    <li key={name} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1">{name}</span>
                      <Button variant="outline" size="icon-sm" aria-label={t("remove", { skill: name })} disabled={!draft.bonus[name]} onClick={() => setPoints(name, -1)}>
                        <Minus />
                      </Button>
                      <span className="w-16 text-center">
                        <strong>{rank}</strong>
                        {added > 0 && <span className="text-xs text-primary"> (+{added})</span>}
                        {rank >= BONUS_CAP && <span className="text-xs text-muted-foreground"> {t("max")}</span>}
                      </span>
                      <Button variant="outline" size="icon-sm" aria-label={t("addPoint", { skill: name })} disabled={full || rank >= BONUS_CAP} onClick={() => setPoints(name, 1)}>
                        <Plus />
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {others.length > 0 && !full && (
                <select
                  aria-label={t("add", { stat })}
                  className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                  value=""
                  onChange={(event) => event.target.value && setPoints(event.target.value, 1)}
                >
                  <option value="">+ {t("add", { stat })}</option>
                  {others.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </Panel>
          );
        })}
      </div>
    </>
  );
}

/** Les compétences d'un personnage, par caractéristique, des meilleures aux moins bonnes. */
function skillsByStat(result: TeDeumResult) {
  return DATA.stats.map((stat) => ({
    stat,
    skills: Object.entries(result.skills)
      .filter(([name, rank]) => rank > 0 && DATA.skills[name]?.stat === stat)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr")),
  }));
}

function Summary({ draft, result }: { draft: TeDeumDraft; result: TeDeumResult }) {
  const t = useTranslations("Characters.wizard.summary");
  const sexLabel = useTranslations("Characters.wizard.identity")(draft.sex === "H" ? "male" : "female");
  const skills = Object.entries(result.skills).filter(([, rank]) => rank > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
  const shown = skills.filter(([, rank]) => rank >= 2);
  return (
    <aside className="w-full flex-[1_1_280px] self-start rounded-sm border border-[#2a2723] bg-[#faf8f2] p-4 text-[#1c1a17] shadow-[0_0_0_3px_#faf8f2,0_0_0_4px_#2a2723] md:max-w-[340px]" style={SERIF}>
      <p className="text-xs opacity-70" style={SMALL_CAPS}>
        {t("title")}
      </p>
      <h2 className="text-2xl font-semibold">{draft.name.trim() || t("unnamed")}</h2>
      <p className="mb-2 italic opacity-80">{[sexLabel, result.origin?.name, draft.job].filter(Boolean).join(" · ")}</p>
      <dl>
        {DATA.stats.map((stat) => {
          const value = result.stats[stat];
          const [plus, minus] = statDice(value);
          return (
            <div key={stat} className="flex items-baseline gap-2 border-b border-dotted border-[#cfc8b6] py-1">
              <dt className="w-24 text-[15px]" style={SMALL_CAPS}>
                {stat}
              </dt>
              <dd className="w-4 font-semibold">{value}</dd>
              <dd className="flex-1 italic opacity-80">{statLevel(stat, value)}</dd>
              <dd className="font-mono text-[11px] opacity-80">
                {plus} / {minus}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-3 text-sm" style={SMALL_CAPS}>
        {t("skills")}
      </p>
      <p className="text-[15px] leading-snug">
        {shown.map(([name, rank]) => `${name} ${rank}`).join(" · ")}
        {skills.length > shown.length && <span className="opacity-70">{`${shown.length ? " · " : ""}${t("others", { count: skills.length - shown.length })}`}</span>}
      </p>
      {result.purse !== null && (
        <>
          <p className="mt-3 text-sm" style={SMALL_CAPS}>
            {t("purse")}
          </p>
          <p className="text-[15px]">{formatPurse(result.purse)}</p>
        </>
      )}
    </aside>
  );
}

function SheetStep({
  draft,
  setDraft,
  result,
  campaigns,
  gameId,
  userId,
  onCreated,
}: {
  draft: TeDeumDraft;
  setDraft: SetDraft;
  result: TeDeumResult;
  campaigns: { id: string; name: string }[]; gameId: string; userId: string; onCreated: (id: string) => void }) {
  const t = useTranslations("Characters.wizard.sheet");
  const sexLabel = useTranslations("Characters.wizard.identity")(draft.sex === "H" ? "male" : "female");
  const [campaignId, setCampaignId] = useState("");
  const [busy, setBusy] = useState(false);
  const skillCount = Object.values(result.skills).filter((rank) => rank > 0).length;
  const stages = new Map<string, string[]>();
  for (const entry of result.journal) {
    if (!entry.question) continue;
    stages.set(entry.stage, [...(stages.get(entry.stage) ?? []), entry.answer]);
  }

  async function create() {
    setBusy(true);
    try {
      const { name, values } = teDeumSheetValues(draft, result);
      const { id } = await sheetFetch<{ id: string }>("/api/characters", {
        method: "POST",
        json: { templateId: TE_DEUM_TEMPLATE_ID, gameId, name, values, ...(campaignId ? { campaignId } : {}) },
      });
      window.localStorage.removeItem(STORAGE(userId));
      toast.success(t("created"));
      onCreated(id);
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-6">
      <article className="min-w-0 flex-[999_1_520px] rounded-sm border border-[#2a2723] bg-[#faf8f2] p-6 text-[#1c1a17] shadow-[0_0_0_4px_#faf8f2,0_0_0_5px_#2a2723]" style={SERIF}>
        <p className="text-sm opacity-70" style={SMALL_CAPS}>
          Te Deum pour un Massacre
        </p>
        <h2 className="text-3xl font-semibold">{draft.name}</h2>
        <p className="mb-3 text-lg italic">{[sexLabel, result.origin?.name, draft.job].filter(Boolean).join(", ")}</p>
        {skillsByStat(result).map(({ stat, skills }) => {
          const value = result.stats[stat];
          const [plus, minus] = statDice(value);
          return (
            <div key={stat} className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[#d6d0c2] py-2">
              <div className="w-40">
                <span className="text-[17px]" style={SMALL_CAPS}>
                  {stat} {value}
                </span>
                <br />
                <span className="italic opacity-80">{statLevel(stat, value)}</span> <span className="font-mono text-[11px] opacity-80">{plus} / {minus}</span>
              </div>
              <p className="min-w-0 flex-[1_1_280px] text-[15px] leading-snug">
                {[...skills.map(([name, rank]) => `${name} ${rank}`), ...(draft.custom ?? []).filter((item) => item.stat === stat && item.name.trim()).map((item) => `${item.name.trim()} ${item.rank}`)].join(" · ")}
              </p>
            </div>
          );
        })}
        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          <section>
            <h3 className="mb-1 text-lg" style={SMALL_CAPS}>
              {t("trousseau")}
            </h3>
            <ul className="list-disc space-y-0.5 pl-5 text-[15px]">
              {result.trousseau.map((item) => (
                <li key={item.skill}>{item.item.charAt(0).toUpperCase() + item.item.slice(1)}</li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className="mb-1 text-lg" style={SMALL_CAPS}>
              {t("journal")}
            </h3>
            <div className="space-y-1 text-[15px] leading-snug">
              {result.stages.map((stage, index) =>
                stage.path ? (
                  <p key={index}>
                    <em>{DATA.stages[index].title} :</em> {stage.path}
                  </p>
                ) : null,
              )}
              {result.purse !== null && (
                <p>
                  <em>{t("purse")} :</em> {formatPurse(result.purse)}
                </p>
              )}
            </div>
          </section>
        </div>
      </article>
      <aside className="w-full flex-[1_1_300px] space-y-4 md:max-w-[380px]">
        <Panel className="space-y-2 text-sm">
          <h3 className="font-semibold">{t("mapping")}</h3>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>{t("mapIdentity")}</li>
            <li>{t("mapStats")}</li>
            <li>{t("mapSkills", { count: skillCount })}</li>
            {result.purse !== null && <li>{t("mapPurse", { purse: formatPurse(result.purse) })}</li>}
            {result.trousseau.length > 0 && <li>{t("mapTrousseau")}</li>}
            <li>{t("mapJournal")}</li>
          </ul>
          <p className="text-xs text-muted-foreground">{t("untouched")}</p>
        </Panel>
        <CustomSkills draft={draft} setDraft={setDraft} />
        <Panel className="space-y-3">
          {campaigns.length > 0 && (
            <label className="block space-y-1.5 text-sm font-medium">
              {t("campaign")}
              <select className="w-full rounded-md border bg-background px-2 py-2 font-normal" value={campaignId} onChange={(event) => setCampaignId(event.target.value)}>
                <option value="">{t("noCampaign")}</option>
                {campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button className="w-full" onClick={create} disabled={busy || !result.done.sheet}>
            {busy && <Loader2 className="animate-spin" />}
            {t("create", { name: draft.name.trim() })}
          </Button>
        </Panel>
      </aside>
    </div>
  );
}

/** Les compétences personnelles : hors du livre, ajoutées à la main avant de créer la fiche. */
function CustomSkills({ draft, setDraft }: { draft: TeDeumDraft; setDraft: SetDraft }) {
  const t = useTranslations("Characters.wizard.sheet");
  const custom = draft.custom ?? [];
  const [name, setName] = useState("");
  const [stat, setStat] = useState<string>(DATA.stats[0]);
  const [rank, setRank] = useState(1);
  const problem = name.trim() ? customSkillProblem(name, custom) : null;
  const clamp = (value: number) => Math.min(CUSTOM_RANK_MAX, Math.max(1, Math.round(value) || 1));
  const change = (position: number, patch: Partial<{ stat: string; rank: number }>) =>
    setDraft((value) => ({ ...value, custom: (value.custom ?? []).map((item, k) => (k === position ? { ...item, ...patch } : item)) }));
  function add() {
    if (customSkillProblem(name, custom)) return;
    setDraft((value) => ({ ...value, custom: [...(value.custom ?? []), { name: name.trim(), stat, rank: clamp(rank) }] }));
    setName("");
    setRank(1);
  }
  return (
    <Panel className="space-y-3 text-sm">
      <div>
        <h3 className="font-semibold">{t("customTitle")}</h3>
        <p className="text-xs text-muted-foreground">{t("customHint")}</p>
      </div>
      {custom.length > 0 && (
        <ul className="space-y-2">
          {custom.map((item, position) => (
            <li key={`${item.name}-${position}`} className="flex flex-wrap items-center gap-2 border-t pt-2 first:border-t-0 first:pt-0">
              <span className="w-full font-medium break-words">{item.name}</span>
              <select
                aria-label={t("customStat")}
                className="flex-1 rounded-md border bg-background px-1.5 py-1"
                value={item.stat}
                onChange={(event) => change(position, { stat: event.target.value })}
              >
                {DATA.stats.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
              <Input
                aria-label={t("customRank")}
                type="number"
                min={1}
                max={CUSTOM_RANK_MAX}
                className="h-8 w-16"
                value={item.rank}
                onChange={(event) => change(position, { rank: clamp(Number(event.target.value)) })}
              />
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={t("customRemove", { name: item.name })}
                onClick={() => setDraft((value) => ({ ...value, custom: (value.custom ?? []).filter((_, k) => k !== position) }))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Input placeholder={t("customName")} aria-label={t("customName")} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} aria-invalid={!!problem} />
        {problem && <p className="text-xs text-destructive">{t(problem === "known" ? "customKnown" : "customDuplicate")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t("customStat")} className="flex-1 rounded-md border bg-background px-2 py-1.5" value={stat} onChange={(event) => setStat(event.target.value)}>
            {DATA.stats.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
          <Input aria-label={t("customRank")} type="number" min={1} max={CUSTOM_RANK_MAX} className="h-9 w-16" value={rank} onChange={(event) => setRank(clamp(Number(event.target.value)))} />
          <Button type="submit" variant="outline" size="sm" disabled={!name.trim() || !!problem}>
            <Plus /> {t("customAdd")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

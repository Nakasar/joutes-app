"use client";

import { createContext, useContext } from "react";
import { useTranslations } from "next-intl";
import { DateTime } from "luxon";
import { toast } from "sonner";
import { Minus, Plus, Sparkles, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { skillRows, type ComputedSheet, type SheetValues } from "@/lib/sheets/compute";
import { gracePlan, lastSpend, pools, skillRaise, spendOnGrace, spendOnSkill, spendOnStat, statRaise, undoLastSpend, type Raise } from "@/lib/sheets/experience";
import type { SheetOp } from "@/lib/sheets/ops";
import type { ExperienceRules, FieldOf } from "@/lib/sheets/template";

/** Le mode expérience en cours : les règles du modèle et de quoi dépenser. */
export type ExperienceState = { rules: ExperienceRules; computed: ComputedSheet; values: SheetValues; onOps: (ops: SheetOp[]) => boolean | void };

/** Applique le lot et dit s'il est passé (un lot refusé affiche déjà son erreur). */
const run = (state: ExperienceState, ops: SheetOp[]) => state.onOps(ops) !== false;

export const ExperienceContext = createContext<ExperienceState | null>(null);
export const useExperience = () => useContext(ExperienceContext);

const today = () => DateTime.now().toFormat("dd/LL/yyyy");

function poolLabel(state: ExperienceState, pool: string): string {
  const stat = Object.entries(state.rules.pools).find(([, key]) => key === pool)?.[0];
  return (stat && state.computed.fields.get(stat)?.label) || pool;
}

/** Le bouton qui dépense : la valeur à atteindre et son prix, grisé faute d'expérience. */
function RaiseButton({ raise, label, onSpend, compact }: { raise: Raise | null; label: string; onSpend: () => void; compact?: boolean }) {
  const t = useTranslations("Characters.sheet.xp");
  const state = useExperience()!;
  if (!raise) return <span className="text-[11px] text-muted-foreground">{t("max")}</span>;
  const pool = poolLabel(state, raise.pool);
  const title = raise.affordable
    ? t("raiseTitle", { label, from: raise.from, to: raise.to, cost: raise.cost, pool, available: raise.available })
    : t("short", { cost: raise.cost, pool, available: raise.available });
  // Faute d'expérience, le bouton reste atteignable au clavier (aria-disabled) et dit ce qui manque.
  return (
    <Button
      type="button"
      variant={raise.affordable ? "outline" : "ghost"}
      size="sm"
      aria-disabled={!raise.affordable}
      title={title}
      aria-label={title}
      onClick={() => {
        if (raise.affordable) onSpend();
        else toast.info(title);
      }}
      className={cn("sheet-xp-raise gap-1 tabular-nums", compact ? "h-6 px-1.5 text-[11px]" : "h-7 px-2 text-xs", !raise.affordable && "cursor-not-allowed opacity-50")}
    >
      <Plus className="size-3" /> {t("raise", { to: raise.to, cost: raise.cost })}
    </Button>
  );
}

/** En mode expérience, la caractéristique se monte en payant. */
export function StatRaise({ field, value }: { field: FieldOf<"stat">; value: number }) {
  const t = useTranslations("Characters.sheet.xp");
  const state = useExperience()!;
  const raise = statRaise(state.rules, field, value, state.values);
  return (
    <RaiseButton
      raise={raise}
      label={field.label}
      onSpend={() => {
        if (!raise) return;
        const what = `${field.label} ${raise.from} → ${raise.to}`;
        if (run(state, spendOnStat(state.rules, field.key, raise, state.values, { what, pool: poolLabel(state, raise.pool), when: today() }))) toast.success(t("spent", { what, cost: raise.cost }));
      }}
    />
  );
}

/** En mode expérience, une compétence se monte en payant son score à atteindre ; une compétence de base suit sa caractéristique. */
export function SkillRaise({ skills, rowKey, label }: { skills: FieldOf<"skills">; rowKey: string; label: string }) {
  const t = useTranslations("Characters.sheet.xp");
  const state = useExperience();
  if (!state || state.rules.skills !== skills.key) return null;
  if (skills.rows.find((row) => row.key === rowKey)?.formula) return null;
  const raise = skillRaise(state.rules, skills, rowKey, state.computed, state.values);
  // Faute d'expérience, rien : une colonne de boutons grisés noierait la liste.
  if (!raise?.affordable) return null;
  return (
    <RaiseButton
      compact
      raise={raise}
      label={label}
      onSpend={() => {
        if (!raise) return;
        const what = `${label} ${raise.from} → ${raise.to}`;
        if (run(state, spendOnSkill(state.rules, skills.key, rowKey, raise, state.values, { what, pool: poolLabel(state, raise.pool), when: today() }))) toast.success(t("spent", { what, cost: raise.cost }));
      }}
    />
  );
}

/** Le panneau du mode : l'expérience de chaque caractéristique, les Grâces, l'annulation. */
export function ExperiencePanel() {
  const t = useTranslations("Characters.sheet.xp");
  const state = useExperience()!;
  const { rules, values, onOps } = state;
  const plan = gracePlan(rules, values);
  const last = lastSpend(rules, values);
  return (
    <section className="sheet-xp-panel mb-4 rounded-xl border-2 border-primary/40 bg-card p-3 sm:p-4" aria-label={t("mode")}>
      <p className="mb-3 text-sm text-muted-foreground">{t("intro")}</p>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("pools")}</h3>
      <ul className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {pools(rules, values).map(({ stat, pool, amount }) => {
          const label = state.computed.fields.get(stat)?.label ?? stat;
          return (
            <li key={pool} className="flex flex-col gap-0.5 rounded-lg border bg-background/60 px-2 py-1.5">
              <span className="min-w-0 truncate text-sm">{label}</span>
              <span className="flex flex-wrap items-center">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("loss", { stat: label })} disabled={amount <= 0} onClick={() => onOps([{ op: "inc", key: pool, by: -1 }])}>
                  <Minus />
                </Button>
                <span className="min-w-6 text-center font-semibold tabular-nums">{amount}</span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("gain", { stat: label })} onClick={() => onOps([{ op: "inc", key: pool, by: 1 }])}>
                  <Plus />
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {plan && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!plan.affordable}
            title={plan.affordable ? t("graceHelp", { from: plan.take.map((part) => `${poolLabel(state, part.pool)} ${part.amount}`).join(", ") }) : t("graceShort", { cost: plan.cost })}
            onClick={() => {
              const what = t("graceWhat", { n: plan.count + 1 });
              if (run(state, spendOnGrace(rules, plan, values, { what, pool: (pool) => poolLabel(state, pool), when: today() }))) toast.success(t("spent", { what, cost: plan.cost }));
            }}
          >
            <Sparkles /> {t("grace", { cost: plan.cost })}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!last}
          onClick={() => {
            const rowExists = (skillsKey: string, rowKey: string) => {
              const field = state.computed.fields.get(skillsKey);
              return field?.type === "skills" && skillRows(field, values[skillsKey]).some((row) => row.key === rowKey);
            };
            if (run(state, undoLastSpend(rules, values, rowExists))) toast.success(t("undone"));
          }}
        >
          <Undo2 /> {last ? t("undo", { what: String(last[0].quoi ?? "") }) : t("nothing")}
        </Button>
      </div>
      {plan?.affordable && (
        <p className="mt-1 text-xs text-muted-foreground">{t("graceHelp", { from: plan.take.map((part) => `${poolLabel(state, part.pool)} ${part.amount}`).join(", ") })}</p>
      )}
    </section>
  );
}

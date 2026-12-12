import type { PlayInfo } from "@/lib/library/model";

type Translate = (key: string, values?: Record<string, string | number>) => string;

type Range = { kind: "one"; value: number } | { kind: "range"; min: number; max: number };

function range(min?: number, max?: number): Range | null {
  if (min && max && min !== max) return { kind: "range", min, max };
  const value = min ?? max;
  return value ? { kind: "one", value } : null;
}

/**
 * Les repères de table d'un scénario (joueurs, séances, durée), en phrases
 * courtes. `t` est le traducteur du namespace `Library`.
 */
export function playFacts(play: PlayInfo | undefined, t: Translate): { players?: string; sessions?: string; hours?: string } {
  if (!play) return {};
  const format = (value: Range | null, one: string, many: string, oneKey: "count" | "min") =>
    value === null
      ? undefined
      : value.kind === "one"
        ? t(one, { [oneKey]: value.value })
        : t(many, { min: value.min, max: value.max });

  const players = format(range(play.playersMin, play.playersMax), "card.playersOne", "card.players", "count");
  const sessions = format(range(play.sessionsMin, play.sessionsMax), "card.sessions", "card.sessionsRange", "count");
  const hours = format(range(play.hoursMin, play.hoursMax), "card.hours", "card.hoursRange", "min");
  return {
    ...(players ? { players } : {}),
    ...(sessions ? { sessions } : {}),
    ...(hours ? { hours } : {}),
  };
}

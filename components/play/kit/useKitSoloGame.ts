"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  tellKitEvents,
  writeKitSave,
  type KitJournalEntry,
  type KitRecord,
  type KitSave,
  type KitUpdate,
} from "@/lib/engine/kit/solo";
import { marksWithin, noteMove, opensMove, undoPoint, type RecordedAction, type UndoGame } from "@/lib/engine/undo";

/** Ce qu'une table du moteur sait faire dans le navigateur (`DnpTable`, `NeuroTable`). */
export type KitEngineTable = {
  update(seat: number, since: number): string;
  act(seat: number, action: string): number;
  bot_step(): number;
  to_act(): number;
  is_bot(seat: number): boolean;
  record(): string;
  free(): void;
};

/** Ce que la table reçoit de la partie. */
export type KitFeed<V, A> = {
  status: "loading" | "ready" | "error";
  error: string | null;
  update: KitUpdate<V, A> | null;
  journal: KitJournalEntry[];
  /** La première ligne à raconter : ce qui précède est une partie reprise, déjà jouée. */
  toldFrom: number;
  /** Mon siège, ou `null` pour un spectateur. */
  seat: number | null;
  /** Les noms des joueurs, dans l'ordre des sièges. */
  names: string[];
  act: (action: A) => void;
  /** La table raconte encore : les robots attendent. */
  hold: (busy: boolean) => void;
  /** Annule mon dernier coup. Absent quand il n'y a rien à annuler. */
  undo?: () => void;
  /** Change à chaque annulation : le récit repart de l'état rouvert. */
  epoch?: number;
};

const BOT_DELAY_MS = 350;

/** L'erreur d'un robot dont le moteur refuse le coup : la table l'affiche dans la langue du joueur. */
export const KIT_BOT_STUCK = "BOT_STUCK";

/**
 * Une partie contre l'IA jouée entièrement dans le navigateur. Le journal de
 * la partie est réécrit après chaque coup : recharger la page la reprend.
 * `open` rouvre la partie depuis son journal ; `storageKey` dit où elle est gardée.
 */
export function useKitSoloGame<V, A>(
  save: KitSave | null,
  storageKey: string,
  open: (record: string, bots: string) => Promise<KitEngineTable>,
  game: UndoGame,
): KitFeed<V, A> {
  const table = useRef<KitEngineTable | null>(null);
  const seen = useRef(0);
  // Le journal rendu au dernier coup, et les débuts de coups du joueur (`lib/engine/undo.ts`).
  const record = useRef<KitRecord | null>(null);
  const marks = useRef<number[]>([]);
  const asked = useRef<unknown>(null);
  const [undoAt, setUndoAt] = useState<number | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [status, setStatus] = useState<KitFeed<V, A>["status"]>("loading");
  const [error, setError] = useState<string | null>(null);
  const [update, setUpdate] = useState<KitUpdate<V, A> | null>(null);
  const [journal, setJournal] = useState<KitJournalEntry[]>([]);
  const [toldFrom, setToldFrom] = useState(0);
  const [tick, setTick] = useState(0);
  const [held, setHeld] = useState(false);

  const seat = save ? save.seat : 0;
  // Spectateur : la vue d'arbitre (-2) montre les mains des IA.
  const viewer = seat ?? -2;

  const refresh = useCallback(
    (opening = false) => {
      const current = table.current;
      if (!current || !save) return;
      try {
        const raw = JSON.parse(current.update(viewer, seen.current)) as KitUpdate<V, A>;
        // L'arbitre voit la question d'une IA : un spectateur n'y répond pas.
        const next = seat === null ? { ...raw, prompt: null } : raw;
        const first = seen.current;
        seen.current = next.seq;
        const told = tellKitEvents(next.events, first);
        setUpdate(next);
        setJournal((previous) => (told.length === 0 ? previous : [...previous, ...told]));
        // Une partie reprise ne se raconte pas depuis le début.
        if (opening) setToldFrom(next.seq);
        const written = JSON.parse(current.record()) as KitRecord;
        record.current = written;
        asked.current = next.prompt?.kind ?? null;
        // Pas d'annulation pour un spectateur, ni une fois la partie finie.
        setUndoAt(
          seat === null || current.to_act() < 0
            ? null
            : undoPoint(written.actions as RecordedAction[], seat, marks.current),
        );
        writeKitSave(storageKey, { ...save, record: written, marks: marks.current });
        setTick((value) => value + 1);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [save, seat, viewer, storageKey],
  );

  useEffect(() => {
    if (!save) return;
    let cancelled = false;
    // Une autre partie (« Rejouer ») : rien de la précédente ne doit rester à l'écran.
    /* eslint-disable react-hooks/set-state-in-effect -- remise à zéro à l'ouverture d'une partie */
    setStatus("loading");
    setUpdate(null);
    setToldFrom(0);
    /* eslint-enable react-hooks/set-state-in-effect */
    open(JSON.stringify(save.record), JSON.stringify(save.bots))
      .then((opened) => {
        if (cancelled) {
          opened.free();
          return;
        }
        table.current = opened;
        marks.current = marksWithin(save.marks, save.record.actions.length);
        seen.current = 0;
        setJournal([]);
        setError(null);
        setStatus("ready");
        refresh(true);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setStatus("error");
      });
    return () => {
      cancelled = true;
      table.current?.free();
      table.current = null;
    };
    // La partie n'est ouverte qu'une fois par sauvegarde : `refresh` change d'identité avec elle.
  }, [save, refresh, open]);

  useEffect(() => {
    const current = table.current;
    if (!current || status !== "ready" || held) return;
    const next = current.to_act();
    if (next < 0 || !current.is_bot(next)) return;
    const timer = window.setTimeout(() => {
      if (table.current !== current) return;
      try {
        // Un coup refusé par le moteur rend -1 sans lever d'erreur : on s'arrête là, sans boucler.
        if (current.bot_step() < 0) {
          setError(KIT_BOT_STUCK);
          return;
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
        return;
      }
      refresh();
    }, BOT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [tick, status, held, refresh]);

  const act = useCallback(
    (action: A) => {
      const current = table.current;
      if (!current || seat === null) return;
      try {
        const at = record.current?.actions.length ?? 0;
        current.act(seat, JSON.stringify(action));
        marks.current = noteMove(marks.current, at, opensMove(game, asked.current));
        setError(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
      refresh();
    },
    [seat, refresh, game],
  );

  // Annuler le dernier coup : rouvrir la partie depuis le journal coupé avant lui.
  const undo = useCallback(() => {
    const written = record.current;
    if (!written || !save || undoAt === null) return;
    const shorter: KitRecord = { ...written, actions: written.actions.slice(0, undoAt) };
    const before = table.current;
    open(JSON.stringify(shorter), JSON.stringify(save.bots))
      .then((reopened) => {
        // Une autre partie s'est ouverte entre-temps : celle-ci ne sert plus.
        if (table.current !== before) {
          reopened.free();
          return;
        }
        before?.free();
        table.current = reopened;
        marks.current = marksWithin(marks.current, undoAt);
        seen.current = 0;
        setJournal([]);
        setError(null);
        setEpoch((value) => value + 1);
        refresh(true);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [save, undoAt, open, refresh]);

  const names = save?.record.config.players.map((player) => player.name) ?? [];
  return {
    status,
    error,
    update,
    journal,
    toldFrom,
    seat,
    names,
    act,
    hold: setHeld,
    undo: undoAt === null ? undefined : undo,
    epoch,
  };
}

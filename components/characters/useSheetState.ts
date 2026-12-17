"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { applySheetOps, type SheetState, type SheetWriter } from "@/lib/sheets/ops";
import type { ExtraField } from "@/lib/sheets/compute";
import type { SheetOp } from "@/lib/sheets/ops";
import type { TemplateBody } from "@/lib/sheets/template";
import { sheetFetch } from "./api";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

/**
 * L'état d'une fiche à l'écran : chaque saisie s'applique tout de suite (le
 * même calcul que le serveur), puis part dans une file, dans l'ordre. Le
 * serveur rejoue les opérations sur la dernière révision : deux écrans
 * ouverts (le joueur et son MJ) ne s'écrasent pas.
 */
export function useSheetState(
  characterId: string,
  body: TemplateBody,
  initial: SheetState,
  { writer, extra }: { writer: SheetWriter; extra: ExtraField[] },
) {
  const [state, setStateRaw] = useState<SheetState>(initial);
  const latest = useRef<SheetState>(initial);
  const setState = useCallback((next: SheetState | ((current: SheetState) => SheetState)) => {
    latest.current = typeof next === "function" ? next(latest.current) : next;
    setStateRaw(latest.current);
  }, []);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const confirmed = useRef<SheetState>(initial);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Les lots envoyés ou en attente, dans l'ordre : l'écran = l'état confirmé + ces lots rejoués. */
  const pending = useRef<SheetOp[][]>([]);

  /** Rejoue sur l'état confirmé ce qui n'a pas encore de réponse (un lot devenu impossible est oublié). */
  const replay = useCallback(() => {
    let next = confirmed.current;
    for (const ops of pending.current) {
      try {
        next = applySheetOps(body, next, ops, { writer, extra });
      } catch {
        // Le serveur le refusera aussi : l'écran ne le montre plus.
      }
    }
    setState(next);
  }, [body, writer, extra, setState]);

  const apply = useCallback(
    /** Rend faux si le lot est refusé sur place (le message d'erreur est déjà affiché). */
    (ops: SheetOp[]): boolean => {
      let next: SheetState;
      try {
        next = applySheetOps(body, latest.current, ops, { writer, extra });
      } catch (error) {
        toast.error((error as Error).message);
        return false;
      }
      setState(next);
      setStatus("saving");
      pending.current.push(ops);
      queue.current = queue.current.then(async () => {
        try {
          const result = await sheetFetch<{ values: SheetState["values"]; overrides: SheetState["overrides"] }>(`/api/characters/${characterId}`, {
            method: "PATCH",
            json: { ops },
          });
          // Le MJ ne reçoit que les champs publics, ceux qu'il voit déjà : la réponse remplace l'état confirmé.
          confirmed.current = { values: result.values, overrides: result.overrides };
          pending.current.shift();
          replay();
          if (pending.current.length === 0) setStatus("saved");
        } catch (error) {
          // Seul le lot refusé disparaît : ceux qui suivent partiront quand même, l'écran les garde.
          pending.current.shift();
          toast.error((error as Error).message);
          replay();
          setStatus("error");
        }
      });
      return true;
    },
    [body, writer, extra, characterId, setState, replay],
  );

  const reset = useCallback((next: SheetState) => {
    confirmed.current = next;
    pending.current = [];
    setState(next);
  }, [setState]);

  return { state, status, apply, reset };
}

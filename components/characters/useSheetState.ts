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
  const pending = useRef(0);

  const apply = useCallback(
    (ops: SheetOp[]) => {
      let next: SheetState;
      try {
        next = applySheetOps(body, latest.current, ops, { writer, extra });
      } catch (error) {
        toast.error((error as Error).message);
        return;
      }
      setState(next);
      setStatus("saving");
      pending.current += 1;
      queue.current = queue.current.then(async () => {
        try {
          const result = await sheetFetch<{ values: SheetState["values"]; overrides: SheetState["overrides"] }>(`/api/characters/${characterId}`, {
            method: "PATCH",
            json: { ops },
          });
          confirmed.current = { values: result.values, overrides: result.overrides };
          pending.current -= 1;
          if (pending.current === 0) {
            // Le MJ ne reçoit que les champs publics : on garde ce qu'il voit déjà.
            setState((current) => (writer === "owner" ? confirmed.current : { values: { ...current.values, ...result.values }, overrides: current.overrides }));
            setStatus("saved");
          }
        } catch (error) {
          pending.current -= 1;
          toast.error((error as Error).message);
          setState(confirmed.current);
          setStatus("error");
        }
      });
    },
    [body, writer, extra, characterId, setState],
  );

  const reset = useCallback((next: SheetState) => {
    confirmed.current = next;
    setState(next);
  }, [setState]);

  return { state, status, apply, reset };
}

"use client";

import { useEffect, useRef } from "react";

/**
 * Ctrl+Z (Cmd+Z sur Mac) annule le dernier coup, commun à toutes les tables.
 * `run` à `null` : la touche est libre. Un champ de saisie garde son propre Ctrl+Z.
 */
export function useUndoKey(run: (() => void) | null) {
  const ref = useRef(run);
  useEffect(() => {
    ref.current = run;
  });
  const active = run !== null;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey)) return;
      if (event.shiftKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable], [role='dialog']")) return;
      event.preventDefault();
      ref.current?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);
}

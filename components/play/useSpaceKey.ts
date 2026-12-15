"use client";

import { useEffect, useRef } from "react";

/**
 * Espace déclenche `run` (« Passer » quand on ne réagit pas), commun à toutes les tables.
 * `run` à `null` : la touche est libre. Un champ de saisie garde la touche, comme un
 * bouton atteint au clavier (Tab) ; un bouton qui n'a le focus que parce qu'on vient
 * de le cliquer à la souris ne l'avale pas.
 */
export function useSpaceKey(run: (() => void) | null) {
  const ref = useRef(run);
  useEffect(() => {
    ref.current = run;
  });
  const active = run !== null;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== " " || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable], [role='dialog'], [role='menu']")) return;
      if (target?.closest("button, a, [role='button']") && target.matches(":focus-visible")) return;
      event.preventDefault();
      ref.current?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);
}

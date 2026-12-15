"use client";

import { useEffect, useState } from "react";

/** Le temps de survol avant que la carte s'agrandisse : un passage rapide ne l'ouvre pas. */
const DELAY_MS = 280;
/** Largeur de la carte agrandie, en pixels (une carte en largeur : champ de bataille, base). */
const PORTRAIT_W = 300;
const LANDSCAPE_W = 420;
/** Une carte déjà dessinée au moins aussi grande ne gagne rien à s'agrandir. */
const BIG_ENOUGH = 0.8;
const GAP = 14;

type Zoomed = { image: string; ratio: number; left: number; top: number; width: number };

/**
 * Le zoom au survol, commun à toutes les tables : une carte dessinée avec
 * `data-zoom="<image>"` (et `data-zoom-land` si elle est en largeur) s'affiche en
 * grand à côté du pointeur après un court survol. Souris seulement : au doigt,
 * le toucher ouvre déjà la carte. Un appui (glisser, clic) ou un défilement la referme.
 */
export function CardZoom() {
  const [zoomed, setZoomed] = useState<Zoomed | null>(null);

  useEffect(() => {
    let timer: number | null = null;
    let current: HTMLElement | null = null;
    // Pendant un appui (glisser une carte), rien ne s'ouvre.
    let pressed = false;

    const clear = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      current = null;
      setZoomed(null);
    };

    const place = (el: HTMLElement): Zoomed | null => {
      const image = el.dataset.zoom;
      if (!image) return null;
      const landscape = el.dataset.zoomLand !== undefined;
      // Largeur sur hauteur ; une illustration carrée (Donjon & Procrastination) le dit.
      const ratio = Number(el.dataset.zoomRatio) || (landscape ? 7 / 5 : 5 / 7);
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(ratio > 1 ? LANDSCAPE_W : ratio === 1 ? (PORTRAIT_W + LANDSCAPE_W) / 2 : PORTRAIT_W, vw - 2 * GAP);
      if (rect.width >= width * BIG_ENOUGH) return null;
      const height = width / ratio;
      // À droite de la carte s'il y a la place, sinon à gauche ; centrée sur elle en hauteur.
      let left = rect.right + GAP;
      if (left + width > vw - GAP) left = rect.left - GAP - width;
      if (left < GAP) left = Math.max(GAP, Math.min(vw - width - GAP, rect.left + rect.width / 2 - width / 2));
      const top = Math.max(GAP, Math.min(vh - height - GAP, rect.top + rect.height / 2 - height / 2));
      return { image, ratio, left, top, width };
    };

    const over = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || pressed) return;
      const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-zoom]") ?? null;
      if (el === current) return;
      clear();
      if (!el) return;
      current = el;
      timer = window.setTimeout(() => {
        timer = null;
        if (current === el && el.isConnected) setZoomed(place(el));
      }, DELAY_MS);
    };
    const down = () => {
      pressed = true;
      clear();
    };
    const up = () => {
      pressed = false;
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") clear();
    };

    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", clear, true);
    window.addEventListener("blur", clear);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("blur", clear);
    };
  }, []);

  if (!zoomed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- image de carte servie telle quelle
    <img
      data-card-zoom
      src={zoomed.image}
      alt=""
      aria-hidden
      draggable={false}
      className="play-enter pointer-events-none fixed z-[90] rounded-xl border-2 border-white/20 shadow-[0_18px_60px_rgba(0,0,0,0.6)]"
      style={{
        left: zoomed.left,
        top: zoomed.top,
        width: zoomed.width,
        aspectRatio: String(zoomed.ratio),
        objectFit: "cover",
      }}
    />
  );
}

/** Les attributs qui rendent une carte zoomable au survol (voir `CardZoom`). */
export function zoomProps(
  image: string | null | undefined,
  landscape = false,
  ratio?: number,
): Record<string, string | undefined> {
  if (!image) return {};
  return {
    "data-zoom": image,
    "data-zoom-land": landscape ? "" : undefined,
    "data-zoom-ratio": ratio ? String(ratio) : undefined,
  };
}

"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp, Minimize2, PanelLeft, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLockedScroll, useWakeLock } from "@/lib/screen";
import { Portrait } from "./CreateCharacterDialog";

/** Le paramètre d'adresse qui rouvre la fiche en plein écran. */
const PARAM = "view";
const VALUE = "fullscreen";

type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function nativeElement(): Element | null {
  const doc = document as FullscreenDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/**
 * Demande le vrai plein écran au navigateur, là où il existe (ordinateur,
 * Android, iPad). Sur iPhone, Safari ne le permet qu'aux vidéos : la fiche
 * cache alors seulement l'interface de Joutes. Toute la page passe en plein
 * écran, pas seulement la fiche, pour que les menus et fenêtres ouverts depuis
 * la fiche (posés à la fin de la page) restent visibles.
 */
function requestNative() {
  const root = document.documentElement as FullscreenElement;
  try {
    const result = root.requestFullscreen ? root.requestFullscreen({ navigationUI: "hide" }) : root.webkitRequestFullscreen?.();
    if (result && typeof (result as Promise<void>).catch === "function") (result as Promise<void>).catch(() => {});
  } catch {
    // Refusé : la fiche reste sans l'interface de Joutes, c'est déjà l'essentiel.
  }
}

function exitNative() {
  if (!nativeElement()) return;
  const doc = document as FullscreenDocument;
  try {
    const result = doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.();
    if (result && typeof (result as Promise<void>).catch === "function") (result as Promise<void>).catch(() => {});
  } catch {
    // Déjà sorti.
  }
}

function setParam(on: boolean) {
  const url = new URL(window.location.href);
  if (on) url.searchParams.set(PARAM, VALUE);
  else url.searchParams.delete(PARAM);
  window.history.replaceState(window.history.state, "", url);
}

/**
 * Le plein écran d'une fiche : `enter` se lance dans le geste de l'utilisateur
 * (le navigateur l'exige), l'adresse le retient, la touche F l'ouvre et le
 * ferme sur ordinateur, l'écran reste allumé tant qu'il dure.
 */
export function useSheetFullscreen() {
  const params = useSearchParams();
  // Un lien ou un favori qui porte ?view=fullscreen rouvre la fiche ainsi (sans le plein écran du navigateur, qui demande un geste).
  const [active, setActive] = useState(() => params.get(PARAM) === VALUE);

  const enter = useCallback(() => {
    requestNative();
    setParam(true);
    setActive(true);
  }, []);

  const exit = useCallback(() => {
    exitNative();
    setParam(false);
    setActive(false);
  }, []);

  useEffect(() => {
    // Échap sur ordinateur quitte le plein écran du navigateur : la fiche suit. Ailleurs
    // (iPad : glisser vers le bas), elle reste sans l'interface de Joutes jusqu'au bouton.
    const onChange = () => {
      if (!nativeElement() && window.matchMedia("(pointer: fine)").matches) {
        setParam(false);
        setActive(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      // Une fenêtre ouverte par-dessus la fiche garde Échap pour elle.
      if (document.querySelector("[role='dialog'][data-state='open']")) return;
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        if (active) exit();
        else enter();
      } else if (event.key === "Escape" && active && !nativeElement()) {
        exit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, enter, exit]);

  useEffect(() => {
    // Le reste du site (barre, pied de page) sort de la mise en page : derrière la fiche, il
    // pourrait encore élargir la page sur une tablette et pousser le tiroir hors de l'écran.
    if (!active) return;
    document.documentElement.dataset.sheetFullscreen = "";
    return () => {
      delete document.documentElement.dataset.sheetFullscreen;
    };
  }, [active]);

  useWakeLock(active);
  useLockedScroll(active);

  return { active, enter, exit };
}

export type SessionSummaryItem = { key: string; label: string; value: string };

/**
 * La fiche en plein écran : une barre fine en haut, le panneau Séance en
 * colonne à gauche sur un écran large ou en paysage, en tiroir en bas sinon.
 */
export function FullscreenSheet({
  name,
  subtitle,
  portrait,
  status,
  session,
  summary,
  onExit,
  children,
}: {
  name: string;
  subtitle?: string;
  portrait?: string;
  /** L'état de l'enregistrement. */
  status: ReactNode;
  /** Le panneau Séance ; absent si le modèle n'a aucun champ « séance ». */
  session: ReactNode | null;
  /** Les premières valeurs du panneau, rappelées sur le tiroir fermé. */
  summary: SessionSummaryItem[];
  onExit: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("Characters.fullscreen");
  const [panel, setPanel] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const drawerId = useId();

  return (
    <div role="region" aria-label={t("label", { name })} className="fixed inset-0 z-50 flex flex-col bg-background text-foreground">
      <header data-sheet-bar className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-2 pt-[env(safe-area-inset-top)] sm:gap-3 sm:px-3">
        <Button type="button" variant="outline" size="icon" className="size-11" onClick={onExit} aria-label={t("exit")} title={t("exitHint")}>
          <Minimize2 />
        </Button>
        <Portrait src={portrait} name={name} size="sm" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate font-semibold">{name}</div>
          {subtitle && <div className="truncate text-xs text-muted-foreground">{subtitle}</div>}
        </div>
        <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex">{status}</span>
        <span className="hidden items-center gap-1 text-xs text-muted-foreground md:flex" title={t("awakeHint")}>
          <Sun className="size-3.5" /> {t("awake")}
        </span>
        {session && (
          <Button
            type="button"
            variant={panel ? "secondary" : "outline"}
            className="hidden h-10 sheet-wide:inline-flex"
            aria-pressed={panel}
            onClick={() => setPanel((value) => !value)}
          >
            <PanelLeft /> {t("session")}
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {session && panel && (
          <aside aria-label={t("session")} className="hidden w-80 shrink-0 overflow-y-auto overscroll-contain border-r bg-card/40 p-3 sheet-wide:block xl:w-96">
            {session}
          </aside>
        )}
        <main className={cn("min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4", session && "pb-28 sheet-wide:pb-4")}>
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>

      {session && (
        <div className="sheet-wide:hidden">
          {drawer && <button type="button" aria-label={t("closeSession")} className="fixed inset-0 z-50 bg-black/45" onClick={() => setDrawer(false)} />}
          <section
            aria-label={t("session")}
            className={cn(
              "fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-2xl border-t bg-card shadow-[0_-10px_30px_rgba(0,0,0,.35)]",
              drawer ? "max-h-[80dvh]" : "",
            )}
          >
            <button
              type="button"
              aria-expanded={drawer}
              aria-controls={drawerId}
              onClick={() => setDrawer((value) => !value)}
              className="flex min-h-14 w-full items-center gap-3 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 text-left"
            >
              <span className="text-xs font-semibold uppercase tracking-widest text-primary">{t("session")}</span>
              {!drawer && (
                <span className="flex min-w-0 flex-1 gap-3 overflow-hidden text-sm">
                  {summary.map((item) => (
                    <span key={item.key} className="shrink-0 whitespace-nowrap">
                      <span className="text-muted-foreground">{item.label}</span> <strong className="tabular-nums">{item.value}</strong>
                    </span>
                  ))}
                </span>
              )}
              {drawer && <span className="flex-1" />}
              {drawer ? <ChevronDown className="size-5 shrink-0" /> : <ChevronUp className="size-5 shrink-0" />}
              <span className="sr-only">{drawer ? t("closeSession") : t("openSession")}</span>
            </button>
            {drawer && (
              <div id={drawerId} className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {session}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

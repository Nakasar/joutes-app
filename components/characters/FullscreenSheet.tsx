"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp, Minimize2, PanelLeft, PenLine, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLockedScroll, useWakeLock } from "@/lib/screen";
import { Portrait } from "./CreateCharacterDialog";
import { useOptionalJournal } from "./journal/JournalContext";
import { JournalPanel, JournalPicker, JournalView, NoteComposer } from "./journal/Journal";

/** La mise en page large de la fiche : la même requête que la variante `sheet-wide` de globals.css. */
const WIDE = "(orientation: landscape) and (min-width: 44rem)";

function typing(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return Boolean(element && (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)));
}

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
      if (typing(event.target)) return;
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
/** Garde Tab et Maj+Tab dans le dialogue ouvert. */
function trapFocus(event: ReactKeyboardEvent, container: HTMLElement) {
  const items = [...container.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(
    (item) => !item.hasAttribute("disabled") && item.offsetParent !== null,
  );
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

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
  const tj = useTranslations("Characters.journal");
  const journal = useOptionalJournal();
  const [panel, setPanel] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [mode, setMode] = useState<"sheet" | "journal">("sheet");
  const [tab, setTab] = useState<"session" | "notes">(session ? "session" : "notes");
  const [noteSheet, setNoteSheet] = useState(false);
  const noteSheetRef = useRef<HTMLElement>(null);
  // À la fermeture de la feuille de note, le focus revient où il était.
  useEffect(() => {
    if (!noteSheet) return;
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.();
  }, [noteSheet]);
  const drawerId = useId();
  const requestNote = journal?.requestNote;

  /** Nouvelle note : dans le panneau Notes sur un écran large, dans une feuille par-dessus la fiche sinon. */
  const newNote = useCallback(() => {
    if (!requestNote) return;
    if (window.matchMedia(WIDE).matches && mode === "sheet") {
      setPanel(true);
      setTab("notes");
    } else if (mode === "sheet") {
      setDrawer(false);
      setNoteSheet(true);
    }
    requestNote();
  }, [mode, requestNote]);

  useEffect(() => {
    if (!journal) return;
    // J passe de la fiche au journal et retour ; N ouvre une note. F (plein écran) reste au crochet.
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.repeat || typing(event.target)) return;
      if (document.querySelector("[role='dialog'][data-state='open']")) return;
      if (event.key === "j" || event.key === "J") {
        event.preventDefault();
        setMode((value) => (value === "sheet" ? "journal" : "sheet"));
      } else if (event.key === "n" || event.key === "N") {
        event.preventDefault();
        newNote();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [journal, newNote]);

  const showAside = mode === "sheet" && panel && (session || journal);
  const asideContent =
    session && journal ? (
      <>
        <div role="tablist" aria-label={t("panel")} className="mb-3 flex gap-1 border-b">
          {(["session", "notes"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn("-mb-px min-h-10 border-b-2 px-3 text-sm", tab === value ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground")}
            >
              {value === "session" ? t("session") : tj("notes")}
            </button>
          ))}
        </div>
        {tab === "session" ? session : <JournalPanel onOpenJournal={() => setMode("journal")} />}
      </>
    ) : (
      session ?? <JournalPanel onOpenJournal={() => setMode("journal")} />
    );

  return (
    <div role="region" aria-label={t("label", { name })} className="fixed inset-0 z-50 flex flex-col bg-background text-foreground">
      <header data-sheet-bar className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-2 pt-[env(safe-area-inset-top)] sm:gap-3 sm:px-3">
        <Button type="button" variant="outline" size="icon" className="size-11" onClick={onExit} aria-label={t("exit")} title={t("exitHint")}>
          <Minimize2 />
        </Button>
        <span className="hidden sm:contents">
          <Portrait src={portrait} name={name} size="sm" />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate font-semibold">{name}</div>
          {subtitle && <div className="truncate text-xs text-muted-foreground">{subtitle}</div>}
        </div>
        {journal && (
          <div role="group" aria-label={tj("switch")} className="flex shrink-0 rounded-lg border bg-background p-0.5">
            {(["sheet", "journal"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                title={value === "journal" ? tj("journalHint") : undefined}
                className={cn("min-h-10 rounded-md px-3 text-sm sm:px-4", mode === value ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {value === "sheet" ? tj("sheet") : tj("journal")}
              </button>
            ))}
          </div>
        )}
        <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex">{status}</span>
        <span className="hidden items-center gap-1 text-xs text-muted-foreground md:flex" title={t("awakeHint")}>
          <Sun className="size-3.5" /> {t("awake")}
        </span>
        {(session || journal) && mode === "sheet" && (
          <Button
            type="button"
            variant={panel ? "secondary" : "outline"}
            className="hidden h-10 shrink sheet-wide:inline-flex"
            aria-pressed={panel}
            aria-label={t("panel")}
            onClick={() => setPanel((value) => !value)}
          >
            <PanelLeft />
          </Button>
        )}
        {journal && (
          <Button type="button" className="hidden h-10 shrink sm:inline-flex" onClick={newNote} title={tj("newNoteHint")}>
            <PenLine /> {tj("newNote")}
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {showAside && (
          <aside aria-label={t("panel")} className="hidden w-80 shrink-0 overflow-y-auto overscroll-contain border-r bg-card/40 p-3 sheet-wide:block xl:w-96">
            {asideContent}
          </aside>
        )}
        <main className={cn("min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4", (session || journal) && "pb-28 sheet-wide:pb-4")}>
          {mode === "journal" && journal ? <div className="mx-auto max-w-6xl">
            <JournalView />
          </div> : <div className="mx-auto max-w-6xl">{children}</div>}
        </main>
      </div>

      {journal && (
        <Button
          type="button"
          onClick={newNote}
          className={cn("fixed right-4 z-50 h-13 rounded-full px-5 shadow-lg sm:hidden", session && mode === "sheet" ? "bottom-[calc(5rem+env(safe-area-inset-bottom))]" : "bottom-[calc(1rem+env(safe-area-inset-bottom))]", noteSheet && "hidden")}
        >
          <PenLine /> {tj("newNote")}
        </Button>
      )}

      {journal && noteSheet && (
        <div className="sheet-wide:hidden">
          <button type="button" aria-label={tj("closeNote")} className="fixed inset-0 z-50 bg-black/55" onClick={() => setNoteSheet(false)} />
          <section
            ref={noteSheetRef}
            role="dialog"
            aria-modal="true"
            // Les raccourcis de la page (F, J, N, Échap) se taisent tant qu'un dialogue est ouvert.
            data-state="open"
            aria-label={tj("newNote")}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setNoteSheet(false);
              } else if (event.key === "Tab") {
                trapFocus(event, event.currentTarget);
              }
            }}
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-10px_30px_rgba(0,0,0,.45)]"
          >
            <div className="flex items-center gap-2">
              <strong className="text-base">{tj("newNote")}</strong>
              <span className="flex-1" />
              <Button type="button" variant="ghost" size="icon" className="size-10" onClick={() => setNoteSheet(false)} aria-label={tj("closeNote")}>
                <X />
              </Button>
            </div>
            <JournalPicker />
            <NoteComposer autoFocus onSaved={() => setNoteSheet(false)} />
          </section>
        </div>
      )}

      {session && mode === "sheet" && !noteSheet && (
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

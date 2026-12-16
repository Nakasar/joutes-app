"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { sheetFetch } from "@/components/characters/api";
import type { JournalChoices, JournalKind, JournalNote, JournalPage, JournalSource, JournalVisibility } from "@/lib/types/Journal";

export type JournalDraft = { text: string; kind: JournalKind; visibility: JournalVisibility };
const EMPTY_DRAFT: JournalDraft = { text: "", kind: "note", visibility: "private" };

type JournalState = {
  /** Absent dans le journal vu depuis le groupe : on y écrit sans personnage. */
  characterId?: string;
  choices: JournalChoices | null;
  source: JournalSource;
  setSource: (source: JournalSource) => void;
  page: JournalPage | null;
  loading: boolean;
  error: string | null;
  draft: JournalDraft;
  setDraft: (draft: JournalDraft) => void;
  /** Garde le brouillon dans le carnet ou le journal ouvert ; rend la note écrite. */
  save: (session?: number) => Promise<JournalNote | null>;
  saving: boolean;
  /** Rend vrai si la note a été enregistrée. */
  update: (noteId: string, patch: Partial<Pick<JournalNote, "text" | "kind" | "visibility">> & { campaignId?: string; session?: number }) => Promise<boolean>;
  remove: (noteId: string) => Promise<void>;
  /** Monte à chaque « Nouvelle note » (bouton, touche N) : le champ de saisie visible se met au point. */
  noteRequest: number;
  requestNote: () => void;
};

const JournalContext = createContext<JournalState | null>(null);

/** Les journaux qui ont un envoi en cours (verrou synchrone, une entrée par fournisseur). */
const sending = new Set<string>();
function tryLock(key: string): boolean {
  if (sending.has(key)) return false;
  sending.add(key);
  return true;
}

export function useJournal(): JournalState {
  const value = useContext(JournalContext);
  if (!value) throw new Error("useJournal hors de JournalProvider");
  return value;
}

/** Le journal ouvert près de la fiche, s'il y en a un (la fiche d'un autre joueur n'en a pas). */
export function useOptionalJournal(): JournalState | null {
  return useContext(JournalContext);
}

function storageKey(characterId: string) {
  return `joutes:journal:${characterId}`;
}

function readStoredSource(characterId: string): JournalSource | null {
  try {
    const raw = window.localStorage.getItem(storageKey(characterId));
    const parsed = raw ? (JSON.parse(raw) as JournalSource) : null;
    return parsed && (parsed.type === "character" || parsed.type === "campaign") && typeof parsed.id === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function sourceUrl(source: JournalSource) {
  return source.type === "campaign" ? `/api/journal?campaignId=${source.id}` : `/api/journal?characterId=${source.id}`;
}

/**
 * Le carnet du personnage et les journaux de campagne, partagés par la fiche,
 * le panneau Notes et la vue Journal. Le personnage lié à une campagne ouvre
 * d'office son journal ; le dernier choix est retenu sur cet appareil.
 * Le brouillon survit aux allers-retours entre la fiche et le journal.
 */
export function JournalProvider({ characterId, campaignId, children }: { characterId?: string; campaignId?: string; children: ReactNode }) {
  const fallback: JournalSource = campaignId || !characterId ? { type: "campaign", id: campaignId ?? "" } : { type: "character", id: characterId };
  const [source, setSourceState] = useState<JournalSource>(fallback);
  const [choices, setChoices] = useState<JournalChoices | null>(null);
  // La page est rangée avec le journal qui l'a produite : pendant un changement de
  // journal, on n'affiche pas les notes de l'ancien comme si elles étaient du nouveau.
  const [loaded, setLoaded] = useState<{ source: JournalSource; page: JournalPage } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rawDraft, setDraft] = useState<JournalDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [noteRequest, setNoteRequest] = useState(0);
  const current = useRef(source);
  const lockKey = useId();
  const page = useMemo(() => (loaded && loaded.source === source ? loaded.page : null), [loaded, source]);
  // Le résumé n'est permis qu'au MJ du journal ouvert : ailleurs, le brouillon redevient une note privée.
  const canRecap = page?.campaign?.isGm ?? false;
  const draft = useMemo<JournalDraft>(
    () => (rawDraft.kind === "recap" && page && !canRecap ? { ...rawDraft, kind: "note", visibility: "private" } : rawDraft),
    [rawDraft, page, canRecap],
  );
  const setPage = useCallback((change: (value: JournalPage) => JournalPage) => {
    setLoaded((value) => (value ? { ...value, page: change(value.page) } : value));
  }, []);

  useEffect(() => {
    let cancelled = false;
    sheetFetch<JournalChoices>(`/api/journal/choices${characterId ? `?characterId=${characterId}` : ""}`)
      .then((next) => {
        if (cancelled) return;
        setChoices(next);
        const stored = characterId ? readStoredSource(characterId) : null;
        // Un journal retenu qui n'est plus ouvert (groupe quitté) retombe sur le choix par défaut.
        if (stored && (stored.type === "character" ? stored.id === characterId : next.campaigns.some((campaign) => campaign.id === stored.id))) {
          setSourceState(stored);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [characterId]);

  useEffect(() => {
    current.current = source;
    let cancelled = false;
    // Le chargement suit le journal choisi ; l'ancien reste affiché le temps de la requête.
    sheetFetch<JournalPage>(sourceUrl(source))
      .then((next) => {
        if (cancelled) return;
        setLoaded({ source, page: next });
        setError(null);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source]);

  const setSource = useCallback(
    (next: JournalSource) => {
      setLoading(true);
      setSourceState(next);
      // Chaque journal repart d'une note privée : rien n'est partagé sans le choisir là.
      setDraft((value) => ({ ...value, visibility: "private", kind: value.kind === "recap" ? "note" : value.kind }));
      if (!characterId) return;
      try {
        window.localStorage.setItem(storageKey(characterId), JSON.stringify(next));
      } catch {
        // Stockage refusé : le choix vaut pour cette visite.
      }
    },
    [characterId],
  );

  const save = useCallback(
    async (session?: number) => {
      const text = draft.text.trim();
      // Verrou synchrone : deux appuis sur Entrée avant le rendu suivant ne font qu'une note.
      if (!text || !tryLock(lockKey)) return null;
      setSaving(true);
      const target = current.current;
      try {
        const { note } = await sheetFetch<{ note: JournalNote }>("/api/journal", {
          method: "POST",
          json: {
            ...(characterId ? { characterId } : {}),
            ...(target.type === "campaign" ? { campaignId: target.id, ...(session ? { session } : {}) } : {}),
            kind: draft.kind,
            text,
            visibility: draft.visibility,
          },
        });
        if (current.current === target) setPage((value) => ({ ...value, notes: [note, ...value.notes] }));
        // La note suivante repart privée ; ce qu'on a tapé pendant l'envoi est gardé.
        setDraft((value) => (value.text.trim() === text ? EMPTY_DRAFT : { ...value, kind: "note", visibility: "private" }));
        setError(null);
        return note;
      } catch (reason) {
        setError((reason as Error).message);
        return null;
      } finally {
        sending.delete(lockKey);
        setSaving(false);
      }
    },
    [characterId, draft, setPage, lockKey],
  );

  const update = useCallback<JournalState["update"]>(async (noteId, patch) => {
    try {
      const { note } = await sheetFetch<{ note: JournalNote }>(`/api/journal/${noteId}`, { method: "PATCH", json: patch });
      setPage((value) => {
        // Une note rangée dans un autre journal quitte celui qu'on regarde.
        const here = current.current;
        const stays = here.type === "campaign" ? note.campaignId === here.id : !note.campaignId;
        return { ...value, notes: stays ? value.notes.map((item) => (item.id === note.id ? note : item)) : value.notes.filter((item) => item.id !== note.id) };
      });
      setError(null);
      return true;
    } catch (reason) {
      setError((reason as Error).message);
      return false;
    }
  }, [setPage]);

  const remove = useCallback(async (noteId: string) => {
    try {
      await sheetFetch(`/api/journal/${noteId}`, { method: "DELETE" });
      setPage((value) => ({ ...value, notes: value.notes.filter((item) => item.id !== noteId) }));
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [setPage]);

  const requestNote = useCallback(() => setNoteRequest((value) => value + 1), []);

  const value = useMemo<JournalState>(
    () => ({ characterId, choices, source, setSource, page, loading, error, draft, setDraft, save, saving, update, remove, noteRequest, requestNote }),
    [characterId, choices, source, setSource, page, loading, error, draft, save, saving, update, remove, noteRequest, requestNote],
  );
  return <JournalContext.Provider value={value}>{children}</JournalContext.Provider>;
}

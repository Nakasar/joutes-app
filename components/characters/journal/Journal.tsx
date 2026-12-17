"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DateTime } from "luxon";
import {
  BookOpen,
  Check,
  Loader2,
  Lock,
  MoveRight,
  Pencil,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  JOURNAL_KINDS,
  type JournalKind,
  type JournalNote,
} from "@/lib/types/Journal";
import { useJournal } from "./JournalContext";

/**
 * Une zone de note grandit avec son texte, jusqu'à la moitié de l'écran :
 * avec deux lignes fixes, on écrivait dans une fente, barre de défilement
 * comprise. Au-delà de la moitié, elle défile.
 */
function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string) {
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    field.style.height = "auto";
    const max = Math.round(window.innerHeight / 2);
    field.style.height = `${Math.min(field.scrollHeight + 2, max)}px`;
    field.style.overflowY = field.scrollHeight + 2 > max ? "auto" : "hidden";
  }, [ref, value]);
}

/** Les étiquettes qu'un joueur choisit ; le résumé de séance est au MJ. */
const PLAYER_KINDS = JOURNAL_KINDS.filter((kind) => kind !== "recap");

const KIND_STYLES: Record<JournalKind, string> = {
  note: "bg-primary/15 text-primary",
  npc: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  place: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  clue: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  loot: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  recap: "bg-muted text-foreground",
};

export function KindTag({
  kind,
  muted,
  className,
}: {
  kind: JournalKind;
  muted?: boolean;
  className?: string;
}) {
  const t = useTranslations("Characters.journal.kinds");
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full px-2 text-[11px] font-semibold",
        muted ? "bg-muted text-muted-foreground" : KIND_STYLES[kind],
        className,
      )}
    >
      {t(kind)}
    </span>
  );
}

function useWhen() {
  const locale = useLocale();
  return useMemo(
    () => (iso: string) => {
      const date = DateTime.fromISO(iso).setLocale(locale);
      return date.hasSame(DateTime.now(), "day")
        ? date.toLocaleString(DateTime.TIME_SIMPLE)
        : date.toLocaleString({ day: "numeric", month: "short" });
    },
    [locale],
  );
}

/** Où l'on écrit et ce qu'on lit : le carnet du personnage ou le journal d'une campagne de mes groupes. */
export function JournalPicker({ className }: { className?: string }) {
  const t = useTranslations("Characters.journal");
  const { choices, source, setSource, page, characterId } = useJournal();
  const id = useId();
  const characterName = choices?.character?.name || page?.character?.name || "";
  const value = `${source.type}:${source.id}`;
  const campaigns = choices?.campaigns ?? [];
  const known =
    source.type === "character" ||
    campaigns.some((campaign) => campaign.id === source.id);
  return (
    <div className={cn("relative", className)}>
      <label htmlFor={id} className="sr-only">
        {t("picker")}
      </label>
      <BookOpen
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const [type, sourceId] = event.target.value.split(":");
          setSource({ type: type as "character" | "campaign", id: sourceId });
        }}
        className="h-11 w-full appearance-none rounded-lg border bg-card pl-9 pr-8 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {characterId && (
          <optgroup label={t("notebookGroup")}>
            <option value={`character:${characterId}`}>
              {t("notebookOf", { name: characterName || "…" })}
            </option>
          </optgroup>
        )}
        {(campaigns.length > 0 || !known) && (
          <optgroup label={t("campaignsGroup")}>
            {!known && (
              <option value={value}>{page?.campaign?.name ?? "…"}</option>
            )}
            {campaigns.map((campaign) => (
              <option key={campaign.id} value={`campaign:${campaign.id}`}>
                {campaign.name}
                {campaign.playGroupName ? ` · ${campaign.playGroupName}` : ""}
                {campaign.linked ? ` (${t("linked")})` : ""}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <span
        aria-hidden
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
      >
        ▾
      </span>
    </div>
  );
}

/**
 * La saisie d'une note : Entrée garde, Maj+Entrée va à la ligne, Échap rend la
 * main sans perdre le brouillon. Le champ se met au point à chaque « Nouvelle note ».
 */
export function NoteComposer({
  session,
  autoFocus,
  onSaved,
  className,
}: {
  session?: number;
  autoFocus?: boolean;
  onSaved?: () => void;
  className?: string;
}) {
  const t = useTranslations("Characters.journal");
  const { draft, setDraft, save, saving, source, page, noteRequest } =
    useJournal();
  const area = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(area, draft.text);
  const seen = useRef(noteRequest);
  // Plusieurs compositeurs peuvent être montés à la fois (panneau caché, feuille de note).
  const fieldId = useId();
  const inCampaign = source.type === "campaign";
  const isGm = Boolean(page?.campaign?.isGm);
  const kinds: JournalKind[] =
    inCampaign && isGm ? [...PLAYER_KINDS, "recap"] : PLAYER_KINDS;

  useEffect(() => {
    if (autoFocus) area.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (noteRequest !== seen.current) {
      seen.current = noteRequest;
      area.current?.focus();
    }
  }, [noteRequest]);

  async function submit() {
    const note = await save(session);
    if (note) onSaved?.();
  }

  return (
    <form
      className={cn(
        "flex flex-col gap-2 rounded-xl border bg-card p-3 focus-within:border-primary",
        className,
      )}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="sr-only" htmlFor={fieldId}>
        {t("composer")}
      </label>
      <textarea
        ref={area}
        id={fieldId}
        value={draft.text}
        rows={4}
        maxLength={4000}
        placeholder={
          inCampaign ? t("placeholderCampaign") : t("placeholderNotebook")
        }
        onChange={(event) => setDraft({ ...draft, text: event.target.value })}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            void submit();
          } else if (event.key === "Escape") {
            event.stopPropagation();
            event.currentTarget.blur();
          }
        }}
        className="min-h-24 w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
      />
      <div
        role="group"
        aria-label={t("kind")}
        className="flex flex-wrap gap-1.5"
      >
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={draft.kind === kind}
            onClick={() =>
              setDraft({
                ...draft,
                kind,
                ...(kind === "recap" ? { visibility: "table" } : {}),
              })
            }
            className={cn(
              "rounded-full outline-offset-1",
              draft.kind === kind && "ring-2 ring-primary",
            )}
          >
            <KindTag
              kind={kind}
              muted={draft.kind !== kind}
              className="h-8 px-3 text-xs"
            />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {inCampaign && draft.kind !== "recap" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 rounded-full"
            aria-pressed={draft.visibility === "table"}
            onClick={() =>
              setDraft({
                ...draft,
                visibility: draft.visibility === "table" ? "private" : "table",
              })
            }
            title={t("visibilityHint")}
          >
            {draft.visibility === "table" ? <Users /> : <Lock />}
            {draft.visibility === "table" ? t("forTable") : t("forMe")}
          </Button>
        ) : (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            {draft.kind === "recap" ? (
              <Users className="size-3.5" />
            ) : (
              <Lock className="size-3.5" />
            )}
            {draft.kind === "recap" ? t("recapShared") : t("notebookPrivate")}
          </span>
        )}
        <span className="ml-auto hidden text-[11px] text-muted-foreground sm:inline">
          {t("enterHint")}
        </span>
        <Button
          type="submit"
          size="sm"
          className="h-9"
          disabled={!draft.text.trim() || saving}
        >
          {saving ? <Loader2 className="animate-spin" /> : null}
          {t("keep")}
        </Button>
      </div>
    </form>
  );
}

/** Une note : qui, quand, partagée ou non ; son auteur la reprend, la partage, la range dans un journal ou l'efface. */
export function NoteCard({ note, label }: { note: JournalNote; label?: string }) {
  const t = useTranslations("Characters.journal");
  const { choices, update, remove, page } = useJournal();
  const when = useWhen();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  const editArea = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(editArea, text);
  const [moving, setMoving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const mine = !page?.viewerId || note.authorId === page.viewerId;
  const who = note.characterName || note.authorName || "";
  const shared = note.visibility === "table";

  return (
    <article
      className={cn(
        "flex flex-col gap-1.5 rounded-xl px-3 py-2.5 text-sm",
        label
          ? "border border-dashed bg-card/60"
          : "bg-card ring-1 ring-border",
      )}
    >
      <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
        <KindTag kind={note.kind} />
        <span>{label ?? when(note.createdAt)}</span>
        {who && (
          <>
            <span aria-hidden>·</span>
            <span className="truncate">
              {mine && note.campaignId ? t("me") : who}
            </span>
          </>
        )}
        <span className="flex-1" />
        {note.campaignId && (
          <span
            className="flex items-center gap-1"
            title={shared ? t("sharedHint") : t("privateHint")}
          >
            {shared ? (
              <Users className="size-3.5" />
            ) : (
              <Lock className="size-3.5" />
            )}
            {shared ? t("table") : t("private")}
          </span>
        )}
      </div>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            // L'éditeur ne se ferme que si la note est bien enregistrée.
            void update(note.id, { text }).then((ok) => ok && setEditing(false));
          }}
        >
          <label className="sr-only" htmlFor={`edit-${note.id}`}>
            {t("edit")}
          </label>
          <textarea
            ref={editArea}
            id={`edit-${note.id}`}
            value={text}
            autoFocus
            rows={4}
            maxLength={4000}
            onChange={(event) => setText(event.target.value)}
            className="w-full resize-none rounded-md border bg-background p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setEditing(false)}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={!text.trim()}>
              <Check /> {t("keep")}
            </Button>
          </div>
        </form>
      ) : (
        <p className="whitespace-pre-wrap break-words leading-relaxed">
          {note.text}
        </p>
      )}
      {mine && !editing && (
        <div className="-mb-1 -mr-1 flex flex-wrap items-center justify-end gap-0.5">
          {note.campaignId && note.kind !== "recap" && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              aria-label={shared ? t("unshare") : t("share")}
              title={shared ? t("unshare") : t("share")}
              onClick={() =>
                void update(note.id, {
                  visibility: shared ? "private" : "table",
                })
              }
            >
              {shared ? <Lock /> : <Users />}
            </Button>
          )}
          {!note.campaignId && (choices?.campaigns.length ?? 0) > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              aria-label={t("move")}
              title={t("move")}
              aria-expanded={moving}
              onClick={() => setMoving((value) => !value)}
            >
              <MoveRight />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label={t("edit")}
            title={t("edit")}
            onClick={() => {
              setText(note.text);
              setEditing(true);
            }}
          >
            <Pencil />
          </Button>
          {confirm ? (
            <>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-9 px-2 text-xs"
                onClick={() => void remove(note.id)}
              >
                <Trash2 /> {t("confirmDelete")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9"
                onClick={() => setConfirm(false)}
                aria-label={t("cancel")}
              >
                <X />
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              aria-label={t("delete")}
              title={t("delete")}
              onClick={() => setConfirm(true)}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      )}
      {moving && (
        <div className="flex flex-col gap-1 rounded-lg border bg-background p-2">
          <span className="text-xs text-muted-foreground">{t("moveHint")}</span>
          {choices?.campaigns.map((campaign) => (
            <Button
              key={campaign.id}
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 justify-start text-left"
              onClick={() =>
                void update(note.id, { campaignId: campaign.id }).then(
                  (ok) => ok && setMoving(false),
                )
              }
            >
              <BookOpen /> {campaign.name}
              {campaign.playGroupName && (
                <span className="text-muted-foreground">
                  {" "}
                  · {campaign.playGroupName}
                </span>
              )}
            </Button>
          ))}
        </div>
      )}
    </article>
  );
}

function JournalStatus() {
  const t = useTranslations("Characters.journal");
  const { loading, error, page } = useJournal();
  if (error)
    return (
      <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
        {error}
      </p>
    );
  if (loading && !page) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t("loading")}
      </p>
    );
  }
  return null;
}

/** Le panneau Notes, à côté de la fiche : choisir le carnet ou un journal, écrire, relire la séance en cours. */
export function JournalPanel({
  onOpenJournal,
  autoFocus,
  onSaved,
}: {
  onOpenJournal?: () => void;
  autoFocus?: boolean;
  onSaved?: () => void;
}) {
  const t = useTranslations("Characters.journal");
  const { page, source } = useJournal();
  const current = page?.campaign?.currentSession;
  const notes = (page?.notes ?? [])
    .filter((note) => source.type === "character" || note.session === current)
    .slice(0, 30);
  return (
    <div className="flex flex-col gap-2.5">
      <JournalPicker />
      {source.type === "campaign" && current && (
        <p className="text-xs text-muted-foreground">
          {t("sessionNow", { session: current })}
        </p>
      )}
      <NoteComposer autoFocus={autoFocus} onSaved={onSaved} />
      <JournalStatus />
      {page && notes.length === 0 && (
        <p className="px-1 text-sm text-muted-foreground">
          {source.type === "campaign" ? t("emptySession") : t("emptyNotebook")}
        </p>
      )}
      {notes.map((note) => (
        <NoteCard key={note.id} note={note} />
      ))}
      {onOpenJournal && (
        <Button
          type="button"
          variant="link"
          className="h-auto justify-start px-1 text-sm"
          onClick={onOpenJournal}
        >
          {t("openAll")}
        </Button>
      )}
    </div>
  );
}

type Filter = "all" | "mine" | JournalKind;

/**
 * Le journal en grand : les carnets et journaux à gauche (séances du journal
 * ouvert en dessous), les notes de la séance choisie à droite, filtrées par
 * étiquette, avec le résumé du MJ en tête.
 */
export function JournalView() {
  const t = useTranslations("Characters.journal");
  const { page, source, setSource, choices, characterId } = useJournal();
  const campaign =
    page?.campaign &&
    source.type === "campaign" &&
    page.campaign.id === source.id
      ? page.campaign
      : undefined;
  const [picked, setPicked] = useState<{
    campaignId: string;
    session: number;
  } | null>(null);
  const session = campaign
    ? picked?.campaignId === campaign.id
      ? picked.session
      : campaign.currentSession
    : undefined;
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const notes = useMemo(() => page?.notes ?? [], [page]);
  const sessions = useMemo(() => {
    if (!campaign) return [];
    const seen = new Map<number, string>();
    for (const note of notes) {
      const at = note.session ?? 1;
      const first = seen.get(at);
      if (!first || note.createdAt < first) seen.set(at, note.createdAt);
    }
    const list = [];
    for (let at = campaign.currentSession; at >= 1; at -= 1)
      list.push({ session: at, firstAt: seen.get(at) });
    return list;
  }, [campaign, notes]);
  const when = useWhen();
  const inSession = campaign
    ? notes.filter((note) => note.session === session)
    : notes;
  const recaps = inSession.filter((note) => note.kind === "recap");
  const previousRecap =
    campaign && session && recaps.length === 0
      ? notes.find(
          (note) => note.kind === "recap" && note.session === session - 1,
        )
      : undefined;
  const needle = query.trim().toLowerCase();
  const listed = inSession
    .filter((note) => note.kind !== "recap")
    .filter((note) =>
      filter === "all"
        ? true
        : filter === "mine"
          ? note.authorId === page?.viewerId
          : note.kind === filter,
    )
    .filter((note) => !needle || note.text.toLowerCase().includes(needle));
  const counts = useMemo(() => {
    const out = new Map<JournalKind, number>();
    for (const note of inSession)
      out.set(note.kind, (out.get(note.kind) ?? 0) + 1);
    return out;
  }, [inSession]);
  const characterName = choices?.character?.name || page?.character?.name || "";
  // Une campagne terminée n'est plus proposée dans les choix : on garde quand même
  // celle qui est ouverte, pour pouvoir parcourir ses séances.
  const navCampaigns = useMemo(() => {
    const list = characterId
      ? (choices?.campaigns ?? [])
      : (choices?.campaigns ?? []).filter((item) => item.id === source.id);
    if (campaign && !list.some((item) => item.id === campaign.id)) {
      return [
        ...list,
        {
          id: campaign.id,
          name: campaign.name,
          playGroupName: campaign.playGroupName ?? "",
          linked: false,
        },
      ];
    }
    return list;
  }, [characterId, choices, source.id, campaign]);

  return (
    <div className="flex min-h-full flex-col gap-4 md:flex-row">
      <nav
        aria-label={t("sources")}
        className="flex shrink-0 flex-col gap-1 md:w-60"
      >
        <div className="md:hidden">
          <JournalPicker />
        </div>
        <div className="hidden flex-col gap-1 md:flex">
          {characterId && (
            <>
              <h3 className="px-3 pt-1 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                {t("notebookGroup")}
              </h3>
              <button
                type="button"
                aria-current={source.type === "character" ? "true" : undefined}
                onClick={() =>
                  setSource({ type: "character", id: characterId })
                }
                className={cn(
                  "flex min-h-11 items-center rounded-lg px-3 text-left text-sm",
                  source.type === "character"
                    ? "bg-primary/15 font-semibold text-primary"
                    : "hover:bg-muted",
                )}
              >
                {t("notebookOf", { name: characterName || "…" })}
              </button>
              <h3 className="px-3 pt-3 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                {t("campaignsGroup")}
              </h3>
              {(choices?.campaigns ?? []).length === 0 && (
                <p className="px-3 text-xs text-muted-foreground">
                  {t("noCampaign")}
                </p>
              )}
            </>
          )}
          {/* Depuis le groupe, le journal est celui de la campagne ouverte : seules ses séances. */}
          {navCampaigns.map((item) => {
            const open = source.type === "campaign" && source.id === item.id;
            return (
              <div key={item.id} className="flex flex-col">
                <button
                  type="button"
                  aria-current={open && !campaign ? "true" : undefined}
                  onClick={() => setSource({ type: "campaign", id: item.id })}
                  className={cn(
                    "flex min-h-11 flex-col justify-center rounded-lg px-3 text-left text-sm",
                    open ? "font-semibold" : "hover:bg-muted",
                  )}
                >
                  <span>
                    {item.name}{" "}
                    {item.linked && (
                      <span className="text-xs font-normal text-emerald-600 dark:text-emerald-400">
                        {t("linked")}
                      </span>
                    )}
                  </span>
                  {item.playGroupName && (
                    <span className="text-xs font-normal text-muted-foreground">
                      {item.playGroupName}
                    </span>
                  )}
                </button>
                {open &&
                  sessions.map((entry) => (
                    <button
                      key={entry.session}
                      type="button"
                      aria-current={
                        entry.session === session ? "true" : undefined
                      }
                      onClick={() =>
                        setPicked({
                          campaignId: item.id,
                          session: entry.session,
                        })
                      }
                      className={cn(
                        "ml-3 flex min-h-10 flex-col justify-center rounded-lg px-3 text-left text-sm",
                        entry.session === session
                          ? "bg-primary/15 font-semibold text-primary"
                          : "hover:bg-muted",
                      )}
                    >
                      <span>
                        {t("session", { session: entry.session })}
                        {entry.session === campaign?.currentSession && (
                          <span className="font-normal text-emerald-600 dark:text-emerald-400">
                            {" "}
                            · {t("ongoing")}
                          </span>
                        )}
                      </span>
                      {entry.firstAt && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {when(entry.firstAt)}
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            );
          })}
        </div>
      </nav>

      <section className="flex min-w-0 flex-1 flex-col gap-3">
        {(campaign || characterId) && (
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-xl font-semibold">
              {campaign && session
                ? t("session", { session })
                : t("notebookOf", { name: characterName || "…" })}
            </h2>
            <span className="text-sm text-muted-foreground">
              {campaign
                ? [
                    campaign.name,
                    campaign.gmName ? t("gm", { name: campaign.gmName }) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : t("notebookPrivate")}
            </span>
            {campaign && (
              <label className="ml-auto md:hidden">
                <span className="sr-only">{t("sessionPicker")}</span>
                <select
                  value={session}
                  onChange={(event) =>
                    setPicked({
                      campaignId: campaign.id,
                      session: Number(event.target.value),
                    })
                  }
                  className="h-10 rounded-lg border bg-card px-2 text-sm"
                >
                  {sessions.map((entry) => (
                    <option key={entry.session} value={entry.session}>
                      {t("session", { session: entry.session })}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </header>
        )}

        {page?.truncated && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            {t("truncated")}
          </p>
        )}

        {/* Le MJ reprend ou efface ses résumés d'ici, séances passées comprises. */}
        {[...recaps, ...(previousRecap ? [previousRecap] : [])].map((recap) => (
          <NoteCard
            key={recap.id}
            note={recap}
            label={
              recap.session !== session
                ? t("previously", { session: recap.session ?? 1 })
                : t("recapOf", { session: recap.session ?? 1 })
            }
          />
        ))}

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              "all",
              ...(campaign ? (["mine"] as const) : []),
              ...PLAYER_KINDS,
            ] as Filter[]
          ).map((value) => {
            const count =
              value === "all"
                ? inSession.filter((note) => note.kind !== "recap").length
                : value === "mine"
                  ? undefined
                  : (counts.get(value as JournalKind) ?? 0);
            if (value !== "all" && value !== "mine" && !count) return null;
            return (
              <Button
                key={value}
                type="button"
                variant={filter === value ? "secondary" : "outline"}
                size="sm"
                className="h-9 rounded-full"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value === "all"
                  ? t("all")
                  : value === "mine"
                    ? t("mine")
                    : t(`kinds.${value}`)}
                {count !== undefined && (
                  <span className="text-muted-foreground">{count}</span>
                )}
              </Button>
            );
          })}
          <label className="relative ml-auto">
            <span className="sr-only">{t("search")}</span>
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("search")}
              className="h-9 w-40 rounded-full border bg-card pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
        </div>

        <JournalStatus />
        <NoteComposer
          session={
            campaign && session !== campaign.currentSession
              ? session
              : undefined
          }
        />
        {page && listed.length === 0 && (
          <p className="px-1 text-sm text-muted-foreground">
            {campaign ? t("emptySession") : t("emptyNotebook")}
          </p>
        )}
        <div className="grid gap-2.5 lg:grid-cols-2">
          {listed.map((note) => (
            <NoteCard key={note.id} note={note} />
          ))}
        </div>
      </section>
    </div>
  );
}

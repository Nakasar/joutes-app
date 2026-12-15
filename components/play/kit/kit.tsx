"use client";

import "./kit.css";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import type { KitFeed } from "@/components/play/kit/useKitSoloGame";
import { useUndoKey } from "@/components/play/useUndoKey";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { KitChoice, KitJournalEntry, KitTextPart } from "@/lib/engine/kit/solo";

/** Le temps laissé à chaque ligne du récit, en millisecondes. */
const SPEEDS = { slow: 1700, normal: 1000, fast: 500, instant: 0 } as const;
export type KitSpeed = keyof typeof SPEEDS;

function readSpeed(storageKey: string): KitSpeed {
  try {
    const stored = window.localStorage.getItem(storageKey);
    return stored && stored in SPEEDS ? (stored as KitSpeed) : "normal";
  } catch {
    return "normal";
  }
}

export type KitTelling = {
  /** La ligne en train d'être racontée. */
  telling: KitJournalEntry | undefined;
  /** Combien de lignes attendent encore. */
  backlog: number;
  speed: KitSpeed;
  setSpeed: (speed: KitSpeed) => void;
  paused: boolean;
  setPaused: (paused: boolean) => void;
  skip: () => void;
};

/**
 * Le récit d'une partie, ligne après ligne : tant qu'il reste des lignes à
 * raconter, les robots attendent et la question est retenue. `minor` : les
 * évènements qui se lisent d'un coup d'œil et passent plus vite.
 */
export function useKitTelling<V, A>(feed: KitFeed<V, A>, speedKey: string, minor: Set<string>): KitTelling {
  const [speed, setSpeedState] = useState<KitSpeed>("normal");
  const [paused, setPaused] = useState(false);
  // Tout ce qui précède `cursor` a été raconté.
  const [cursor, setCursor] = useState(0);
  // Un coup annulé : la partie rouverte repart de zéro, le récit aussi.
  const [epoch, setEpoch] = useState(feed.epoch ?? 0);
  if ((feed.epoch ?? 0) !== epoch) {
    setEpoch(feed.epoch ?? 0);
    setCursor(0);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- le stockage n'existe que dans le navigateur
    setSpeedState(readSpeed(speedKey));
  }, [speedKey]);

  const setSpeed = (next: KitSpeed) => {
    setSpeedState(next);
    try {
      window.localStorage.setItem(speedKey, next);
    } catch {
      // Stockage refusé : le rythme vaut pour cette page.
    }
  };

  const from = Math.max(cursor, feed.toldFrom);
  const queue = speed === "instant" ? [] : feed.journal.filter((entry) => entry.key >= from);
  const telling = queue[0];
  const tellingKey = telling?.key;
  const tellingKind = telling?.kind;
  const backlog = queue.length;
  useEffect(() => {
    if (tellingKey === undefined || paused) return;
    const pace = SPEEDS[speed] * (minor.has(tellingKind ?? "") ? 0.45 : 1) * Math.min(1, 6 / backlog);
    const timer = window.setTimeout(() => setCursor(tellingKey + 1), Math.max(140, pace));
    return () => window.clearTimeout(timer);
  }, [tellingKey, tellingKind, backlog, speed, paused, minor]);

  const lastKey = feed.journal.length > 0 ? feed.journal[feed.journal.length - 1].key : -1;
  const skip = () => setCursor(lastKey + 1);
  const { hold } = feed;
  const busy = backlog > 0 || paused;
  useEffect(() => {
    hold(busy);
  }, [busy, hold]);

  return { telling, backlog, speed, setSpeed, paused, setPaused, skip };
}

/** Une phrase du moteur : les noms de cartes en valeur (cliquables si `onCard`), les noms des joueurs en couleur. */
export function KitRich({
  text,
  split,
  names,
  onCard,
}: {
  text: string;
  split: (text: string) => KitTextPart[];
  names: string[];
  onCard?: (code: string) => void;
}) {
  const parts = useMemo(() => split(text), [split, text]);
  return (
    <>
      {parts.map((part, index) => {
        if (part.card) {
          const code = part.card;
          return onCard ? (
            <button key={index} type="button" className="tk-cardname" onClick={() => onCard(code)}>
              {part.text}
            </button>
          ) : (
            <span key={index} className="tk-cardname">
              {part.text}
            </span>
          );
        }
        return <KitNames key={index} text={part.text} names={names} />;
      })}
    </>
  );
}

function KitNames({ text, names }: { text: string; names: string[] }) {
  const known = names.map((name, seat) => ({ name, seat })).filter((entry) => entry.name.length > 0);
  if (known.length === 0) return <>{text}</>;
  const out: ReactNode[] = [];
  let rest = text;
  let guard = 0;
  while (rest.length > 0 && guard++ < 50) {
    let best: { at: number; name: string; seat: number } | null = null;
    for (const entry of known) {
      const at = rest.indexOf(entry.name);
      if (at >= 0 && (best === null || at < best.at || (at === best.at && entry.name.length > best.name.length))) {
        best = { at, ...entry };
      }
    }
    if (!best) break;
    if (best.at > 0) out.push(rest.slice(0, best.at));
    out.push(
      <b key={out.length} className="tk-who" data-seat={best.seat}>
        {best.name}
      </b>,
    );
    rest = rest.slice(best.at + best.name.length);
  }
  if (rest) out.push(rest);
  return <>{out}</>;
}

/** La barre du haut : où en est la partie, le rythme du récit, l'abandon. */
export function KitBar({
  chips,
  tell,
  watching,
  over,
  onConcede,
  onUndo,
  children,
}: {
  chips: { label: string; hot?: boolean }[];
  tell: KitTelling;
  watching: boolean;
  over: boolean;
  onConcede: () => void;
  /** Annuler mon dernier coup (contre l'IA), quand il y en a un. */
  onUndo?: () => void;
  children?: ReactNode;
}) {
  const t = useTranslations("Games.Play");
  const [conceding, setConceding] = useState(false);
  const undo = !watching && !over && onUndo ? onUndo : null;
  useUndoKey(undo);
  return (
    <div className="tk-bar">
      {chips.map((chip) => (
        <span key={chip.label} className="tk-chip" data-hot={chip.hot || undefined}>
          {chip.label}
        </span>
      ))}
      {children}
      <span className="tk-sp" />
      <label className="tk-speed">
        <span>{t("pace.settings")}</span>
        <select value={tell.speed} onChange={(event) => tell.setSpeed(event.target.value as KitSpeed)}>
          {(Object.keys(SPEEDS) as KitSpeed[]).map((value) => (
            <option key={value} value={value}>
              {t(`pace.speed.${value}`)}
            </option>
          ))}
        </select>
      </label>
      {watching && !over && (
        <button type="button" className="tk-chip tk-chipbtn" onClick={() => tell.setPaused(!tell.paused)}>
          {tell.paused ? t("watch.resume") : t("watch.pause")}
        </button>
      )}
      {tell.backlog > 1 && (
        <button type="button" className="tk-chip tk-chipbtn" onClick={tell.skip}>
          {t("pace.skip")}
        </button>
      )}
      {undo && (
        <button type="button" className="tk-chip tk-chipbtn" title={t("undo.hint")} onClick={undo} data-play-undo>
          {t("undo.action")}
        </button>
      )}
      {!watching &&
        !over &&
        (conceding ? (
          <>
            <button
              type="button"
              className="tk-chip tk-chipbtn"
              data-danger
              onClick={() => {
                setConceding(false);
                onConcede();
              }}
            >
              {t("concede.yes")}
            </button>
            <button type="button" className="tk-chip tk-chipbtn" onClick={() => setConceding(false)}>
              {t("concede.no")}
            </button>
          </>
        ) : (
          <button type="button" className="tk-chip tk-chipbtn" onClick={() => setConceding(true)}>
            {t("concede.action")}
          </button>
        ))}
    </div>
  );
}

/** Le journal de la partie : la ligne en cours suit le récit. */
export function KitJournal({
  feed,
  tell,
  split,
  onCard,
  title,
}: {
  feed: { journal: KitJournalEntry[]; names: string[]; seat: number | null };
  tell: KitTelling;
  split: (text: string) => KitTextPart[];
  onCard: (code: string) => void;
  title: string;
}) {
  const end = useRef<HTMLDivElement | null>(null);
  const upTo = tell.telling ? tell.telling.key : Infinity;
  const lines = feed.journal.filter((entry) => entry.key <= upTo);
  const count = lines.length;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  const me = feed.seat ?? 0;
  return (
    <aside className="tk-journal" aria-label={title}>
      <h2>{title}</h2>
      <div className="tk-lines" role="log" aria-live="polite">
        {lines.slice(-120).map((entry) => (
          <p
            key={entry.key}
            className="tk-line"
            data-who={entry.seat === null ? undefined : entry.seat === me ? "me" : "other"}
            data-now={entry.key === tell.telling?.key || undefined}
          >
            <KitRich text={entry.text} split={split} names={feed.names} onCard={onCard} />
          </p>
        ))}
        <div ref={end} />
      </div>
    </aside>
  );
}

/** La question posée : son texte, une aide, et les choix qui ne sont portés par rien sur la table. */
export function KitPromptBar<A>({
  title,
  hint,
  loose,
  onPick,
  render,
  waiting,
}: {
  title: ReactNode;
  hint?: ReactNode;
  loose: KitChoice<A>[];
  onPick: (choice: KitChoice<A>) => void;
  /** L'habillage d'un choix : son texte, avec la vignette de sa carte s'il en désigne une. */
  render?: (choice: KitChoice<A>) => ReactNode;
  waiting?: boolean;
}) {
  return (
    <div className="tk-prompt" data-waiting={waiting || undefined}>
      <div className="tk-prompt-text">
        <strong>{title}</strong>
        {hint && <span>{hint}</span>}
      </div>
      {loose.length > 0 && (
        <div className="tk-prompt-actions">
          {loose.map((choice, index) => (
            <button key={index} type="button" className="tk-btn" data-plain={index > 0 || undefined} onClick={() => onPick(choice)}>
              {render ? render(choice) : choice.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Plusieurs choix portés par la même carte : on demande lequel. */
export function KitChoiceMenu<A>({
  title,
  choices,
  onPick,
  onClose,
}: {
  title: string;
  choices: KitChoice<A>[] | null;
  onPick: (choice: KitChoice<A>) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={choices !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{title}</DialogDescription>
        <div className="flex flex-col gap-2">
          {(choices ?? []).map((choice, index) => (
            <button key={index} type="button" className="tk-menuitem" onClick={() => onPick(choice)}>
              {choice.label}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Une carte en grand, avec son texte et ce que la table sait d'elle. */
export function KitInspect({
  open,
  onClose,
  name,
  image,
  text,
  facts,
  note,
  ratio,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  image?: string;
  text?: string;
  facts?: { label: string; value: ReactNode }[];
  note?: string;
  /** Largeur sur hauteur de la carte. */
  ratio: number;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription className="sr-only">{name}</DialogDescription>
        <div className="tk-inspect">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- image d'un CDN de cartes, de taille inconnue
            <img src={image} alt={name} style={{ aspectRatio: String(ratio) }} />
          ) : (
            <div className="tk-inspect-blank" style={{ aspectRatio: String(ratio) }}>
              {name}
            </div>
          )}
          <div className="tk-inspect-body">
            {facts && facts.length > 0 && (
              <dl>
                {facts.map((fact) => (
                  <div key={fact.label}>
                    <dt>{fact.label}</dt>
                    <dd>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {text && <p className="tk-inspect-text">{text}</p>}
            {note && <p className="tk-inspect-note">{note}</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Une pile de cartes ouverte : défausse, recycle bin, zone de score. */
export function KitPile({
  title,
  open,
  onClose,
  empty,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  empty: string;
  children: ReactNode[];
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{title}</DialogDescription>
        {children.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : <div className="tk-pile">{children}</div>}
      </DialogContent>
    </Dialog>
  );
}

/** L'annonce du résultat, avec ce qui la suit (rejouer, retour à l'accueil). */
export function KitResultBanner({ title, reason, children }: { title: string; reason?: string; children?: ReactNode }) {
  return (
    <div className="tk-result" role="status">
      <strong>{title}</strong>
      {reason && <span>{reason}</span>}
      {children}
    </div>
  );
}

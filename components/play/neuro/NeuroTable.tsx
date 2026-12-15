"use client";

import "./neuro-table.css";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import {
  KitBar,
  KitChoiceMenu,
  KitInspect,
  KitJournal,
  KitPile,
  KitPromptBar,
  KitResultBanner,
  KitRich,
  useKitTelling,
} from "@/components/play/kit/kit";
import { CardZoom, zoomProps } from "@/components/play/CardZoom";
import { useSpaceKey } from "@/components/play/useSpaceKey";
import { KIT_BOT_STUCK, type KitFeed } from "@/components/play/kit/useKitSoloGame";
import { NEURO_SPEED_STORAGE_KEY } from "@/components/play/neuro/neuro-save";
import { groupKitChoices } from "@/lib/engine/kit/choices";
import { nameSplitter, type KitChoice } from "@/lib/engine/kit/solo";
import { NEURO_FACTION_HEX, type NeuroTableCard, type NeuroTableCards } from "@/lib/engine/neuro/cards";
import {
  itemKey,
  NEURO_STEPS,
  neuroBoard,
  neuroClickable,
  neuroSubjectOf,
  objKey,
  playerKey,
} from "@/lib/engine/neuro/table";
import type { NeuroAction, NeuroCardRef, NeuroItem, NeuroPerm, NeuroPlayer, NeuroView } from "@/lib/engine/neuro/types";

/** Les lignes qui se lisent d'un coup d'œil : elles passent plus vite. */
const MINOR_EVENTS = new Set(["Moved", "StepStarted", "Passed", "RamRun", "Ran", "Health", "Resolving", "Rolled"]);

/** Largeur sur hauteur d'une carte du jeu. */
const RATIO = 360 / 505;

/** Au-delà, les RAM s'écrivent en chiffres plutôt qu'en pastilles. */
const MAX_PIPS = 12;

type Pile = { kind: "bin" | "purge"; seat: number };

type NeuroTableProps = {
  feed: KitFeed<NeuroView, NeuroAction>;
  cards: NeuroTableCards;
  /** Ce qui suit l'annonce du résultat : rejouer, retour à l'accueil. */
  afterResult?: ReactNode;
};

/**
 * La table de NeuroScape, en duel : pour chaque joueur son Mainframe, ses RAM
 * et ses personnages avec ce qui leur est attaché ; entre les deux, le cache,
 * où attend ce qui a été joué. Ce que le moteur permet est cerclé.
 */
export function NeuroTable({ feed, cards, afterResult }: NeuroTableProps) {
  const t = useTranslations("Games.Play");
  const tn = useTranslations("Games.PlayNeuro");
  const [inspect, setInspect] = useState<string | null>(null);
  const [pile, setPile] = useState<Pile | null>(null);
  const [menu, setMenu] = useState<KitChoice<NeuroAction>[] | null>(null);
  const tell = useKitTelling(feed, NEURO_SPEED_STORAGE_KEY, MINOR_EVENTS);

  const view = feed.update?.view ?? null;
  const prompt = feed.update?.prompt ?? null;
  const watching = feed.seat === null;
  const me = feed.seat ?? 0;

  const split = useMemo(
    () => nameSplitter(Object.values(cards).map((card): [string, string] => [card.name, card.code])),
    [cards],
  );
  const { bySubject, loose } = useMemo(
    () => groupKitChoices(prompt, neuroSubjectOf, view ? neuroClickable(view, me) : new Set<string>()),
    [prompt, view, me],
  );

  // Espace : passer un swift check sans y répondre.
  const swiftPass =
    !watching && prompt?.kind === "Swift" && tell.backlog === 0 && !tell.paused
      ? prompt.choices.find((choice) => choice.action === "Pass")
      : undefined;
  useSpaceKey(
    swiftPass
      ? () => {
          setMenu(null);
          feed.act(swiftPass.action);
        }
      : null,
  );

  if (feed.status === "loading" || !view) {
    return (
      <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
        {feed.status === "error" ? (feed.error ?? t("status.error")) : t("status.loading")}
      </p>
    );
  }

  const rival = view.players.length > 1 ? (me + 1) % view.players.length : me;
  const names = view.players.map((_, seat) => feed.names[seat] ?? `J${seat + 1}`);
  // Tant que la table raconte, la question attend.
  const asking = prompt !== null && tell.backlog === 0 && !tell.paused;
  const over = view.result !== null;

  const act = (action: NeuroAction) => {
    setMenu(null);
    feed.act(action);
  };
  const choicesOf = (key: string) => (asking ? bySubject.get(key) : undefined);
  /** Un clic sur ce que la table dessine : son choix, ses choix, ou la carte en grand. */
  const click = (key: string, look?: () => void) => {
    const choices = choicesOf(key);
    if (!choices) return look?.();
    if (choices.length === 1) return act(choices[0].action);
    setMenu(choices);
  };
  const who = (seat: number) => ({ "--who": seat === me ? "var(--tk-me)" : "var(--tk-other)" }) as React.CSSProperties;

  /** Une carte en jeu : sa force, ses blessures, ses RAM, ce qu'elle fait dans le combat. */
  const permCard = (perm: NeuroPerm, size: "field" | "gear") => {
    const key = objKey(perm.id);
    const card = perm.code ? cards[perm.code] : undefined;
    const can = Boolean(choicesOf(key));
    const character = card?.kind === "Character" || perm.zone === "Arena";
    const name = card?.name ?? perm.code ?? tn("hidden");
    return (
      <button
        key={key}
        type="button"
        className="neuro-card"
        data-size={size}
        data-can={can || undefined}
        data-running={perm.running || undefined}
        data-attacking={perm.attacking || undefined}
        data-blocking={perm.blocking !== null || undefined}
        aria-label={name}
        title={name}
        onClick={() => click(key, perm.code ? () => setInspect(perm.code) : undefined)}
      >
        <NeuroFace card={card} code={perm.code} hidden={perm.face_down && !perm.code} back={tn("hidden")} />
        {size === "field" && character && !perm.face_down && (
          <span className="neuro-stats" data-hurt={perm.damage > 0 || undefined}>
            {perm.atk}/{perm.def - perm.damage}
          </span>
        )}
        {size === "field" && perm.committed > 0 && <span className="neuro-ram">{perm.committed}</span>}
        {size === "field" && perm.psychosis > 0 && <span className="neuro-psy">{tn("tag.psychosis", { n: perm.psychosis })}</span>}
        {size === "field" && (perm.attacking || perm.blocking !== null) && (
          <span className="neuro-flag">{perm.attacking ? tn("tag.attacking") : tn("tag.blocking")}</span>
        )}
      </button>
    );
  };

  const side = (seat: number) => {
    const player = view.players[seat];
    const board = neuroBoard(view, seat);
    const mainframe = cards[player.mainframe];
    return (
      <div className="neuro-side" style={who(seat)} data-active={view.active === seat || undefined}>
        <div className="neuro-mf">
          <span className="neuro-label">{tn("zone.mainframe")}</span>
          <div className="neuro-mfrow">
            <button
              type="button"
              className="neuro-card"
              data-size="gear"
              title={mainframe?.name ?? player.mainframe}
              onClick={() => setInspect(player.mainframe)}
            >
              <NeuroFace card={mainframe} code={player.mainframe} back={tn("hidden")} />
            </button>
            {board.mainframe.map((perm) => permCard(perm, "gear"))}
          </div>
          <span className="neuro-quiet">
            {tn("stat.tier", { n: player.tiers })}
            {player.corruption > 0 ? ` · ${tn("stat.corruption", { n: player.corruption })}` : ""}
          </span>
        </div>
        <div className="neuro-chars">
          {board.characters.length === 0 && <span className="neuro-quiet">{tn("zone.noCharacters")}</span>}
          {board.characters.map((perm) => {
            const gear = board.attached.get(perm.id) ?? [];
            const words = [...perm.keywords, ...perm.counters.map(([name, n]) => `${name} ${n}`)];
            return (
              <div key={perm.id} className="neuro-unit">
                <div className="neuro-unitrow">
                  {permCard(perm, "field")}
                  {gear.length > 0 && <div className="neuro-gear">{gear.map((item) => permCard(item, "gear"))}</div>}
                </div>
                {words.length > 0 && <span className="neuro-kw">{words.join(" · ")}</span>}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const pips = (ready: number, used: number) =>
    ready + used > MAX_PIPS || ready + used === 0 ? (
      <b>
        {ready}/{ready + used}
      </b>
    ) : (
      <span className="neuro-pips" aria-label={`${ready}/${ready + used}`}>
        {Array.from({ length: ready + used }, (_, index) => (
          <i key={index} data-on={index < ready || undefined} />
        ))}
      </span>
    );

  const band = (player: NeuroPlayer, seat: number) => {
    const key = playerKey(seat);
    const can = Boolean(choicesOf(key));
    return (
      <div className="tk-band neuro-band" style={who(seat)} data-active={view.waiting === seat || undefined}>
        <button
          type="button"
          className="tk-name neuro-target"
          data-can={can || undefined}
          disabled={!can}
          onClick={() => click(key)}
        >
          {seat === me && !watching ? `${names[seat]} (${t("player.you")})` : names[seat]}
        </button>
        <span className="tk-stat neuro-life">
          <i>MF</i>
          {player.mf}
        </span>
        <span className="tk-stat neuro-life">
          <i>BF</i>
          {player.bf}
        </span>
        <span className="tk-stat">
          <i>RAM</i>
          {pips(player.ram_ready, player.ram_used)}
          {player.ram_committed > 0 && <em>{tn("stat.committed", { n: player.ram_committed })}</em>}
        </span>
        <span className="tk-stat">
          <i>{tn("stat.ramDeck")}</i>
          {player.ram_deck}
        </span>
        <span className="tk-stat">
          <i>{tn("stat.hand")}</i>
          {player.hand_count}
        </span>
        <span className="tk-stat">
          <i>{tn("stat.deck")}</i>
          {player.deck_count}
        </span>
        <button type="button" className="tk-stat" onClick={() => setPile({ kind: "bin", seat })}>
          <i>{tn("stat.bin")}</i>
          {player.bin.length}
        </button>
        {player.purge.length > 0 && (
          <button type="button" className="tk-stat" onClick={() => setPile({ kind: "purge", seat })}>
            <i>{tn("stat.purge")}</i>
            {player.purge.length}
          </button>
        )}
        {player.synergy
          .filter(([, n]) => n > 0)
          .map(([faction, n]) => (
            <span
              key={faction}
              className="neuro-syn"
              style={{ "--f": NEURO_FACTION_HEX[faction.toLowerCase()] ?? "#9aa" } as React.CSSProperties}
            >
              {faction} {n}
            </span>
          ))}
      </div>
    );
  };

  const cacheItem = (item: NeuroItem) => {
    const key = itemKey(item.id);
    const card = item.code ? cards[item.code] : undefined;
    const can = Boolean(choicesOf(key));
    return (
      <button
        key={key}
        type="button"
        className="neuro-item"
        style={who(item.ctrl)}
        data-can={can || undefined}
        onClick={() => click(key, item.code ? () => setInspect(item.code) : undefined)}
      >
        <span className="neuro-card" data-size="mini">
          <NeuroFace card={card} code={item.code} back={tn("hidden")} />
        </span>
        <span className="neuro-itemtext">
          <b>{card?.name ?? item.code ?? tn("hidden")}</b>
          <i>
            {names[item.ctrl]}
            {item.is_card ? (item.reversed ? ` · ${tn("tag.reversed")}` : "") : ` · ${tn("tag.ability")}`}
          </i>
        </span>
      </button>
    );
  };

  const stepIndex = NEURO_STEPS.findIndex((entry) => entry.steps.includes(view.step));
  const handOwner = view.players[me];
  const hand: NeuroCardRef[] = handOwner.hand ?? [];
  const rivalHand = view.players[rival].hand;

  const choiceBody = (choice: KitChoice<NeuroAction>) => {
    const card = choice.card ? cards[choice.card] : undefined;
    return (
      <>
        {card?.image && (
          <span className="neuro-thumb">
            {/* eslint-disable-next-line @next/next/no-img-element -- vignette d'un CDN de cartes */}
            <img src={card.image} alt="" />
          </span>
        )}
        <span>{choice.label}</span>
      </>
    );
  };

  const result = view.result;
  const winners = result?.winners ?? [];
  const resultTitle = !result
    ? ""
    : winners.length === 0
      ? t("result.draw")
      : !watching && winners.includes(me)
        ? t("result.won")
        : t("result.winner", { names: winners.map((seat) => names[seat]).join(", ") });

  const pilePlayer = pile ? view.players[pile.seat] : null;
  const pileCards: NeuroCardRef[] = pile && pilePlayer ? pilePlayer[pile.kind] : [];
  const inspected = inspect ? cards[inspect] : undefined;

  const handCard = (card: NeuroCardRef, size: "hand" | "mini") => {
    const key = objKey(card.id);
    const known = cards[card.code];
    const can = size === "hand" && Boolean(choicesOf(key));
    return (
      <button
        key={key}
        type="button"
        className="neuro-card"
        data-size={size}
        data-can={can || undefined}
        data-dim={(size === "hand" && asking && !can && bySubject.size > 0) || undefined}
        title={known?.name ?? card.code}
        onClick={() => (size === "hand" ? click(key, () => setInspect(card.code)) : setInspect(card.code))}
      >
        <NeuroFace card={known} code={card.code} back={tn("hidden")} />
      </button>
    );
  };

  return (
    <div className="tk-table neuro-table">
      <CardZoom />
      <KitBar
        chips={[
          { label: tn("turn", { turn: view.turn }) },
          { label: tn("turnOf", { name: names[view.active] ?? "" }), hot: true },
        ]}
        tell={tell}
        watching={watching}
        over={over}
        onConcede={() => act("Concede")}
        onUndo={feed.undo}
      />
      <ol className="neuro-steps" aria-label={tn("steps")}>
        {NEURO_STEPS.map((entry, index) => (
          <li key={entry.key} data-on={index === stepIndex || undefined} data-done={index < stepIndex || undefined}>
            {tn(`step.${entry.key}`)}
          </li>
        ))}
      </ol>
      <div className="tk-layout">
        <div className="tk-scene">
          {band(view.players[rival], rival)}
          {watching && rivalHand && <div className="neuro-minihand">{rivalHand.map((card) => handCard(card, "mini"))}</div>}
          <div className="neuro-arena">
            {side(rival)}
            <div className="neuro-cache">
              <span className="neuro-label">{tn("zone.cache")}</span>
              {view.cache.length === 0 ? (
                <span className="neuro-quiet">{tn("zone.cacheEmpty")}</span>
              ) : (
                <div className="neuro-cacherow">{view.cache.map(cacheItem)}</div>
              )}
            </div>
            {side(me)}
          </div>
          {band(view.players[me], me)}

          {result && tell.backlog === 0 ? (
            <KitResultBanner title={resultTitle} reason={result.reason}>
              {afterResult}
            </KitResultBanner>
          ) : asking && prompt ? (
            <KitPromptBar
              title={<KitRich text={prompt.text} split={split} names={names} />}
              hint={tn.has(`hint.${prompt.kind}`) ? tn(`hint.${prompt.kind}`) : undefined}
              loose={loose.filter((choice) => choice.action !== "Concede")}
              onPick={(choice) => act(choice.action)}
              render={choiceBody}
            />
          ) : (
            <KitPromptBar
              waiting
              title={
                tell.telling ? (
                  <KitRich text={tell.telling.text} split={split} names={names} />
                ) : tell.paused ? (
                  t("watch.paused")
                ) : (
                  t("prompt.waiting")
                )
              }
              loose={[]}
              onPick={() => undefined}
            />
          )}
          {feed.error && <p className="neuro-error">{feed.error === KIT_BOT_STUCK ? t("status.error") : feed.error}</p>}

          <div className="neuro-hand" aria-label={t("watch.handOf", { name: names[me] })}>
            {hand.length === 0 && <span className="neuro-quiet">{tn("hand.empty")}</span>}
            {hand.map((card) => handCard(card, "hand"))}
          </div>
        </div>
        <KitJournal feed={feed} tell={tell} split={split} onCard={setInspect} title={t("journal.title")} />
      </div>

      <KitChoiceMenu title={prompt?.text ?? ""} choices={menu} onPick={(choice) => act(choice.action)} onClose={() => setMenu(null)} />
      <KitInspect
        open={inspect !== null}
        onClose={() => setInspect(null)}
        name={inspected?.name ?? inspect ?? ""}
        image={inspected?.image}
        text={inspected?.text}
        ratio={RATIO}
        facts={
          inspected
            ? [
                { label: tn("inspect.kind"), value: tn(`kind.${inspected.kind}`) },
                ...(inspected.class && inspected.class !== "None" ? [{ label: tn("inspect.class"), value: inspected.class }] : []),
                ...(inspected.cost !== null ? [{ label: tn("inspect.cost"), value: inspected.cost }] : []),
                ...(inspected.atk !== null && inspected.def_value !== null
                  ? [{ label: tn("inspect.stats"), value: `${inspected.atk}/${inspected.def_value}` }]
                  : []),
                ...(inspected.factions.length > 0 ? [{ label: tn("inspect.factions"), value: inspected.factions.join(", ") }] : []),
              ]
            : []
        }
        note={inspected && !inspected.playable ? tn("inspect.unsupported") : undefined}
      />
      <KitPile
        title={pile ? tn(`pile.${pile.kind}`, { name: names[pile.seat] }) : ""}
        open={pile !== null}
        onClose={() => setPile(null)}
        empty={tn("pile.empty")}
      >
        {pileCards.map((card) => handCard(card, "mini"))}
      </KitPile>
    </div>
  );
}

/** La face d'une carte : son illustration, ou son nom et son coût quand elle manque ; le dos pour une carte cachée. */
function NeuroFace({
  card,
  code,
  hidden,
  back,
}: {
  card: NeuroTableCard | undefined;
  code: string | null;
  hidden?: boolean;
  back: string;
}) {
  if (hidden || (!card && !code)) return <span className="neuro-back">{back}</span>;
  if (card?.image) {
    // eslint-disable-next-line @next/next/no-img-element -- image d'un CDN de cartes
    return <img className="neuro-art" src={card.image} alt="" loading="lazy" {...zoomProps(card.image)} />;
  }
  return (
    <span className="neuro-drawn">
      {card && card.cost !== null && <b>{card.cost}</b>}
      <span>{card?.name ?? code ?? ""}</span>
    </span>
  );
}

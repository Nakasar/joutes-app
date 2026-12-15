"use client";

import "./dnp-table.css";

import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { CardZoom, zoomProps } from "@/components/play/CardZoom";
import { DNP_SPEED_STORAGE_KEY } from "@/components/play/dnp/dnp-save";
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
import { KIT_BOT_STUCK, type KitFeed } from "@/components/play/kit/useKitSoloGame";
import { DNP_CLASS_NAME, DNP_WHEEL, type DnpTableCard, type DnpTableCards } from "@/lib/engine/dnp/cards";
import { cardKey, dieKey, dnpClickable, dnpStage, dnpSubjectOf, dominant, ESBROUFE_KEY } from "@/lib/engine/dnp/table";
import type { DnpAction, DnpCardRef, DnpFieldCard, DnpPlayer, DnpView } from "@/lib/engine/dnp/types";
import { groupKitChoices } from "@/lib/engine/kit/choices";
import { nameSplitter, type KitChoice } from "@/lib/engine/kit/solo";

/** Les lignes qui se lisent d'un coup d'œil : elles passent plus vite. */
const MINOR_EVENTS = new Set(["drew", "shuffled", "initiative", "dealt", "placed"]);

/** Largeur sur hauteur d'une carte du jeu. */
const RATIO = 224 / 352;

type Pile = { kind: "discard" | "destroyed" | "score"; seat: number };

type DnpTableProps = {
  feed: KitFeed<DnpView, DnpAction>;
  cards: DnpTableCards;
  /** Ce qui suit l'annonce du résultat : rejouer, retour à l'accueil. */
  afterResult?: ReactNode;
};

/**
 * La table de Donjon & Procrastination, en duel : pour chaque joueur sa zone
 * de score, son Combattant, son Renfort, ses dés et sa valeur totale ; entre
 * les deux, la roue de dominance. Ce que le moteur permet est cerclé.
 */
export function DnpTable({ feed, cards, afterResult }: DnpTableProps) {
  const t = useTranslations("Games.Play");
  const td = useTranslations("Games.PlayDnp");
  const [inspect, setInspect] = useState<string | null>(null);
  const [pile, setPile] = useState<Pile | null>(null);
  const [menu, setMenu] = useState<KitChoice<DnpAction>[] | null>(null);
  const tell = useKitTelling(feed, DNP_SPEED_STORAGE_KEY, MINOR_EVENTS);

  const view = feed.update?.view ?? null;
  const prompt = feed.update?.prompt ?? null;
  const watching = feed.seat === null;
  const me = feed.seat ?? 0;

  const split = useMemo(
    () => nameSplitter(Object.values(cards).map((card): [string, string] => [card.name, card.code])),
    [cards],
  );
  const codeByDef = useMemo(() => new Map(Object.values(cards).map((card) => [card.def, card.code])), [cards]);
  // La manche que le récit raconte encore, quand la vue est déjà plus loin.
  const tellingKey = tell.telling?.key;
  const stage = useMemo(() => {
    if (tellingKey === undefined || !view) return null;
    const told = feed.journal.filter((entry) => entry.key <= tellingKey).map((entry) => entry.event);
    const replayed = dnpStage(told, view.players.length, (def) => codeByDef.get(def));
    return replayed && (replayed.round !== view.round || view.phase === "over") ? replayed : null;
  }, [tellingKey, view, feed.journal, codeByDef]);
  const { bySubject, loose } = useMemo(
    () => groupKitChoices(prompt, dnpSubjectOf, view ? dnpClickable(view, me) : new Set<string>()),
    [prompt, view, me],
  );

  if (feed.status === "loading" || !view) {
    return (
      <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
        {feed.status === "error" ? (feed.error ?? t("status.error")) : t("status.loading")}
      </p>
    );
  }

  const rival = view.players.length > 1 ? (me + 1) % view.players.length : me;
  const mine = view.players[me];
  const theirs = view.players[rival];
  const names = view.players.map((player) => player.name);
  // Tant que la table raconte, la question attend.
  const asking = prompt !== null && tell.backlog === 0 && !tell.paused;
  const over = view.result !== null;

  const act = (action: DnpAction) => {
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

  const face = (card: DnpTableCard | undefined, code: string | null) => <DnpFace card={card} code={code} />;

  const cardButton = (
    key: string,
    code: string | null,
    options: { size: "field" | "hand" | "mini"; back?: boolean; dim?: boolean; tag?: string; label?: string } = { size: "field" },
  ) => {
    const card = code ? cards[code] : undefined;
    const can = Boolean(choicesOf(key));
    const name = options.back && !code ? td("slot.hidden") : (card?.name ?? code ?? td("slot.hidden"));
    return (
      <button
        key={key}
        type="button"
        className="dnp-card"
        data-size={options.size}
        data-can={can || undefined}
        data-dim={options.dim || undefined}
        aria-label={options.label ? `${options.label} : ${name}` : name}
        title={name}
        onClick={() => click(key, code ? () => setInspect(code) : undefined)}
      >
        {options.back && !code ? <span className="dnp-back">{td("slot.hidden")}</span> : face(card, code)}
        {options.back && code && <span className="dnp-veil">{td("slot.hiddenMine")}</span>}
        {options.tag && <span className="dnp-tag">{options.tag}</span>}
      </button>
    );
  };

  const fieldSlot = (player: DnpPlayer, entry: DnpFieldCard, index: number) => {
    const card = entry.code ? cards[entry.code] : undefined;
    const key = entry.id !== null ? cardKey(entry.id) : `hidden-${index}`;
    const cls = card ? DNP_CLASS_NAME[card.class] : "";
    const sub =
      entry.face_up && entry.value !== null ? `${cls} ${entry.value}`.trim() : entry.face_up ? cls : td("slot.placed");
    return (
      <div key={key} className="dnp-slot">
        <span className="dnp-label">{td(`role.${entry.role}`)}</span>
        {cardButton(key, entry.code, {
          size: "field",
          back: !entry.face_up,
          tag: entry.doubled && entry.face_up ? td("doubled") : undefined,
          label: td(`role.${entry.role}`),
        })}
        <span className="dnp-sub">{sub}</span>
      </div>
    );
  };

  const emptySlot = (role: "fighter" | "support", hot: boolean) => (
    <div key={`empty-${role}`} className="dnp-slot">
      <span className="dnp-label">{td(`role.${role}`)}</span>
      <span className="dnp-empty" data-hot={hot || undefined}>
        {td(`slot.${role}`)}
      </span>
      <span className="dnp-sub">{hot ? td("slot.yours") : ""}</span>
    </div>
  );

  const lane = (player: DnpPlayer, seat: number) => {
    const own = seat === me && !watching;
    const staged = stage?.sides[seat];
    const field = staged?.field ?? player.field;
    const dice = staged?.dice ?? player.dice;
    const hasFighter = field.some((entry) => entry.role === "fighter");
    const hasSupport = field.some((entry) => entry.role === "support");
    const early = !staged && (view.phase === "setup" || view.phase === "face_off" || view.phase === "support");
    const total = staged ? staged.total : hasFighter && field.some((entry) => entry.face_up) ? player.total : null;
    const who = seat === me ? "var(--tk-me)" : "var(--tk-other)";
    return (
      <div className="dnp-lane" style={{ "--who": who } as React.CSSProperties}>
        <div className="dnp-score">
          <button type="button" className="dnp-label dnp-linklabel" onClick={() => setPile({ kind: "score", seat })}>
            {td("zone.score", { count: player.score.length })}
          </button>
          <div className="dnp-scorecards">
            {player.score.slice(-6).map((card) => cardButton(cardKey(card.id), card.code, { size: "mini" }))}
          </div>
        </div>
        <div className="dnp-field">
          {!hasFighter && emptySlot("fighter", own && asking && prompt?.kind === "fighter")}
          {field.map((entry, index) => fieldSlot(player, entry, index))}
          {!hasSupport && early && emptySlot("support", own && asking && prompt?.kind === "support")}
        </div>
        <div className="dnp-dice">
          <span className="dnp-label">{td("zone.dice")}</span>
          <div className="dnp-dicerow">
            {dice.length === 0 ? (
              <span className="dnp-quiet">{td("zone.notRolled")}</span>
            ) : (
              dice.map((die, index) => {
                const key = dieKey(seat, index);
                const can = !staged && Boolean(choicesOf(key));
                return (
                  <button
                    key={index}
                    type="button"
                    className="dnp-die"
                    data-can={can || undefined}
                    data-off={die.cancelled || undefined}
                    disabled={!can}
                    aria-label={td("zone.die", { name: player.name, face: die.face })}
                    onClick={() => click(key)}
                  >
                    {die.face}
                  </button>
                );
              })
            )}
          </div>
        </div>
        <div className="dnp-total">
          <span className="dnp-label">{td("zone.total")}</span>
          <strong>{total ?? "?"}</strong>
          <span className="dnp-quiet">{dice.length === 0 ? td("zone.beforeDice") : td("zone.withDice")}</span>
        </div>
      </div>
    );
  };

  const band = (player: DnpPlayer, seat: number) => {
    const flags = (["no_support", "no_more_plays", "immune", "muted"] as const).filter((flag) => player[flag]);
    return (
      <div
        className="tk-band"
        style={{ "--who": seat === me ? "var(--tk-me)" : "var(--tk-other)" } as React.CSSProperties}
        data-active={view.waiting === seat || undefined}
      >
        <span className="tk-name">{seat === me && !watching ? `${player.name} (${t("player.you")})` : player.name}</span>
        <span className="tk-stat">
          <i>{td("stat.hand")}</i>
          {player.hand_count}
        </span>
        <span className="tk-stat">
          <i>{td("stat.deck")}</i>
          {player.deck_count}
        </span>
        <button type="button" className="tk-stat" onClick={() => setPile({ kind: "discard", seat })}>
          <i>{td("stat.discard")}</i>
          {player.discard.length}
        </button>
        {player.destroyed.length > 0 && (
          <button type="button" className="tk-stat" onClick={() => setPile({ kind: "destroyed", seat })}>
            <i>{td("stat.destroyed")}</i>
            {player.destroyed.length}
          </button>
        )}
        <span className="tk-stat">
          <i>{td("stat.points")}</i>
          {player.points}
        </span>
        {flags.map((flag) => (
          <span key={flag} className="tk-chip" data-hot>
            {td(`flag.${flag}`)}
          </span>
        ))}
      </div>
    );
  };

  // La roue de dominance : les classes des deux Combattants révélés.
  const classOfFighter = (player: DnpPlayer) => {
    const fighter = player.field.find((entry) => entry.role === "fighter" && entry.face_up && entry.code);
    return fighter?.code ? cards[fighter.code]?.class : undefined;
  };
  const strong = dominant(classOfFighter(mine), classOfFighter(theirs));
  const wheel = (
    <div className="dnp-wheel">
      <span className="dnp-label">{td("wheel.title")}</span>
      <span className="dnp-wheelrow">
        {[...DNP_WHEEL, DNP_WHEEL[0]].map((cls, index) => (
          <span key={index} className="dnp-wheelstep">
            {index > 0 && <i>{td("wheel.beats")}</i>}
            <span className="dnp-class" data-on={(strong === cls && index < DNP_WHEEL.length) || undefined}>
              {DNP_CLASS_NAME[cls]}
            </span>
          </span>
        ))}
      </span>
      <span className="dnp-wheeltext">
        {strong ? td("wheel.wins", { name: DNP_CLASS_NAME[strong as keyof typeof DNP_CLASS_NAME] }) : td("wheel.rule")}
      </span>
    </div>
  );

  const hand = watching ? (view.players[0].hand ?? []) : (mine.hand ?? []);
  const handOwner = watching ? view.players[0] : mine;
  const bluffs = choicesOf(ESBROUFE_KEY);

  const choiceBody = (choice: KitChoice<DnpAction>) => {
    const card = choice.card ? cards[choice.card] : undefined;
    return (
      <>
        {card?.image && (
          <span className="dnp-thumb">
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
  const pileCards: DnpCardRef[] = pile && pilePlayer ? pilePlayer[pile.kind] : [];
  const inspected = inspect ? cards[inspect] : undefined;

  return (
    <div className="tk-table dnp-table">
      <CardZoom />
      <KitBar
        chips={[
          { label: td("round", { round: stage?.round ?? view.round }) },
          ...(stage ? [] : [{ label: td(`phase.${view.phase}`), hot: true }]),
        ]}
        tell={tell}
        watching={watching}
        over={over}
        onConcede={() => act({ type: "concede" })}
        onUndo={feed.undo}
      />
      <div className="tk-layout">
        <div className="tk-scene">
          {band(theirs, rival)}
          {watching && theirs.hand && (
            <div className="dnp-minihand">{theirs.hand.map((card) => cardButton(cardKey(card.id), card.code, { size: "mini" }))}</div>
          )}
          <div className="dnp-arena">
            {lane(theirs, rival)}
            {wheel}
            {lane(mine, me)}
          </div>
          {band(mine, me)}

          {result && tell.backlog === 0 ? (
            <KitResultBanner title={resultTitle} reason={result.reason}>
              {afterResult}
            </KitResultBanner>
          ) : asking && prompt ? (
            <KitPromptBar
              title={<KitRich text={prompt.text} split={split} names={names} />}
              hint={td.has(`hint.${prompt.kind}`) ? td(`hint.${prompt.kind}`) : undefined}
              loose={loose.filter((choice) => choice.action.type !== "concede")}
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
          {feed.error && <p className="dnp-error">{feed.error === KIT_BOT_STUCK ? t("status.error") : feed.error}</p>}

          <div className="dnp-hand" aria-label={t("watch.handOf", { name: handOwner.name })}>
            {hand.length === 0 && <span className="dnp-quiet">{td("hand.empty")}</span>}
            {hand.map((card) =>
              cardButton(cardKey(card.id), card.code, {
                size: "hand",
                dim: asking && !bySubject.has(cardKey(card.id)) && bySubject.size > 0,
              }),
            )}
            <span className="dnp-handsep" aria-hidden />
            <button
              type="button"
              className="dnp-card"
              data-size="hand"
              data-can={Boolean(bluffs) || undefined}
              data-dim={!bluffs || undefined}
              title={cards[handOwner.esbroufe]?.name ?? td("esbroufe.title")}
              onClick={() => (bluffs ? act(bluffs[0].action) : setInspect(handOwner.esbroufe))}
            >
              {face(cards[handOwner.esbroufe], handOwner.esbroufe)}
            </button>
            <span className="dnp-esbnote">
              <strong>{td("esbroufe.title")}</strong>
              {td("esbroufe.hint")}
            </span>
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
        ratio={inspected?.image ? 1 : RATIO}
        facts={
          inspected
            ? [
                { label: td("inspect.class"), value: DNP_CLASS_NAME[inspected.class] },
                ...(inspected.value !== null ? [{ label: td("inspect.value"), value: inspected.value }] : []),
                ...(inspected.rarity ? [{ label: td("inspect.rarity"), value: inspected.rarity }] : []),
              ]
            : []
        }
        note={inspected && !inspected.playable ? td("inspect.unsupported") : undefined}
      />
      <KitPile
        title={pile && pilePlayer ? td(`pile.${pile.kind}`, { name: pilePlayer.name }) : ""}
        open={pile !== null}
        onClose={() => setPile(null)}
        empty={td("pile.empty")}
      >
        {pileCards.map((card) => (
          <button key={card.id} type="button" className="dnp-card" data-size="hand" title={cards[card.code]?.name ?? card.code} onClick={() => setInspect(card.code)}>
            {face(cards[card.code], card.code)}
          </button>
        ))}
      </KitPile>
    </div>
  );
}

/**
 * La face d'une carte. Les illustrations du catalogue sont carrées, la carte
 * au centre : on n'en montre que la carte. Sans illustration, la carte est
 * dessinée : classe, valeur, nom.
 */
function DnpFace({ card, code }: { card: DnpTableCard | undefined; code: string | null }) {
  if (card?.image) {
    return (
      <span className="dnp-clip">
        {/* eslint-disable-next-line @next/next/no-img-element -- image d'un CDN de cartes */}
        <img className="dnp-art" src={card.image} alt="" loading="lazy" {...zoomProps(card.image, false, 1)} />
      </span>
    );
  }
  return (
    <span className="dnp-drawn" data-class={card?.class}>
      {card && card.value !== null && <b>{card.value}</b>}
      <i>{card ? DNP_CLASS_NAME[card.class] : ""}</i>
      <span>{card?.name ?? code ?? ""}</span>
    </span>
  );
}

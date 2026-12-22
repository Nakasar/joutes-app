"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Bot, Eye } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { DeckPicker, type PickerDeck } from "@/components/play/DeckPicker";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { drawForgedDeck } from "@/lib/engine/forged";
import { readKitSave, writeKitSave, type KitRecord, type KitSave } from "@/lib/engine/kit/solo";
import type { BotDeckChoice, DeckChoice } from "@/lib/engine/tables";
import { BOT_LEVELS, type BotLevel } from "@/lib/engine/types";
import { cn } from "@/lib/utils";

const SEAT_COLORS = ["#2bb7dc", "#e0566b"];

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31) + 1;
}

function pickRandom<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

type Opponent = "ai" | "watch";

export type KitLobbyData<D> = {
  signedIn: boolean;
  name: string | null;
  /** Mes decks, puis ceux partagés dans mes groupes, puis les publics les plus aimés. */
  decks: D[];
  /** Les cartes (codes du moteur) autour desquelles construire un deck automatique. */
  anchors: string[];
};

type KitLobbyProps<D extends PickerDeck, L> = {
  /** Le slug du jeu au catalogue (« dnp »). */
  slug: string;
  storageKey: string;
  /** L'espace des textes propres au jeu (« Games.PlayDnp »). */
  words: "Games.PlayDnp" | "Games.PlayNeuro";
  load: () => Promise<{ ok: true; lobby: KitLobbyData<D> } | { ok: false }>;
  search: (query: string) => Promise<D[]>;
  /** Ce que la liste des decks lit d'une carte : nom, vignette, couleurs. */
  pickerCards: Record<string, { name: string; image?: string; domains?: string[] } | undefined>;
  colors: Record<string, string>;
  /** La liste du moteur d'un deck Joutes choisi. */
  listOf: (deck: D) => L | null;
  /** Un deck automatique autour de `anchor` (une Esbroufe, un Mainframe). */
  autoDeck: (anchor: string, seed: number) => Promise<L | null>;
  /** Les decks optimisés livrés avec le moteur, en JSON. */
  forgedDecks: () => Promise<string>;
  /** Fait vérifier la configuration par le moteur et rend le journal d'une partie neuve. */
  begin: (players: { name: string; deck: L }[], seed: number, bots: (BotLevel | null)[]) => Promise<KitRecord>;
  /** Ce que la colonne de droite dit du jeu. */
  about: ReactNode;
};

/** La page Jouer d'un jeu en duel contre l'IA : choisir les decks et le niveau de l'IA, ou reprendre une partie. */
export function KitLobby<D extends PickerDeck, L>({
  slug,
  storageKey,
  words,
  load,
  search,
  pickerCards,
  colors,
  listOf,
  autoDeck,
  forgedDecks,
  begin,
  about,
}: KitLobbyProps<D, L>) {
  const t = useTranslations("Games.Play");
  const tg = useTranslations(words);
  const router = useRouter();
  const [lobby, setLobby] = useState<KitLobbyData<D> | null>(null);
  const [failed, setFailed] = useState(false);
  const [opponent, setOpponent] = useState<Opponent>("ai");
  const [choice, setChoice] = useState<DeckChoice | null>(null);
  const [botDecks, setBotDecks] = useState<BotDeckChoice[]>([]);
  const [botLevels, setBotLevels] = useState<BotLevel[]>([]);
  const [found, setFound] = useState<Record<string, D>>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<KitSave | null>(null);

  useEffect(() => {
    let cancelled = false;
    void load().then((result) => {
      if (cancelled) return;
      if (result.ok) setLobby(result.lobby);
      else setFailed(true);
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- le stockage n'existe que dans le navigateur
    setSaved(readKitSave(storageKey));
    return () => {
      cancelled = true;
    };
  }, [load, storageKey]);

  const watching = opponent === "watch";

  if (failed) {
    return <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">{t("error.SERVER")}</p>;
  }
  if (!lobby) {
    return <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">{t("status.loading")}</p>;
  }

  const botDeckOf = (seat: number): BotDeckChoice => botDecks[seat] ?? { kind: "forged" };
  const botLevelOf = (seat: number): BotLevel => botLevels[seat] ?? "normal";
  const deckById = (id: string) => lobby.decks.find((deck) => deck.id === id) ?? found[id];

  /** La liste d'un deck choisi, telle que le moteur la veut. */
  const resolve = async (picked: BotDeckChoice | null): Promise<L | null> => {
    if (!picked) return null;
    if (picked.kind === "deck") {
      const deck = deckById(picked.deckId);
      return deck ? listOf(deck) : null;
    }
    if (picked.kind === "forged") return drawForgedDeck<L>(await forgedDecks());
    const anchor = picked.kind === "auto" ? picked.legend : pickRandom(lobby.anchors);
    return autoDeck(anchor, randomSeed());
  };

  const start = async () => {
    setBusy(true);
    try {
      const players: { name: string; deck: L }[] = [];
      const bots: (BotLevel | null)[] = [];
      if (!watching) {
        const deck = await resolve(choice);
        if (!deck) throw new Error(t("error.INVALID_DECK"));
        players.push({ name: lobby.name ?? t("lobby.you"), deck });
        bots.push(null);
      }
      for (let seat = players.length; seat < 2; seat++) {
        const deck = await resolve(botDeckOf(seat));
        if (!deck) throw new Error(t("error.INVALID_DECK"));
        players.push({ name: t("lobby.botName", { number: watching ? seat + 1 : seat }), deck });
        bots.push(botLevelOf(seat));
      }
      // Le moteur refuse ici une configuration qu'il ne sait pas jouer, avant de quitter la page.
      const record = await begin(players, randomSeed(), bots);
      writeKitSave(storageKey, { seat: watching ? null : 0, bots, record });
      router.push(`/games/${slug}/play/solo`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };

  const modes: { key: Opponent; icon: typeof Bot; title: string; hint: string }[] = [
    { key: "ai", icon: Bot, title: t("lobby.ai"), hint: t("lobby.aiHint") },
    { key: "watch", icon: Eye, title: t("lobby.watch"), hint: t("lobby.watchHint") },
  ];
  const texts = { auto: tg("lobby.deckAuto"), randomHint: tg("lobby.deckRandomHint"), search: tg("lobby.deckSearch") };

  const picker = (seat: number, name: string, bot: boolean) => (
    <DeckPicker<D>
      id={`${slug}-deck-${seat}`}
      srLabel={t("deck.of", { name })}
      decks={lobby.decks}
      legends={lobby.anchors}
      cards={pickerCards}
      colors={colors}
      texts={texts}
      search={search}
      value={bot ? botDeckOf(seat) : choice}
      allowRandom={bot}
      onChange={(next, deck) => {
        if (deck) setFound((previous) => ({ ...previous, [deck.id]: deck }));
        if (!bot) {
          if (next.kind !== "random" && next.kind !== "forged") setChoice(next);
          return;
        }
        setBotDecks((previous) => {
          const copy = [...previous];
          copy[seat] = next;
          return copy;
        });
      }}
      className="flex-1 basis-72"
    />
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <div className="flex flex-col gap-4">
        {saved && (
          <section className="flex flex-row flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/50 bg-card p-5">
            <div>
              <h2 className="font-semibold">{t(saved.seat === null ? "lobby.resumeWatchTitle" : "lobby.resumeTitle")}</h2>
              <p className="text-sm text-muted-foreground">
                {tg("lobby.resumeHint", {
                  players: saved.record.config.players.map((player) => player.name).join(" · "),
                  moves: saved.record.actions.length,
                })}
              </p>
            </div>
            <div className="flex flex-row flex-wrap gap-2">
              <Button asChild>
                <Link href={`/games/${slug}/play/solo`}>{t("lobby.resume")}</Link>
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  writeKitSave(storageKey, null);
                  setSaved(null);
                }}
              >
                {t("lobby.discard")}
              </Button>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
          <h2 className="font-semibold">{tg("lobby.whoTitle")}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {modes.map(({ key, icon: Icon, title, hint }) => (
              <button
                key={key}
                type="button"
                aria-pressed={opponent === key}
                onClick={() => setOpponent(key)}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border p-3 text-left transition hover:border-primary/60",
                  opponent === key && "border-primary bg-primary/10",
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <Icon className="size-4" aria-hidden />
                  {title}
                </span>
                <span className="text-xs text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>

          <ul className="flex flex-col">
            {!watching && (
              <SeatRow color={SEAT_COLORS[0]} name={lobby.name ?? t("lobby.you")} you={t("lobby.youBadge")}>
                {picker(0, lobby.name ?? t("lobby.you"), false)}
              </SeatRow>
            )}
            {[0, 1]
              .filter((seat) => watching || seat > 0)
              .map((seat) => {
                const name = t("lobby.botName", { number: watching ? seat + 1 : seat });
                return (
                  <SeatRow key={seat} color={SEAT_COLORS[seat]} name={name}>
                    {picker(seat, name, true)}
                    <div className="inline-flex overflow-hidden rounded-lg border" role="group" aria-label={t("lobby.levelOf", { name })}>
                      {BOT_LEVELS.map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={botLevelOf(seat) === value}
                          onClick={() =>
                            setBotLevels((previous) => {
                              const copy = [...previous];
                              copy[seat] = value;
                              return copy;
                            })
                          }
                          className={cn(
                            "min-h-9 px-3 text-xs transition",
                            botLevelOf(seat) === value ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t(`level.${value}`)}
                        </button>
                      ))}
                    </div>
                  </SeatRow>
                );
              })}
          </ul>

          {!lobby.signedIn && (
            <div className="flex flex-row flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{t("lobby.signInForDecks")}</span>
              <Button asChild size="sm" variant="outline">
                <Link href="/login">{t("lobby.signIn")}</Link>
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{tg("lobby.sets")}</p>

          <div className="flex flex-col gap-2">
            {watching && <p className="text-sm text-muted-foreground">{tg("lobby.watchInfo")}</p>}
            <div className="flex flex-row flex-wrap gap-2">
              <Button disabled={busy || (!watching && !choice)} onClick={start}>
                {watching ? t("lobby.startWatch") : t("lobby.startSolo")}
              </Button>
            </div>
            {saved && <p className="text-xs text-muted-foreground">{t("lobby.replaces")}</p>}
          </div>
        </section>
      </div>

      <aside className="flex flex-col gap-4">
        <section className="flex flex-col gap-2 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          <h2 className="font-semibold text-foreground">{t("lobby.aboutTitle")}</h2>
          {about}
        </section>
      </aside>
    </div>
  );
}

/** Une ligne de « Qui joue ? » : un siège, son deck et, pour une IA, son niveau. */
function SeatRow({ color, name, you, children }: { color: string; name: string; you?: string; children: ReactNode }) {
  return (
    <li className="flex flex-row flex-wrap items-center gap-3 border-t py-3 first:border-t-0">
      <span className="flex w-32 shrink-0 items-center gap-2">
        <span aria-hidden className="size-2.5 rounded-full" style={{ background: color }} />
        <span className="truncate font-semibold">{name}</span>
        {you && <span className="rounded-md bg-secondary px-1.5 text-[0.7rem]">{you}</span>}
      </span>
      {children}
    </li>
  );
}

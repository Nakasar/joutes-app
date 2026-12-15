"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { useKitSoloGame, type KitEngineTable, type KitFeed } from "@/components/play/kit/useKitSoloGame";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { readKitSave, writeKitSave, type KitSave } from "@/lib/engine/kit/solo";
import type { UndoGame } from "@/lib/engine/undo";

type KitSoloGameProps<V, A> = {
  /** L'adresse de la page Jouer du jeu (« /games/dnp/play »). */
  lobby: string;
  storageKey: string;
  open: (record: string, bots: string) => Promise<KitEngineTable>;
  /** Le jeu, pour savoir quelles réponses ouvrent un coup (annulation). */
  game: UndoGame;
  children: (feed: KitFeed<V, A>, afterResult: ReactNode) => ReactNode;
};

/**
 * Une partie contre l'IA, ou entre IA regardée en spectateur : gardée dans le
 * navigateur, reprise là où elle en était.
 */
export function KitSoloGame<V, A>({ lobby, storageKey, open, game, children }: KitSoloGameProps<V, A>) {
  const t = useTranslations("Games.Play");
  // `undefined` : pas encore lu (le stockage n'existe que dans le navigateur).
  const [save, setSave] = useState<KitSave | null | undefined>(undefined);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture du stockage après le montage, pour ne pas diverger du rendu serveur
    setSave(readKitSave(storageKey));
  }, [storageKey]);

  const feed = useKitSoloGame<V, A>(save ?? null, storageKey, open, game);

  if (save === undefined) {
    return <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">{t("status.loading")}</p>;
  }

  if (save === null) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-xl border bg-card p-8 text-center">
        <p className="text-muted-foreground">{t("solo.none")}</p>
        <Button asChild>
          <Link href={lobby}>{t("solo.toLobby")}</Link>
        </Button>
      </div>
    );
  }

  const replay = () => {
    // Mêmes decks, nouvelle graine : une autre partie.
    const next: KitSave = {
      ...save,
      record: { ...save.record, seed: Math.floor(Math.random() * 2 ** 31) + 1, actions: [] },
    };
    writeKitSave(storageKey, next);
    setSave(next);
  };

  const after = (
    <div className="flex flex-row flex-wrap justify-center gap-2">
      <Button onClick={replay}>{t("result.replay")}</Button>
      <Button variant="outline" asChild>
        <Link href={lobby} onClick={() => writeKitSave(storageKey, null)}>
          {t("result.toLobby")}
        </Link>
      </Button>
    </div>
  );

  // Une partie gardée que le moteur ne sait plus rouvrir (il a changé depuis).
  if (feed.status === "error" && !feed.update) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-xl border bg-card p-8 text-center">
        <p className="text-muted-foreground">{t("solo.broken")}</p>
        {after}
      </div>
    );
  }

  // Une clé par partie : « Rejouer » remonte la table, dont le récit repart de zéro.
  return <Fragment key={save.record.seed}>{children(feed, after)}</Fragment>;
}

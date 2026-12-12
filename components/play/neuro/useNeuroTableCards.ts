"use client";

import { useEffect, useState } from "react";

import type { NeuroTableCards } from "@/lib/engine/neuro/cards";
import { NEURO_ENGINE_VERSION } from "@/lib/engine/neuro/version";

/** Change quand la forme des cartes change : elle entre dans l'adresse, gardée une heure par le navigateur. */
const NEURO_TABLE_CARDS_SHAPE = 1;

let shared: Promise<NeuroTableCards> | undefined;

function fetchCards(): Promise<NeuroTableCards> {
  shared ??= fetch(`/api/games/neuro/play/cards?v=${NEURO_ENGINE_VERSION}.${NEURO_TABLE_CARDS_SHAPE}`).then((response) => {
    if (!response.ok) throw new Error(String(response.status));
    return response.json() as Promise<NeuroTableCards>;
  });
  shared.catch(() => {
    shared = undefined;
  });
  return shared;
}

const EMPTY: NeuroTableCards = {};

/** Les cartes de la table. Vide tant qu'elles ne sont pas arrivées : la table se joue avec les phrases du moteur. */
export function useNeuroTableCards(): NeuroTableCards {
  const [cards, setCards] = useState<NeuroTableCards>(EMPTY);
  useEffect(() => {
    let cancelled = false;
    fetchCards()
      .then((loaded) => {
        if (!cancelled) setCards(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return cards;
}

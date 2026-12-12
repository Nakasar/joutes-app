"use client";

import { useEffect, useState } from "react";

import type { DnpTableCards } from "@/lib/engine/dnp/cards";
import { DNP_ENGINE_VERSION } from "@/lib/engine/dnp/version";

/** Change quand la forme des cartes change : elle entre dans l'adresse, gardée une heure par le navigateur. */
const DNP_TABLE_CARDS_SHAPE = 1;

let shared: Promise<DnpTableCards> | undefined;

function fetchCards(): Promise<DnpTableCards> {
  shared ??= fetch(`/api/games/dnp/play/cards?v=${DNP_ENGINE_VERSION}.${DNP_TABLE_CARDS_SHAPE}`).then((response) => {
    if (!response.ok) throw new Error(String(response.status));
    return response.json() as Promise<DnpTableCards>;
  });
  shared.catch(() => {
    shared = undefined;
  });
  return shared;
}

const EMPTY: DnpTableCards = {};

/** Les cartes de la table. Vide tant qu'elles ne sont pas arrivées : la table se joue avec les phrases du moteur. */
export function useDnpTableCards(): DnpTableCards {
  const [cards, setCards] = useState<DnpTableCards>(EMPTY);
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

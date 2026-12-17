"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Portrait } from "@/components/characters/CreateCharacterDialog";
import { cn } from "@/lib/utils";
import type { CharacterSummary } from "@/lib/types/Character";

/** « new » : créer un personnage ensuite ; « later » : rien pour l'instant. */
export type CharacterPick = string | "new" | "later";

/**
 * Choisir la fiche à poser dans une campagne : un de mes personnages (du jeu
 * de la campagne d'abord, pas encore dans une autre campagne), en créer un, ou plus tard.
 */
export function CharacterChoice({ gameId, gameName, campaignId, value, onChange, allowNew = true }: { gameId?: string; gameName?: string; campaignId: string; value: CharacterPick; onChange: (pick: CharacterPick) => void; allowNew?: boolean }) {
  const t = useTranslations("Campaigns.characters");
  const [characters, setCharacters] = useState<CharacterSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/characters", { headers: { "x-joutes-locale": document.documentElement.lang || "fr" } })
      .then((response) => (response.ok ? response.json() : { characters: [] }))
      .then((data: { characters?: CharacterSummary[] }) => {
        if (cancelled) return;
        const list = (data.characters ?? []).filter((character) => character.campaignId !== campaignId && (!gameId || !character.gameId || character.gameId === gameId));
        // Ceux qui ne sont dans aucune campagne d'abord.
        list.sort((a, b) => Number(Boolean(a.campaignId)) - Number(Boolean(b.campaignId)));
        setCharacters(list);
      })
      .catch(() => setCharacters([]));
    return () => {
      cancelled = true;
    };
  }, [campaignId, gameId]);

  const options: { key: CharacterPick; label: string; hint?: string; character?: CharacterSummary }[] = [
    ...(characters ?? []).slice(0, 8).map((character) => ({
      key: character.id,
      label: character.name || t("unnamed"),
      hint: [character.subtitle, character.gameName, character.campaignName ? t("inCampaign", { name: character.campaignName }) : t("free")].filter(Boolean).join(" · "),
      character,
    })),
    ...(allowNew ? [{ key: "new" as const, label: gameName ? t("newFor", { game: gameName }) : t("new") }] : []),
    { key: "later" as const, label: t("later") },
  ];

  return (
    <div role="radiogroup" aria-label={t("label")} className="space-y-2">
      {characters === null && <p className="text-sm text-muted-foreground">{t("loading")}</p>}
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          role="radio"
          aria-checked={value === option.key}
          onClick={() => onChange(option.key)}
          className={cn("flex w-full items-center gap-3 rounded-xl border p-3 text-left transition", value === option.key ? "border-primary bg-primary/10" : "hover:border-primary/40")}
        >
          {option.character && <Portrait src={option.character.portrait} name={option.character.name} size="sm" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{option.label}</span>
            {option.hint && <span className="block truncate text-xs text-muted-foreground">{option.hint}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

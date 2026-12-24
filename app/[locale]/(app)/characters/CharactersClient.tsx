"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Archive, LayoutTemplate, Plus, Users, UsersRound, Wand2 } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { CharacterSummary, SheetTemplateInfo } from "@/lib/types/Character";
import { CreateCharacterDialog, type CampaignOption, type GroupOption } from "@/components/characters/CreateCharacterDialog";
import { CharacterCard } from "@/components/characters/CharacterCard";

export default function CharactersClient({
  userId,
  characters,
  archived,
  templates,
  campaigns,
  groups,
  pregens,
  canImport,
  game,
  initialCreating = false,
  initialCampaignId,
  wizardHref,
}: {
  userId: string;
  characters: CharacterSummary[];
  archived: CharacterSummary[];
  templates: SheetTemplateInfo[];
  campaigns: CampaignOption[];
  groups: GroupOption[];
  pregens: CharacterSummary[];
  canImport: boolean;
  /** Sur la page d'un jeu : la liste ne porte que ses personnages, le titre le nomme. */
  game?: { name: string };
  /** Ouvre la création d'emblée (« Créer un personnage » depuis la fiche du jeu). */
  initialCreating?: boolean;
  /** La campagne où poser la nouvelle fiche (« Créer un personnage » depuis une invitation). */
  initialCampaignId?: string;
  /** Assistant de création propre au jeu (questionnaires de Te Deum), s'il en a un. */
  wizardHref?: string;
}) {
  const t = useTranslations("Characters.list");
  const tc = useTranslations("Campaigns");
  const router = useRouter();
  const pathname = usePathname();
  const [creating, setCreating] = useState(initialCreating);
  // Déjà sur la page, le lien de la barre ne remonte pas le composant.
  useEffect(() => {
    if (initialCreating) setCreating(true);
  }, [initialCreating]);
  const [showArchived, setShowArchived] = useState(false);
  const list = showArchived ? archived : characters;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{game ? t("gameTitle", { game: game.name }) : t("title")}</h1>
          <p className="text-sm text-muted-foreground">
            {game ? (
              <>
                {t("gameSubtitle")}{" "}
                <Link href="/characters" className="text-primary hover:underline">
                  {t("allCharacters")}
                </Link>
              </>
            ) : (
              t("subtitle")
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/campaigns">
              <UsersRound /> {tc("title")}
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/characters/templates">
              <LayoutTemplate /> {t("templates")}
            </Link>
          </Button>
          {wizardHref && (
            <Button variant="secondary" asChild>
              <Link href={wizardHref}>
                <Wand2 /> {t("wizard")}
              </Link>
            </Button>
          )}
          <Button onClick={() => setCreating(true)}>
            <Plus /> {t("new")}
          </Button>
        </div>
      </div>

      {campaigns.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {campaigns.map((campaign) => (
            <Badge key={campaign.id} variant="secondary" className="gap-1">
              <Users className="size-3" /> {campaign.name} · {campaign.playGroupName || tc("friends")}
            </Badge>
          ))}
        </div>
      )}

      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <p className="font-medium">{showArchived ? t("emptyArchived") : t("empty")}</p>
          {!showArchived && <p className="mt-1 text-sm text-muted-foreground">{t("emptyHelp")}</p>}
          {!showArchived && (
            <Button className="mt-4" onClick={() => setCreating(true)}>
              <Plus /> {t("new")}
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((character) => (
            <CharacterCard key={character.id} character={character} href={`/characters/${character.id}`} />
          ))}
        </div>
      )}

      {(archived.length > 0 || showArchived) && (
        <Button variant="ghost" size="sm" onClick={() => setShowArchived((value) => !value)}>
          <Archive /> {showArchived ? t("hideArchived") : t("showArchived", { count: archived.length })}
        </Button>
      )}

      {pregens.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">{t("pregens")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pregens.slice(0, 6).map((character) => (
              <CharacterCard key={character.id} character={character} href={`/characters/${character.id}`} />
            ))}
          </div>
        </section>
      )}

      <CreateCharacterDialog
        open={creating}
        onOpenChange={(open) => {
          setCreating(open);
          // Refermée, la demande quitte l'adresse : le même lien peut la rouvrir.
          if (!open && initialCreating) router.replace(pathname, { scroll: false });
        }}
        userId={userId}
        templates={templates}
        campaigns={campaigns}
        groups={groups}
        defaultCampaignId={initialCampaignId && campaigns.some((campaign) => campaign.id === initialCampaignId) ? initialCampaignId : undefined}
        pregens={pregens}
        canImport={canImport}
      />
    </div>
  );
}

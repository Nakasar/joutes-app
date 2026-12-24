"use client";

import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DateTime } from "luxon";
import { ArrowLeft, Hammer, MessageSquare, Share2, Star, Trophy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button.tsx";
import { Link, useRouter } from "@/i18n/navigation.ts";
import { CostCurve } from "@/components/decks/DeckAnalysis.tsx";
import { DeckLegalityBadge, DeckSizeLabel, DeckVisibilityBadge } from "@/components/decks/DeckBadges.tsx";
import { DeckCardThumb } from "@/components/decks/DeckCardThumb.tsx";
import { DeckCoverImage } from "@/components/decks/DeckCover.tsx";
import { DeckZoneCards, DeckZonesSummary } from "@/components/decks/DeckZoneCards.tsx";
import { ShareDeckDialog } from "@/components/decks/ShareDeckDialog.tsx";
import { BusinessCardButton } from "@/components/decks/BusinessCardDialog.tsx";
import { DeckTournamentResults, type DeckResultView } from "@/components/decks/DeckTournamentResults.tsx";
import { DeckGroupsSection } from "./DeckGroupsSection.tsx";
import { DeckCommentsStandalone } from "@/components/decks/comments/DeckComments.tsx";
import type { CommentThreadPayload } from "@/lib/decks/comment-service.ts";
import { BuyDeckOnCardnexusButton, BuyDeckOnCardnexusHint } from "@/components/decks/BuyDeckOnCardnexusButton.tsx";
import { cn } from "@/lib/utils.ts";
import { zoneEntries, type DeckCardInfo } from "@/lib/decks/contents.ts";
import { resolveDeckCover } from "@/lib/decks/cover.ts";
import type { DeckCardnexusOrder } from "@/lib/decks/cardnexus-order.ts";
import type { DeckZone } from "@/lib/decks/zones.ts";
import type { Deck, DeckGuideSection, DeckMatchup, DeckVisibility } from "@/lib/types/Deck.ts";
import {
  DescriptionSection,
  GuideSection,
  MatchupsSection,
  SheetCard,
} from "./DeckSheetSections.tsx";
import { BackLink } from "@/components/navigation/BackLink.tsx";

type SheetTab = "description" | "guide" | "cards" | "comments";

const TABS: { key: SheetTab; label: string }[] = [
  { key: "description", label: "Description" },
  { key: "guide", label: "Guide" },
  { key: "cards", label: "Cartes" },
  { key: "comments", label: "Commentaires" },
];

/** L'onglet ouvert à l'arrivée : `?tab=comments` (lien de l'assistant, d'une notification) ouvre les commentaires. */
function initialTab(value: string | null): SheetTab {
  return TABS.find((entry) => entry.key === value)?.key ?? "description";
}

/** Les commentaires de la fiche : l'espace personnel, et le compte de chaque groupe où le deck est partagé. */
export type DeckSheetComments = {
  thread: CommentThreadPayload;
  viewerId: string;
  groups: { id: string; name: string; count: number }[];
};

/**
 * Fiche d'un deck, du point de vue de son auteur.
 *
 * C'est la page d'atterrissage d'un deck, pas l'éditeur : on y lit et on y
 * documente. Tout ce qui touche aux cartes passe par « Construire » — la
 * confusion entre lire un deck et le modifier est ce que cette refonte défait.
 *
 * Sous `lg`, la même matière se replie en trois onglets et une barre d'action
 * basse : un pouce n'atteint pas le haut d'un écran de téléphone.
 */
export function DeckSheet({
  deck,
  gameName,
  zones,
  catalog,
  isFavorited,
  exportCode,
  cardnexusOrder,
  comments,
  results = [],
}: {
  deck: Deck;
  gameName?: string;
  zones: DeckZone[];
  catalog: DeckCardInfo[];
  isFavorited: boolean;
  exportCode?: string;
  cardnexusOrder: DeckCardnexusOrder;
  comments?: DeckSheetComments;
  /** Mes résultats en tournoi liés à ce deck. */
  results?: DeckResultView[];
}) {
  const router = useRouter();
  const [description, setDescription] = useState(deck.description ?? "");
  const [guide, setGuide] = useState<DeckGuideSection[]>(deck.guide ?? []);
  const [matchups, setMatchups] = useState<DeckMatchup[]>(deck.matchups ?? []);
  const [visibility, setVisibility] = useState<DeckVisibility>(deck.visibility);
  const [favorited, setFavorited] = useState(isFavorited);
  const [favoritesCount, setFavoritesCount] = useState(deck.favoritesCount ?? 0);
  const [shareOpen, setShareOpen] = useState(false);
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<SheetTab>(() => initialTab(searchParams.get("tab")));

  const cardsById = useMemo(() => new Map(catalog.map((card) => [card.id, card])), [catalog]);
  // Le catalogue du deck est déjà là : la fiche montre donc l'illustration à
  // jour de la carte de couverture, et non l'adresse figée à l'enregistrement.
  const cover = resolveDeckCover(deck, cardsById);
  const updatedAt = DateTime.fromJSDate(new Date(deck.updatedAt)).setLocale("fr");
  // Une ligne de méta se construit de ce qui existe : un deck sans légende ni
  // format ne doit pas afficher les séparateurs de ce qu'il n'a pas.
  const metaLine = [
    deck.legendName,
    deck.domains?.length ? deck.domains.join(" / ") : undefined,
    deck.format,
    `modifié ${updatedAt.toRelative()}`,
  ]
    .filter(Boolean)
    .join(" · ");

  /**
   * Version serveur à jour : renvoyée à chaque enregistrement pour que le
   * serveur refuse d'écrire par-dessus celui d'un autre onglet. Une ref, le
   * prop ne revenant qu'au `router.refresh()`.
   */
  const versionRef = useRef(deck.version ?? 1);

  /**
   * Une seule porte pour tout ce qui s'enregistre depuis la fiche : chaque
   * section n'a pas à savoir comment on parle à l'API, ni comment on annonce un
   * échec.
   */
  const patch = async (payload: Record<string, unknown>): Promise<boolean> => {
    try {
      const response = await fetch(`/api/decks/${deck.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, expectedVersion: versionRef.current }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);

        // Un autre onglet a enregistré depuis. Rien n'a été écrit ; la version
        // fraîche est adoptée pour qu'un second essai, lui, s'applique.
        if (response.status === 409 && data?.deck) {
          versionRef.current = data.deck.version ?? versionRef.current;
          toast.warning("Ce deck a été enregistré ailleurs", {
            description: "Réessayez pour imposer votre version, ou rechargez la page.",
          });
          return false;
        }

        toast.error("Enregistrement impossible", {
          description: data?.error ?? "Le deck n'a pas pu être mis à jour.",
        });
        return false;
      }

      const saved = await response.json().catch(() => null);
      if (typeof saved?.version === "number") {
        versionRef.current = saved.version;
      }

      router.refresh();
      return true;
    } catch (error) {
      console.error("Error updating deck:", error);
      toast.error("Enregistrement impossible", { description: "Une erreur est survenue." });
      return false;
    }
  };

  const toggleFavorite = async () => {
    // Optimiste : l'étoile répond au clic, la requête suit. Un aller-retour
    // réseau pour un signet se remarquerait plus que l'erreur qu'il évite.
    const next = !favorited;
    setFavorited(next);
    setFavoritesCount((count) => Math.max(0, count + (next ? 1 : -1)));

    const response = await fetch(`/api/decks/${deck.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ favorite: next }),
    }).catch(() => null);

    if (!response?.ok) {
      setFavorited(!next);
      setFavoritesCount((count) => Math.max(0, count + (next ? -1 : 1)));
      toast.error("Favori non enregistré");
    }
  };

  const cards = deck.cards;
  const keyCards = useMemo(() => {
    // Les « cartes clés » sont les plus jouées du deck : la carte que l'on
    // ouvre en trois exemplaires dit mieux ce qu'est le deck que la première
    // de la liste.
    return zones
      .filter((zone) => zone.curve || zone.key === "legend" || zone.key === "champions")
      .flatMap((zone) => zoneEntries(cards, zone.key))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 3);
  }, [cards, zones]);

  const buildButton = (
    <Button asChild className="h-9 px-[18px] font-semibold">
      <Link href={`/decks/${deck.id}/edit`}>
        <Hammer />
        Construire
      </Link>
    </Button>
  );

  const descriptionCard = (
    <DescriptionSection
      description={description}
      onSaveAction={async (value) => {
        const ok = await patch({ description: value });
        if (ok) setDescription(value);
        return ok;
      }}
    />
  );

  const guideCard = (
    <GuideSection
      guide={guide}
      onSaveAction={async (value) => {
        const ok = await patch({ guide: value });
        if (ok) setGuide(value);
        return ok;
      }}
    />
  );

  const cardsCard = (
    <SheetCard
      title="Cartes du deck"
      meta={<DeckSizeLabel cards={cards} zones={zones} />}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href={`/decks/${deck.id}/edit`}>
            <Hammer />
            Construire
          </Link>
        </Button>
      }
    >
      <DeckZoneCards cards={cards} zones={zones} cardsById={cardsById} />
    </SheetCard>
  );

  // Les notes de l'auteur sur son deck, liées aux cartes. Les fils des groupes
  // restent dans leur groupe : la fiche n'en montre que le compte, et y mène.
  const commentOptions = useMemo(
    () =>
      [...new Set(zones.flatMap((zone) => zoneEntries(cards, zone.key).map((entry) => entry.cardId)))]
        .map((id) => ({ id, name: cardsById.get(id)?.name ?? id }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [cards, zones, cardsById]
  );
  const resultsCard = (
    <SheetCard
      title="Résultats en tournoi"
      className="gap-3 p-4"
      meta={<Trophy className="size-3.5 text-muted-foreground" aria-hidden />}
    >
      <DeckTournamentResults results={results} showVisibility />
      {results.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Liez ce deck à un résultat depuis l&apos;onglet Tournois de vos groupes de jeu.
        </p>
      )}
    </SheetCard>
  );

  const commentsCard = comments && (
    <SheetCard title="Commentaires" meta={<span className="text-xs text-muted-foreground">Vos notes, visibles de vous seul</span>}>
      {comments.groups.length > 0 && (
        <ul className="flex flex-col gap-2">
          {comments.groups.map((group) => (
            <li key={group.id}>
              <Link
                href={`/play-groups/${group.id}?view=decks&deck=${deck.id}`}
                className="flex items-center gap-2 rounded-lg border bg-background/40 px-3 py-2 text-sm hover:bg-accent"
              >
                <MessageSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  {group.count === 0
                    ? `Aucun commentaire dans ${group.name}`
                    : `${group.count} commentaire${group.count > 1 ? "s" : ""} dans ${group.name}`}
                </span>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">Ouvrir le fil</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <DeckCommentsStandalone
        initialThread={comments.thread}
        viewerId={comments.viewerId}
        deckOwnerId={deck.playerId}
        cards={commentOptions}
      />
    </SheetCard>
  );

  const matchupsCard = (
    <MatchupsSection
      matchups={matchups}
      editable
      onSaveAction={async (value) => {
        const ok = await patch({ matchups: value });
        if (ok) setMatchups(value);
        return ok;
      }}
    />
  );

  return (
    <div className="flex flex-col gap-6 pb-20 lg:pb-0">
      <header className="flex flex-col gap-3">
        <nav className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
          {/* Revient là d'où l'on vient (l'accueil, une recherche…), sinon à ses decks. */}
          <BackLink href="/decks" label="Mes decks" className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="size-3.5" />
          </BackLink>
          {gameName && <span>· {gameName}</span>}
        </nav>

        {/* La couverture ouvre la fiche, quand le deck en a une. Elle se
            choisit dans l'éditeur — la fiche la montre, elle ne l'édite pas,
            comme tout ce qui touche aux cartes. */}
        {cover.image && (
          <DeckCoverImage
            cover={cover}
            name={deck.name}
            rounded="rounded-xl"
            className="h-32 w-full border sm:h-44"
          />
        )}

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">{deck.name}</h1>
            <p className="text-sm text-muted-foreground">{metaLine}</p>
            <div className="flex flex-wrap items-center gap-2">
              <DeckVisibilityBadge visibility={visibility} />
              <DeckLegalityBadge cards={cards} zones={zones} />
              <DeckSizeLabel cards={cards} zones={zones} version={deck.version} />
            </div>
          </div>

          <div className="hidden flex-wrap items-center gap-2 lg:flex">
            <Button type="button" variant={favorited ? "default" : "outline"} onClick={toggleFavorite}>
              <Star className={favorited ? "fill-current" : undefined} />
              {favoritesCount}
            </Button>
            <Button type="button" variant="outline" onClick={() => setShareOpen(true)}>
              <Share2 />
              Partager
            </Button>
            <BusinessCardButton deckId={deck.id} deckName={deck.name} isPrivate={visibility === "private"} />
            {buildButton}
          </div>
        </div>

        {/* Téléphone : la barre basse est pleine, la carte de visite vient sous l'en-tête. */}
        <BusinessCardButton
          deckId={deck.id}
          deckName={deck.name}
          isPrivate={visibility === "private"}
          className="w-fit lg:hidden"
        />
      </header>

      {/* Bureau : la fiche et sa colonne d'appui. */}
      <div className="hidden gap-6 lg:grid lg:grid-cols-[minmax(320px,1fr)_minmax(260px,320px)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {descriptionCard}
          {cardsCard}
          {guideCard}
          {matchupsCard}
          {/* L'ancre de `?tab=comments#comments` sur grand écran, où tout est affiché. */}
          {commentsCard && <div id="comments" className="scroll-mt-4">{commentsCard}</div>}
        </div>

        <aside className="sticky top-[calc(var(--nav-top)+1rem)] flex flex-col gap-3">
          <SheetCard
            title="Contenu du deck"
            className="gap-3 p-4"
            meta={<DeckSizeLabel cards={cards} zones={zones} />}
          >
            <DeckZonesSummary cards={cards} zones={zones} />
            <Button asChild className="w-full">
              <Link href={`/decks/${deck.id}/edit`}>
                <Hammer />
                Construire
              </Link>
            </Button>
            <p className="text-xs text-muted-foreground">
              Ouvre l&apos;éditeur avec le catalogue et les zones.
            </p>
            <BuyDeckOnCardnexusButton order={cardnexusOrder} className="w-full" />
            <BuyDeckOnCardnexusHint order={cardnexusOrder} />
          </SheetCard>

          {keyCards.length > 0 && (
            <SheetCard title="Cartes clés" className="gap-3 p-4">
              <ul className="grid grid-cols-3 gap-2">
                {keyCards.map((entry) => {
                  const card = cardsById.get(entry.cardId);
                  return (
                    <li key={entry.cardId} className="flex flex-col gap-1">
                      <DeckCardThumb card={card} name={entry.cardId} />
                      <span className="truncate text-[11px]" title={card?.name}>
                        {card?.name ?? entry.cardId}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </SheetCard>
          )}

          <SheetCard title="Courbe de coûts" className="gap-3 p-4">
            <CostCurve cards={cards} zones={zones} cardsById={cardsById} />
          </SheetCard>

          {resultsCard}
        </aside>
      </div>

      {/* Mobile : la même matière, en trois onglets. */}
      <div className="flex flex-col gap-4 lg:hidden">
        <div className="flex flex-wrap gap-2 border-b pb-3">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key)}
              aria-pressed={tab === entry.key}
              className={cn(
                "h-[34px] shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                tab === entry.key
                  ? "bg-primary text-primary-foreground"
                  : "border text-muted-foreground"
              )}
            >
              {entry.label}
            </button>
          ))}
        </div>

        {tab === "description" && (
          <div className="flex flex-col gap-4">
            {descriptionCard}
            <SheetCard
              title="Contenu du deck"
              className="gap-3 p-4"
              meta={<DeckSizeLabel cards={cards} zones={zones} />}
            >
              <DeckZonesSummary cards={cards} zones={zones} />
              <BuyDeckOnCardnexusButton order={cardnexusOrder} className="w-full" />
              <BuyDeckOnCardnexusHint order={cardnexusOrder} />
            </SheetCard>
            {matchupsCard}
            {resultsCard}
          </div>
        )}
        {tab === "guide" && guideCard}
        {tab === "cards" && cardsCard}
        {tab === "comments" && commentsCard}
      </div>

      {/* Barre d'action basse : les trois gestes de la fiche, à portée de pouce.
          `flex-wrap` obligatoire — les deux libellés portent `whitespace-nowrap`
          et, sur un écran de 320 px, la somme de leurs largeurs minimales
          dépasse la rangée de quelques pixels : sans lui, ce n'est pas la barre
          qui déborde, c'est toute la page qui se décale. */}
      <div className="fixed inset-x-0 bottom-(--nav-bottom) z-40 flex flex-wrap items-center gap-2 border-t bg-muted/50 p-3 backdrop-blur supports-[backdrop-filter]:bg-muted/70 lg:hidden">
        <Button
          type="button"
          variant={favorited ? "default" : "outline"}
          size="icon-lg"
          className="size-11"
          aria-label={favorited ? "Retirer des favoris" : "Ajouter aux favoris"}
          onClick={toggleFavorite}
        >
          <Star className={favorited ? "fill-current" : undefined} />
        </Button>
        <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setShareOpen(true)}>
          <Share2 />
          Partager
        </Button>
        <Button asChild className="h-11 flex-[1.4] font-semibold">
          <Link href={`/decks/${deck.id}/edit`}>
            <Hammer />
            Construire
          </Link>
        </Button>
      </div>

      <ShareDeckDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        deckId={deck.id}
        deckName={deck.name}
        visibility={visibility}
        exportCode={exportCode}
        onVisibilityChangeAction={async (next) => {
          const ok = await patch({ visibility: next });
          if (ok) {
            setVisibility(next);
            toast.success("Visibilité mise à jour");
          }
        }}
      >
        <DeckGroupsSection deckId={deck.id} open={shareOpen} />
      </ShareDeckDialog>
    </div>
  );
}

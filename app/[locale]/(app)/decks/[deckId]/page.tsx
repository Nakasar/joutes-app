import { Suspense } from "react";
import { headers } from "next/headers";
import { after, connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Metadata } from "next";

import { AccountPanelSkeleton } from "@/components/AccountPanelSkeleton.tsx";
import { auth } from "@/lib/auth.ts";
import { getDeckById, incrementDeckViews } from "@/lib/db/decks.ts";
import { getGameById } from "@/lib/db/games.ts";
import { getDeckCardInfos, getDeckCardnexusOrder } from "@/lib/db/deck-cards.ts";
import { deckCardIds } from "@/lib/decks/contents.ts";
import { getDeckCollectionCounts } from "@/lib/decks/collection.ts";
import { riftboundDeckCode } from "@/lib/decks/export-code.ts";
import { getDeckZones } from "@/lib/decks/zones.ts";
import { zonesForDeck } from "@/lib/decks/extra-legends.ts";
import { readDeckAccess } from "@/lib/decks/read-access.ts";
import { isDeckIndexable, type Deck } from "@/lib/types/Deck.ts";
import { listVisibleDeckResults } from "@/lib/tournaments/result-service.ts";
import { toDeckResultView, type DeckResultView } from "@/components/decks/DeckTournamentResults.tsx";
import { hasPermission } from "@/lib/db/permissions.ts";
import { META_DECKS_PERMISSION } from "@/lib/meta/permissions.ts";
import { MetaDeckBanner } from "@/components/decks/MetaDeckBanner.tsx";
import { countDeckCommentsBySpace } from "@/lib/db/deck-comments.ts";
import { listPlayGroupIdsForDeck } from "@/lib/db/play-group-decks.ts";
import { getPlayGroupById } from "@/lib/db/play-groups.ts";
import { readCommentThread } from "@/lib/decks/comment-service.ts";
import { groupSpace } from "@/lib/decks/comments.ts";
import { DeckSheet } from "./DeckSheet.tsx";
import { PublicDeckSheet } from "./PublicDeckSheet.tsx";
import { markdownToText } from "@/lib/rich-text/markdown";

type Params = Promise<{ deckId: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  // Le pilote Mongo touche à l'horloge en lisant la base, ce qu'un prérendu
  // ne sait pas figer. Les métadonnées s'exécutent hors de la frontière de la
  // page : le déblocage du corps ne les couvre pas.
  await connection();

  const { deckId } = await params;
  const deck = await getDeckById(deckId);

  if (!deck) {
    return {
      title: "Deck non trouvé",
    };
  }

  // Un deck privé n'est visible que de son auteur, et un deck non répertorié ne
  // s'atteint que par son lien : ni l'un ni l'autre n'a sa place dans un index.
  if (!isDeckIndexable(deck.visibility)) {
    return {
      title: deck.name,
      robots: { index: false, follow: false },
    };
  }

  return {
    title: deck.name,
    description: markdownToText(deck.description ?? "") || `Deck ${deck.name}`,
    openGraph: {
      title: `${deck.name} - Joutes`,
      description: markdownToText(deck.description ?? "") || `Deck ${deck.name}`,
    },
  };
}

async function DeckPageContent({ params }: { params: Params }) {
  const { deckId } = await params;
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  const deck = await getDeckById(deckId);

  if (!deck) {
    notFound();
  }

  // Un deck non répertorié s'ouvre comme un deck public : c'est le lien qui
  // fait l'autorisation. Le privé se referme sur son auteur et sur les
  // membres des groupes où il l'a partagé.
  const isOwner = deck.playerId === session?.user?.id;
  if (!(await readDeckAccess(deck, session?.user?.id))) {
    redirect("/decks");
  }

  const game = await getGameById(deck.gameId);
  const zones = zonesForDeck(getDeckZones(game), deck.cards);
  const [catalog, cardnexusOrder, canManageMeta, results] = await Promise.all([
    getDeckCardInfos(deck.gameId, deckCardIds(deck.cards)),
    // Le lien « Acheter le deck sur CardNexus » : le deck entier.
    getDeckCardnexusOrder(deck, zones),
    // Le bandeau « Méta » ne sert qu'à un deck méta ou public : inutile de
    // lire les permissions pour un brouillon.
    session?.user?.id && (deck.meta || deck.visibility === "public") ? hasPermission(META_DECKS_PERMISSION) : false,
    // Les résultats en tournoi liés au deck, ceux que le lecteur peut voir.
    readDeckResults(deck, session?.user?.id ?? null),
  ]);
  const isFavorited = Boolean(session?.user && deck.favoritedBy?.includes(session.user.id));

  // Le bandeau « Méta » : la provenance d'un deck méta pour tous, et de quoi
  // le marquer ou le retirer pour qui gère la méta.
  const metaBanner = (
    <MetaDeckBanner
      deckId={deck.id}
      deckName={deck.name}
      gameId={deck.gameId}
      meta={
        deck.meta
          ? {
              imported: deck.meta.imported,
              source: deck.meta.source,
              eventDate: new Date(deck.meta.eventDate).toISOString(),
              placement: deck.meta.placement,
              pilot: deck.meta.pilot,
            }
          : undefined
      }
      canManage={canManageMeta}
      isPublic={deck.visibility === "public"}
    />
  );

  if (!isOwner) {
    // Le compteur ne doit pas retarder la page : la vue se compte une fois
    // celle-ci envoyée, et son échec ne casse rien.
    after(() => incrementDeckViews(deck.id));

    const ownedByCardId = session?.user?.id
      ? await getDeckCollectionCounts(
          session.user.id,
          deck.gameId,
          deck.cards,
          new Map(catalog.map((card) => [card.id, card]))
        )
      : undefined;

    return (
      <div className="container mx-auto max-w-7xl px-4 py-8">
        {metaBanner}
        <PublicDeckSheet
          deck={{ ...deck, notes: undefined }}
          gameName={game?.name}
          zones={zones}
          catalog={catalog}
          isFavorited={isFavorited}
          isAuthenticated={Boolean(session?.user?.id)}
          ownedByCardId={ownedByCardId ? Object.fromEntries(ownedByCardId) : undefined}
          cardnexusOrder={cardnexusOrder}
          results={results}
        />
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-7xl px-4 py-8">
      {metaBanner}
      <DeckSheet
        deck={deck}
        gameName={game?.name}
        zones={zones}
        catalog={catalog}
        isFavorited={isFavorited}
        exportCode={game?.slug === "riftbound" ? riftboundDeckCode(deck.cards) : undefined}
        cardnexusOrder={cardnexusOrder}
        comments={await readSheetComments(deck.id, session!.user.id)}
        results={results}
      />
    </div>
  );
}

/** Un échec ne ferme pas la fiche : l'encart reste vide. */
async function readDeckResults(deck: Deck, viewerId: string | null): Promise<DeckResultView[]> {
  try {
    return (await listVisibleDeckResults(deck, viewerId)).map((result) => toDeckResultView(result, viewerId));
  } catch (error) {
    console.error("Résultats du deck illisibles", error);
    return [];
  }
}

/**
 * Les commentaires de la fiche de l'auteur : son espace personnel, et le
 * compte des fils des groupes où le deck est partagé. Un échec ne doit pas
 * fermer la fiche : la section disparaît, le reste s'affiche.
 */
async function readSheetComments(deckId: string, userId: string) {
  try {
    const [thread, groupIds, counts] = await Promise.all([
      readCommentThread(deckId, "personal", userId),
      listPlayGroupIdsForDeck(deckId),
      countDeckCommentsBySpace(deckId),
    ]);
    if (!thread.ok) return undefined;

    const groups = await Promise.all(groupIds.map((id) => getPlayGroupById(id)));

    return {
      thread: thread.thread,
      viewerId: userId,
      groups: groups.flatMap((group) =>
        group ? [{ id: group.id, name: group.name, count: counts.get(groupSpace(group.id)) ?? 0 }] : []
      ),
    };
  } catch (error) {
    console.error("Error reading deck sheet comments:", error);
    return undefined;
  }
}

/**
 * Tout cet écran est derrière la porte. La coquille ne garde que le conteneur
 * et la silhouette : ce que l'écran contient n'a pas à s'afficher avant que la
 * porte ait répondu.
 */
export default function DeckPage(props: Parameters<typeof DeckPageContent>[0]) {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto max-w-7xl px-4 py-8">
          <AccountPanelSkeleton cards={3} label="Chargement du deck" />
        </div>
      }
    >
      <DeckPageContent {...props} />
    </Suspense>
  );
}

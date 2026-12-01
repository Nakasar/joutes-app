import { Suspense } from "react";
import { CollectionSkeleton } from "@/components/CollectionSkeleton.tsx";
import { auth } from "@/lib/auth.ts";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Metadata } from "next/types";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { getProductCollection } from "@/lib/db/products-collection.ts";
import { getGameProductFacets } from "@/lib/db/products.ts";
import { productCollectionQuery, readProductBrowseState } from "@/lib/products/browse-state.ts";
import { toURLSearchParams, type RawSearchParams } from "@/lib/navigation/url-query.ts";
import { ObjectId } from "mongodb";
import ProductsBrowser from "./ProductsBrowser.tsx";
import { readOpenedProduct } from "@/lib/products/opened-product.ts";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ gameSlug: string }>;
}): Promise<Metadata> {
  // Le pilote Mongo touche à l'horloge en chemin, ce qu'un prérendu ne sait
  // pas figer, et aucune frontière n'y change rien.
  await connection();
  const { gameSlug } = await params;
  const t = await getTranslations("Collection.products");
  const game = await readGameBySlugOrId(gameSlug);
  return {
    title: game ? t("metadataTitle", { game: game.name }) : t("title"),
  };
}

async function ProductCollectionPageContent({
  params,
  searchParams,
}: {
  params: Promise<{ gameSlug: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  // Le pilote Mongo touche à l'horloge en chemin, ce qu'un prérendu ne sait
  // pas figer, et aucune frontière n'y change rien.
  await connection();
  const { gameSlug } = await params;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    redirect("/login");
  }

  const game = await readGameBySlugOrId(gameSlug);
  if (!game?.features?.products) {
    notFound();
  }

  // La recherche est relue de l'adresse : revenir d'une fiche, ou ouvrir un
  // lien partagé, rend la grille qu'on avait sous les yeux.
  const facets = await getGameProductFacets(new ObjectId(game.id));
  const query = toURLSearchParams(await searchParams);
  const initialState = readProductBrowseState(query, {
    currentEdition: game.currentProductEdition,
    facets,
  });

  const initial = await getProductCollection({
    owner: { type: "user", id: session.user.id },
    gameId: game.id,
    ...productCollectionQuery(initialState),
    facets,
    withPlayLog: true,
    limit: 48,
  });

  const opened = await readOpenedProduct(game.id, query);

  return (
    <div className="container mx-auto p-4 sm:p-6">
      <ProductsBrowser
        gameId={game.id}
        opened={opened}
        gameSlug={game.slug ?? game.id}
        gameName={game.name}
        initialData={initial}
        initialState={initialState}
        currentEdition={game.currentProductEdition}
      />
    </div>
  );
}

/**
 * Tout cet écran est derrière la porte. La coquille ne garde que le conteneur
 * et la silhouette : ce que l'écran contient n'a pas à s'afficher avant que la
 * porte ait répondu.
 */
export default function ProductCollectionPage(props: Parameters<typeof ProductCollectionPageContent>[0]) {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto p-4 sm:p-6">
          <CollectionSkeleton tiles={12} label="Chargement des produits" />
        </div>
      }
    >
      <ProductCollectionPageContent {...props} />
    </Suspense>
  );
}

import {BoosterCard} from "@/lib/types/booster.ts";
import CardSearchBar from "./CardSearchBar.tsx";
import CollectionManager from "./CollectionManager.tsx";
import AddToWishlistButton from "@/components/AddToWishlistButton.tsx";
import CardSocialOwnership, {type FriendOwnership, type PlayGroupOwnership} from "./CardSocialOwnership.tsx";
import db from "@/lib/mongodb.ts";
import {auth} from "@/lib/auth.ts";
import {headers} from "next/headers";
import {Metadata} from "next/types";
import {getErratasByCardId} from "@/lib/db/erratas.ts";
import {Button} from "@/components/ui/button.tsx";
import { Link } from "@/i18n/navigation.ts";
import BanCardButton from "@/app/[locale]/(app)/games/[gameSlugOrId]/cards/[cardId]/BanCardButton.tsx";
import EditErrataDialog from "@/components/EditErrataDialog.tsx";
import DeleteErrataButton from "@/components/DeleteErrataButton.tsx";
import ErrataVoteButtons from "@/components/ErrataVoteButtons.tsx";
import ReportButton from "@/components/ReportButton.tsx";
import {isAdmin} from "@/lib/config/admins.ts";
import {hasPermission} from "@/lib/db/permissions.ts";
import CardContributionButtons from "@/components/contributions/CardContributionButtons.tsx";
import AddErrataButton from "@/app/[locale]/(app)/games/[gameSlugOrId]/cards/[cardId]/AddErrataButton.tsx";
import {getLocale, getTranslations} from "next-intl/server";
import {Suspense} from "react";
import {connection} from "next/server";
import {CardDetailSkeleton, CardNavSkeleton} from "./CardDetailSkeletons.tsx";
import {DateTime} from "luxon";
import {readGameBySlugOrId} from "@/lib/db/games-cached.ts";
import {ObjectId} from "mongodb";
import {GameToolsNavBar} from "@/components/games/GameToolsNavBar.tsx";
import {Errata} from "@/lib/types/errata.ts";
import {getCardsByNames} from "@/lib/db/cards.ts";
import {getCardOwnershipByOwners, type CollectionOwner} from "@/lib/db/collection.ts";
import {getUserById, getUsersByIds, toPublicUser} from "@/lib/db/users.ts";
import {getPlayGroupsForUser} from "@/lib/db/play-groups.ts";
import {getWishlistIdsContainingCard} from "@/lib/db/wishlists.ts";
import {extractBracketedMentions} from "@/lib/errata-markdown.ts";
import {annotateCardText} from "@/lib/card-text-markdown.ts";
import GameMarkdown from "@/components/GameMarkdown.tsx";
import AnnotatedMarkdown from "@/components/AnnotatedMarkdown.tsx";
import CopyCardTextButton from "@/components/CopyCardTextButton.tsx";
import {Locale} from "@/i18n/config.ts";
import {CARD_ATTRIBUTE_KEYS, type CardPrinting} from "@/lib/types/card.ts";
import ErrataList, {type ErrataEntry} from "@/app/[locale]/(app)/games/[gameSlugOrId]/cards/[cardId]/ErrataList.tsx";
import CardPriceDetails from "@/components/cards/CardPriceDetails.tsx";
import CardImage from "@/components/cards/CardImage.tsx";
import {getCardPrices} from "@/lib/db/card-prices.ts";
import {printingMarketPrice} from "@/lib/prices/copies.ts";
import {CardPriceTag} from "@/components/cards/CardPriceTag.tsx";
import {chosenPriceSource, referenceCardPrice} from "@/lib/prices/preference.ts";
import {viewerPricePreference, viewerPriceSources} from "@/lib/prices/viewer.ts";
import { UserLabel } from "@/components/UserLabel.tsx";
import { BackLink } from "@/components/navigation/BackLink.tsx";
import {getCardGlossary} from "@/lib/db/card-translations.ts";
import {localizedAlternates} from "@/lib/seo/alternates.ts";
import {
  readCardErratas,
  readCardGlossary,
  readCardHeadline,
  readCardPrices,
  readCardsByNames,
  readCatalogCard,
  readOtherPrintings,
  type CatalogCard,
} from "@/lib/cards/public-card.ts";
import {getOtherPrintings} from "@/lib/db/cards.ts";
import {hasSameNamePrintings} from "@/lib/cards/other-printings.ts";
import {glossaryLookup, publishedTranslation, readCardTranslations, translateAttributeValue} from "@/lib/cards/translations.ts";

function hasNegativeVoteRatio(errata: Errata): boolean {
  return errata.votes.negative > errata.votes.positive;
}

export async function generateMetadata({
                                         params,
                                       }: {
  params: Promise<{ cardId: string; gameSlugOrId: string }>;
}): Promise<Metadata> {
  const {cardId, gameSlugOrId} = await params;
  const t = await getTranslations("Games");

  // Même piège Mongo que dans le corps, à désarmer une seconde fois : les
  // métadonnées s'exécutent hors de la frontière de la page, avec leur propre
  // lecture de la carte.
  await connection();

  // Lecture partagée et gardée en cache (`lib/cards/public-card.ts`) : les
  // métadonnées sont les mêmes pour tous. La carte se cherche dans son jeu,
  // comme le corps de la page : sous l'adresse d'un autre jeu, elle est
  // introuvable ici aussi.
  const game = await readGameBySlugOrId(gameSlugOrId);
  const card = game ? await readCardHeadline(game.id, cardId) : null;

  if (!game || !card) {
    return {
      title: t("cards.detail.metadata.notFoundTitle"),
    };
  }

  const erratas = {length: card.erratas};

  return {
    // Une fiche existe dans chaque langue : chacune se déclare canonique et
    // cite les autres (`lib/seo/alternates.ts`). Par le slug du jeu, comme le
    // sitemap : la même fiche ouverte par l'identifiant du jeu renvoie à lui.
    alternates: localizedAlternates(`/games/${game.slug ?? gameSlugOrId}/cards/${cardId}`, await getLocale()),
    title: t("cards.detail.metadata.title", {cardName: card.name}),
    description: t("cards.detail.metadata.description", {
      cardName: card.name,
      count: erratas.length,
      banned: card.banned ? t("cards.detail.metadata.banned") : ""
    }),
    openGraph: {
      title: t("cards.detail.metadata.title", {cardName: card.name}),
      description: t("cards.detail.metadata.description", {
        cardName: card.name,
        count: erratas.length,
        banned: card.banned ? t("cards.detail.metadata.banned") : ""
      }),
      images: card.image ? [card.image] : [],
    },
  };
}

async function CardDetail({
                                                        params,
                                                      }: {
  params: Promise<{ cardId: string; gameSlugOrId: string }>;
}) {
  const {cardId, gameSlugOrId} = await params;

  // Le pilote Mongo touche à l'horloge en lisant la carte, ce qu'un prérendu ne
  // sait pas figer, et aucune frontière n'y change rien.
  await connection();

  const locale = await getLocale();
  const ruleLang = locale === "fr" ? "fr" : "en";
  const t = await getTranslations("Games");

  const session = await auth.api.getSession({headers: await headers()});
  const userId = session?.user?.id;

  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game) {
    return (
      <div className="container mx-auto p-6">
        <div className="flex flex-row flex-wrap justify-between">
          <div className="flex flex-row flex-wrap gap-4">
            <Button asChild>
              <BackLink href={`/games/${gameSlugOrId}/cards`} className="text-blue-600 hover:underline" label={t("cards.detail.backToList")}>← </BackLink>
            </Button>
            <h1 className="text-3xl font-bold mb-6">{t("cards.detail.notFoundTitle")}</h1>
          </div>
          <GameToolsNavBar gameSlug={gameSlugOrId} currentTab={'cards'}/>
        </div>

        <p>{t("cards.detail.notFoundMessage", {cardId})}</p>
      </div>
    );
  }

  // `BoosterCard` décrit une carte de collection ; le document de catalogue
  // porte en plus ses variantes d'impression.
  //
  // Sans compte, la fiche est la même pour tous : ses lectures passent par le
  // cache (`lib/cards/public-card.ts`). Connecté, on lit la base, pour voir
  // tout de suite ce qu'on vient de changer.
  const card: CatalogCard | null = userId
    ? await db
      .collection<BoosterCard & { printings?: CardPrinting[] }>("cards")
      .findOne({id: cardId, gameId: new ObjectId(game.id)})
    : await readCatalogCard(game.id, cardId);

  if (!card) {
    return (
      <div className="container mx-auto p-6">
        <div className="flex flex-row flex-wrap justify-between">
          <div className="flex flex-row flex-wrap gap-4">
            <Button asChild>
              <BackLink href={`/games/${gameSlugOrId}/cards`} className="text-blue-600 hover:underline" label={t("cards.detail.backToList")}>← </BackLink>
            </Button>
            <h1 className="text-3xl font-bold mb-6">{t("cards.detail.notFoundTitle")}</h1>
          </div>
          <GameToolsNavBar gameSlug={gameSlugOrId} currentTab={'cards'}/>
        </div>

        <p>{t("cards.detail.notFoundMessage", {cardId})}</p>
      </div>
    );
  }

  // La carte dans la langue du visiteur, quand l'administration l'a traduite
  // (`/admin/translations`) : nom et texte propres à la carte, propriétés par
  // le glossaire du jeu. Une carte du catalogue déjà dans cette langue n'a rien
  // à traduire.
  const translatable = card.lang !== locale;
  const translation = translatable
    ? publishedTranslation(readCardTranslations((card as unknown as {translations?: unknown}).translations), locale)
    : undefined;
  const glossary = translatable
    ? glossaryLookup(userId ? await getCardGlossary(new ObjectId(game.id), locale) : await readCardGlossary(game.id, locale))
    : glossaryLookup([]);
  const displayName = translation?.name ?? card.name;
  const displayText = translation?.text ?? card.text;

  // Cœur rouge si la carte est déjà dans une wishlist de l'utilisateur
  // (requête ciblée sur cette seule carte).
  const cardInWishlist = userId
    ? (await getWishlistIdsContainingCard(userId, game.id, card.id)).length > 0
    : false;

  const printings = card.printings ?? [];

  // Les impressions que la source publie comme des cartes à part — hyperespace,
  // showcase, promos de SWU, illustrations alternatives de Riftbound — : même
  // nom, même type, même langue (cf. lib/cards/other-printings.ts).
  const printingKey = {id: card.id, name: card.name, type: card.type, lang: card.lang};
  const otherPrintings = hasSameNamePrintings(game.slug)
    ? userId
      ? await getOtherPrintings(new ObjectId(game.id), printingKey)
      : await readOtherPrintings(game.id, printingKey)
    : [];

  // La fiche est le seul écran qui montre tous les relevés d'une carte : dans
  // une grille, un prix est un chiffre à côté d'un nom, et deux chiffres ne s'y
  // liraient pas (cf. docs/CARD_PRICES.md). Le premier de la liste la
  // représente — le premier fournisseur choisi par le joueur qui la cote.
  const priceSources = await viewerPriceSources();
  const cardPrices = userId
    ? await getCardPrices(new ObjectId(game.id), card.id, priceSources)
    : await readCardPrices(game.id, card.id, priceSources);
  const referencePrice = referenceCardPrice(cardPrices, priceSources);
  // Les variantes cotées à part (le tirage Beta d'une carte Cyberpunk) ont
  // leur prix sous leur vignette ; les autres prennent celui de la carte.
  const printingPrices = new Map(
    printings.flatMap((printing) => {
      const price = printingMarketPrice(cardPrices, priceSources, printing.id);
      return price ? [[printing.id, price] as const] : [];
    })
  );
  const pricePreference = await viewerPricePreference();

  const erratas = [...(userId ? await getErratasByCardId(cardId, userId) : await readCardErratas(cardId))].sort(
    (a, b) => Number(hasNegativeVoteRatio(a)) - Number(hasNegativeVoteRatio(b))
  );
  const userIsAdmin = isAdmin(session?.user?.email);
  const userCanVoteErratas = await hasPermission("erratas:vote");
  // Un errata se modifie et se supprime par son auteur ; les modérateurs
  // (`erratas:manage`) peuvent agir sur tous.
  const userCanManageErratas = await hasPermission("erratas:manage");

  const mentionedCardNames = [
    ...new Set(
      erratas.flatMap((errata) => [
        ...extractBracketedMentions(errata.details),
        ...(errata.translations ?? []).flatMap((tr) => extractBracketedMentions(tr.details)),
      ])
    ),
  ];
  const mentionedCards = userId
    ? await getCardsByNames(new ObjectId(game.id), mentionedCardNames)
    : await readCardsByNames(game.id, [...mentionedCardNames].sort());
  const cardIdByName = Object.fromEntries(mentionedCards.map((c) => [c.name.toLowerCase(), c.id]));
  const cardsById = Object.fromEntries(mentionedCards.map((c) => [c.id, c]));

  let friendOwnership: FriendOwnership[] = [];
  let playGroupOwnership: PlayGroupOwnership[] = [];
  if (userId) {
    const [me, myPlayGroups] = await Promise.all([getUserById(userId), getPlayGroupsForUser(userId)]);
    const friendIds = me?.friends ?? [];
    const owners: CollectionOwner[] = [
      ...friendIds.map((id): CollectionOwner => ({type: "user", id})),
      ...myPlayGroups.map((group): CollectionOwner => ({type: "playGroup", id: group.id})),
    ];
    const breakdown = owners.length > 0 ? await getCardOwnershipByOwners(owners, card.id) : [];
    const countByOwnerId = new Map(breakdown.map((b) => [b.owner.id, b.count]));

    const friendUsers = friendIds.length > 0 ? await getUsersByIds(friendIds) : [];
    friendOwnership = friendUsers
      .filter((friend) => countByOwnerId.has(friend.id))
      .map((friend) => ({...toPublicUser(friend), count: countByOwnerId.get(friend.id)!}))
      .sort((a, b) => b.count - a.count);

    playGroupOwnership = myPlayGroups
      .filter((group) => countByOwnerId.has(group.id))
      .map((group) => ({id: group.id, name: group.name, count: countByOwnerId.get(group.id)!}))
      .sort((a, b) => b.count - a.count);
  }

  // Ce que le jeu renseigne sur la carte — énergie, domaines, rareté… — était
  // jusqu'ici indexé pour la recherche sans jamais être montré sur la fiche.
  // Les clés restent celles de la base : aucun jeu n'est codé en dur.
  const attributeChips = CARD_ATTRIBUTE_KEYS.flatMap((key) => {
    const value = translateAttributeValue(glossary, key, (card as unknown as Record<string, unknown>)[key]);
    const text = Array.isArray(value) ? value.filter(Boolean).join(", ") : value === undefined || value === null ? "" : String(value);
    if (!text) {
      return [];
    }
    return [{key, label: key.charAt(0).toUpperCase() + key.slice(1), value: text}];
  });

  const errataTypeLabel = (type: Errata["type"]) =>
    type === "errata"
      ? t("cards.detail.errataTypes.errata")
      : type === "clarification"
        ? t("cards.detail.errataTypes.clarification")
        : t("cards.detail.errataTypes.ruling");

  const errataEntries: ErrataEntry[] = erratas.map((errata) => {
    const totalVotes = errata.votes.positive + errata.votes.negative;
    const consensus = totalVotes > 0 ? Math.round((errata.votes.positive / totalVotes) * 100) : null;

    return {
      id: errata.id,
      type: errata.type,
      muted: Boolean(errata.deprecatedAt) || hasNegativeVoteRatio(errata),
      node: (
        <div
          className={`rounded-xl border border-l-[3px] bg-card p-4 ${
            errata.type === "errata"
              ? "border-l-red-500"
              : errata.type === "clarification"
                ? "border-l-blue-500"
                : "border-l-emerald-500"
          } ${errata.deprecatedAt ? "opacity-60" : ""}`}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${
                  errata.type === "errata"
                    ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"
                    : errata.type === "clarification"
                      ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
                      : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"
                }`}
              >
                {errataTypeLabel(errata.type)}
              </span>
              {errata.deprecatedAt && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {t("cards.detail.deprecated")}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                {DateTime.fromJSDate(new Date(errata.errataDate)).setLocale(locale).toLocaleString(DateTime.DATE_MED)}
              </span>
              {errata.author && (
                <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  {t("policies.proposedBy")}
                  <UserLabel user={errata.author} />
                </span>
              )}
            </div>
            {(userCanManageErratas || errata.createdBy === userId) && (
              <div className="flex gap-1">
                <EditErrataDialog errata={errata} cardId={cardId} gameSlugOrId={gameSlugOrId}/>
                <DeleteErrataButton errataId={errata.id} cardIds={errata.cardIds}/>
              </div>
            )}
          </div>
          <div className="prose prose-sm dark:prose-invert max-w-none">
            <AnnotatedMarkdown
              content={errata.details}
              cardIdByName={cardIdByName}
              cardsById={cardsById}
              gameSlug={game.slug ?? gameSlugOrId}
              ruleLang={ruleLang}
              originalLang={errata.originalLang}
              translations={errata.translations?.map((tr) => ({lang: tr.lang, content: tr.details, updatedAt: tr.updatedAt}))}
              interfaceLocale={locale as Locale}
              originalLabel={t("cards.detail.originalLangLabel")}
              languagePickerLabel={t("cards.detail.languagePickerLabel")}
              contentUpdatedAt={errata.contentUpdatedAt}
              staleTranslationWarning={t("cards.detail.staleTranslationWarning")}
            />
          </div>
          {errata.cards && errata.cards.filter((c) => c.id !== cardId).length > 0 && (
            <div className="mt-2 border-t pt-2">
              <span className="text-xs text-muted-foreground">
                {t("cards.detail.alsoAppliesTo")}{" "}
                {errata.cards
                  .filter((c) => c.id !== cardId)
                  .map((c, index, arr) => (
                    <span key={c.id}>
                      <Link
                        href={`/games/${game.slug ?? gameSlugOrId}/cards/${c.id}`}
                        className="text-blue-600 hover:underline"
                      >
                        {c.name}
                      </Link>
                      {index < arr.length - 1 ? ", " : ""}
                    </span>
                  ))}
              </span>
            </div>
          )}
          {errata.deprecatedAt && (
            <p className="mt-2 border-t pt-2 text-xs italic text-muted-foreground">
              {t("cards.detail.deprecatedOn", {date: DateTime.fromJSDate(new Date(errata.deprecatedAt)).setLocale(locale).toLocaleString(DateTime.DATE_MED)})}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3">
            <ErrataVoteButtons
              errataId={errata.id}
              votes={errata.votes}
              userCanVote={userCanVoteErratas}
            />
            {/* Un ruling contesté doit se voir : la barre dit d'un coup d'œil
                si la communauté est d'accord, sans compter les voix. */}
            {consensus !== null && (
              <div className="flex flex-1 items-center gap-2">
                <div className="h-1 w-full max-w-[160px] overflow-hidden rounded-full bg-muted">
                  <div
                    className={consensus >= 70 ? "h-full bg-emerald-500" : consensus >= 50 ? "h-full bg-amber-500" : "h-full bg-red-500"}
                    style={{width: `${consensus}%`}}
                  />
                </div>
                <span className="text-xs text-muted-foreground">
                  {t("cards.detail.consensus", {percent: consensus})}
                </span>
              </div>
            )}
            <div className="ml-auto flex items-center gap-3">
              {errata.source && (
                <a
                  href={errata.source}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:underline"
                >
                  {t("cards.detail.source")} →
                </a>
              )}
              <ReportButton contentType="errata" contentId={errata.id} />
            </div>
          </div>
        </div>
      ),
    };
  });

  return (
  <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,22rem)_1fr] lg:items-start">
    {/* Collante, mais jamais plus haute que l'écran : sur un portable, une
        carte suivie de ses variantes dépasse la fenêtre, et son bas
        deviendrait alors impossible à atteindre.

        Ce plafond ne vaut que sur un écran assez haut pour la fiche entière
        (`desktop-tall`) : plus bas, il tombait au milieu de l'illustration ou
        du bloc des prix, et la suite partait dans un défilement interne qui ne
        se voit pas. La colonne y suit simplement la page.

        `[&>*]:shrink-0` : sous le plafond, les enfants se laisseraient écraser
        plutôt que déborder, et l'illustration — dans un cadre
        `overflow-hidden` — s'en trouverait rognée. */}
    <div className="flex flex-col gap-4 desktop-tall:sticky desktop-tall:top-6 desktop-tall:max-h-[calc(100dvh-3rem)] desktop-tall:overflow-y-auto [&>*]:shrink-0">
      {/* Une carte toujours foil est présentée comme telle : voile irisé sur
          l'illustration, comme dans la collection. */}
      <div className={`relative overflow-hidden rounded-xl shadow-lg ${card.foil ? "foil-shine" : ""}`}>
        <CardImage
          src={card.image}
          alt={card.name}
          orientation={card.orientation}
          className="w-full"
        />
      </div>

      {userId && (
        <div className="flex flex-wrap items-center gap-2">
          <CollectionManager
            cardId={card.id}
            gameSlug={game.slug ?? gameSlugOrId}
            cardName={card.name}
            setCode={card.setCode}
            collectorNumber={card.collectorNumber}
            image={card.image}
            alwaysFoil={card.foil === true}
            printings={printings}
            languages={game.languages}
          />
          <AddToWishlistButton
            cardId={card.id}
            gameSlug={game.slug ?? gameSlugOrId}
            cardName={card.name}
            setCode={card.setCode}
            collectorNumber={card.collectorNumber}
            image={card.image}
            cardFoil={card.foil === true}
            printings={printings}
            inWishlist={cardInWishlist}
          />
        </div>
      )}

      <CardPriceDetails
        prices={cardPrices}
        reference={referencePrice}
        chosenSource={chosenPriceSource(pricePreference)}
        canChooseSource={Boolean(userId)}
        gameSlug={game.slug ?? gameSlugOrId}
      />

      {printings.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("cards.detail.printingsTitle")} · {printings.length}
          </span>
          <ul className="grid grid-cols-3 gap-2">
            {printings.map((printing) => (
              <li key={printing.id} className="flex flex-col gap-1">
                <div
                  className={`relative overflow-hidden rounded-md border ${printing.foil ? "foil-shine" : ""}`}
                >
                  <CardImage
                    src={printing.image || card.image}
                    alt={`${card.name} — ${printing.name}`}
                    orientation={card.orientation}
                    loading="lazy"
                    className="w-full"
                  />
                </div>
                <span className="text-xs font-medium leading-tight">{printing.name}</span>
                <CardPriceTag
                  price={printingPrices.get(printing.id)}
                  gameSlug={game.slug ?? gameSlugOrId}
                  className="text-[10px] leading-tight"
                />
                <span className="text-[10px] text-muted-foreground">
                  {printing.foil ? t("cards.detail.foil") : null}
                  {printing.foil && !printing.image ? " · " : null}
                  {!printing.image ? t("cards.detail.printingsBaseImage") : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {otherPrintings.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("cards.detail.otherPrintingsTitle")} · {otherPrintings.length}
          </span>
          <ul className="grid grid-cols-3 gap-2">
            {otherPrintings.map((printing) => (
              <li key={printing.id}>
                <Link
                  href={`/games/${game.slug ?? gameSlugOrId}/cards/${encodeURIComponent(printing.id)}`}
                  className="group flex flex-col gap-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div
                    className={`relative overflow-hidden rounded-md border transition group-hover:border-primary ${printing.foil ? "foil-shine" : ""}`}
                  >
                    <CardImage
                      src={printing.image}
                      alt={`${printing.name} — ${printing.setCode}-${printing.collectorNumber}`}
                      orientation={printing.orientation}
                      loading="lazy"
                      className="w-full"
                    />
                  </div>
                  <span className="font-mono text-[11px] leading-tight group-hover:underline">
                    #{printing.setCode}-{printing.collectorNumber}
                  </span>
                  {(printing.variant || printing.rarity) && (
                    <span className="text-[10px] leading-tight text-muted-foreground">
                      {printing.variant && printing.variant !== "Standard" ? printing.variant : printing.rarity}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>

    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">{displayName}</h1>
          <span className="font-mono text-sm text-muted-foreground">
            #{card.setCode}-{card.collectorNumber}
          </span>
          {card.foil && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
              {t("cards.detail.foil")}
            </span>
          )}
          {card.banned && (
            <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white">
              {t("cards.detail.banned")}
            </span>
          )}
          {userIsAdmin && (
            <div className="ml-auto">
              <BanCardButton cardId={cardId} banned={card.banned}/>
            </div>
          )}
        </div>

        {translation && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {translation.name && translation.name !== card.name && <span>{card.name}</span>}
            <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-900 dark:bg-violet-950 dark:text-violet-200">
              {t("cards.detail.communityTranslation")}
            </span>
          </div>
        )}

        {userId && <CardContributionButtons gameSlug={game.slug ?? gameSlugOrId} cardId={card.id} />}

        {attributeChips.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attributeChips.map((chip) => (
              <div
                key={chip.key}
                className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5"
              >
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{chip.label}</span>
                <span className="text-sm font-semibold">{chip.value}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {displayText && (
        <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("cards.detail.cardTextTitle")}
            </span>
            <CopyCardTextButton
              text={displayText}
              label={t("cards.detail.copyCardText")}
              copiedLabel={t("cards.detail.copyCardTextCopied")}
            />
          </div>
          <div className="prose prose-sm dark:prose-invert max-w-none">
            <GameMarkdown
              markdown={annotateCardText(displayText)}
              gameSlug={game.slug ?? gameSlugOrId}
              ruleLang={ruleLang}
            />
          </div>
          {translation?.text && card.text && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">{t("cards.detail.originalText")}</summary>
              <div className="prose prose-sm dark:prose-invert mt-2 max-w-none">
                <GameMarkdown
                  markdown={annotateCardText(card.text)}
                  gameSlug={game.slug ?? gameSlugOrId}
                  ruleLang={ruleLang}
                />
              </div>
            </details>
          )}
        </div>
      )}

      {/* Ce que les amis et les groupes possèdent demande une lecture par
          propriétaire : c'est la partie la plus lente de la fiche, et elle
          n'est qu'un complément. Elle arrive donc après le reste, sans
          silhouette — lui réserver sa place laisserait un trou pour qui n'a ni
          amis ni groupe. */}
      <Suspense fallback={null}>
        <CardSocialOwnership friends={friendOwnership} playGroups={playGroupOwnership} />
      </Suspense>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">
            {t("cards.detail.errataSectionTitle")}
          </h2>
          {userId && (
            <AddErrataButton
              cardId={cardId}
              cardName={card.name}
              setCode={card.setCode}
              collectorNumber={card.collectorNumber}
              image={card.image}
              gameSlugOrId={gameSlugOrId}
            />
          )}
        </div>

        {errataEntries.length === 0 ? (
          <p className="text-muted-foreground">
            {t("cards.detail.noErrata")}
          </p>
        ) : (
          <ErrataList
            entries={errataEntries}
            allLabel={t("cards.detail.errataFilterAll")}
            typeLabels={{
              errata: t("cards.detail.errataTypes.errata"),
              clarification: t("cards.detail.errataTypes.clarification"),
              ruling: t("cards.detail.errataTypes.ruling"),
            }}
            emptyForFilter={t("cards.detail.errataNoneForFilter")}
            showMutedLabel={t("cards.detail.errataShowMuted")}
            hideMutedLabel={t("cards.detail.errataHideMuted")}
          />
        )}
      </div>
    </div>
  </div>
  );
}

/**
 * La fiche d'une carte, découpée par ce dont chaque partie dépend.
 *
 * La rangée de navigation ne tient qu'au jeu — lecture en cache — quand le
 * corps demande la carte, ses errata, les cartes qu'ils mentionnent, les droits
 * du visiteur et sa collection. Les séparer fait apparaître le retour et la
 * barre d'outils sans attendre tout cela.
 *
 * La barre de recherche est un composant client sans donnée : elle reste
 * devant, entre les deux.
 */
export default function CardDetailPage(props: Parameters<typeof CardDetail>[0]) {
  return (
    <div className="container mx-auto p-6">
      <Suspense fallback={<CardNavSkeleton />}>
        <CardNav params={props.params} />
      </Suspense>

      <div className="mb-8 mt-4 flex justify-center">
        <CardSearchBar/>
      </div>

      <Suspense fallback={<CardDetailSkeleton />}>
        <CardDetail {...props} />
      </Suspense>
    </div>
  );
}

async function CardNav({params}: {params: Promise<{ cardId: string; gameSlugOrId: string }>}) {
  const {gameSlugOrId} = await params;
  const t = await getTranslations("Games");

  return (
    <div className="flex flex-row flex-wrap justify-between gap-4">
      <div className="flex flex-row flex-wrap items-center gap-4">
        <Button asChild variant="outline">
          <BackLink href={`/games/${gameSlugOrId}/cards`} label={t("cards.detail.backToList")}>← </BackLink>
        </Button>
      </div>
      <GameToolsNavBar gameSlug={gameSlugOrId} currentTab={'cards'} />
    </div>
  );
}

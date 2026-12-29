import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { getLairsByIds } from "@/lib/db/lairs.ts";
import { getNews } from "@/lib/db/news.ts";
import { getGameStream } from "@/lib/db/game-streams.ts";
import { listGameSocialPosts, SOCIAL_SECTION_LIMIT } from "@/lib/db/game-social-posts.ts";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GAME_TYPES } from "@/lib/constants/game-types.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Link } from "@/i18n/navigation.ts";
import {
  ArrowRight,
  Calendar,
  MapPin,
  Play,
  UserRound,
  Users,
  UsersRound,
} from "lucide-react";
import { auth } from "@/lib/auth.ts";
import { headers } from "next/headers";
import { getUserById } from "@/lib/db/users.ts";
import FavoriteGameButton from "./FavoriteGameButton.tsx";
import FollowGameButton from "./FollowGameButton.tsx";
import { FeaturedEventsAgenda } from "./FeaturedEventsAgenda.tsx";
import GameLiveSection from "./GameLiveSection.tsx";
import GamePublisherLinks from "./GamePublisherLinks.tsx";
import { GameSocialSection } from "./GameSocialSection.tsx";
import { GameNewsSection } from "./GameNewsSection.tsx";
import { GameToolsBento, type GameToolBentoItem } from "./GameToolsBento.tsx";
import { isDeckCheckGame } from "@/lib/deck-check/games";
import { canAnalyzeDeckListImages } from "@/lib/games/deck-image-access";
import { getLocale, getTranslations } from "next-intl/server";
import { localizedAlternates } from "@/lib/seo/alternates.ts";
import { Suspense, cache } from "react";
import { connection } from "next/server";
import {
  GameActionsSkeleton,
  GameHeroSkeleton,
  GameSectionSkeleton,
} from "./GamePortalSkeletons.tsx";
import { GameToolsNavBar } from "@/components/games/GameToolsNavBar";
import { TOOL_ICONS } from "@/components/games/tool-icons";
import { isCompanionGame } from "@/lib/companion/state";
import { readGameAccent } from "@/lib/games/theme";
import {
  resolveBentoSpotlights,
  resolveQuickDock,
  type GamePortalToolKey,
} from "@/lib/games/portal-config";
import type { Game } from "@/lib/types/Game";
import RichText from "@/components/rich-text/RichText";
import { markdownToText } from "@/lib/rich-text/markdown";
import { GameLibrary, GameMyTable, GameSheets } from "./GameTableSections.tsx";

interface GameDetailPageProps {
  params: Promise<{
    gameSlugOrId: string;
  }>;
}

export async function generateMetadata({ params }: GameDetailPageProps): Promise<Metadata> {
  const { gameSlugOrId } = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("Games");

  if (!game) {
    return {
      title: t("detail.metadata.notFoundTitle"),
    };
  }

  return {
    alternates: localizedAlternates(`/games/${game.slug ?? gameSlugOrId}`, await getLocale()),
    title: t("detail.metadata.title", { gameName: game.name }),
    description: markdownToText(game.description ?? ""),
  };
}

/**
 * Le jeu, lu une fois par rendu.
 *
 * Six sections le demandent, chacune sous sa propre frontière. La lecture est
 * déjà en cache — donc sans requête supplémentaire — mais `cache` de React
 * évite en plus de refaire le `notFound()` six fois.
 */
const requireGame = cache(async (gameSlugOrId: string) => {
  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game) {
    notFound();
  }
  return game;
});

/** Le compte du visiteur, lu une fois par rendu pour les sections « ma table ». */
const viewerId = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
});

/**
 * Au-delà, la description ne tient plus dans le héros : la section « À
 * propos » la donne en entier, mise en forme. En deçà, elle répéterait mot
 * pour mot ce que le héros vient d'afficher.
 */
const LONG_DESCRIPTION = 280;

/**
 * Le portail d'un jeu, découpé par ce dont chaque section dépend.
 *
 * Trois dépendances distinctes se croisent ici, et les mélanger ferait attendre
 * le tout à la plus lente :
 *
 * - **le jeu seul** — héros, présentation, outils, communauté. Lecture en
 *   cache : ces sections arrivent quasiment tout de suite ;
 * - **la session** — les boutons Suivre et Favori, qui demandent en plus de
 *   lire le compte. Ils ont leur frontière *dans* le héros, pour que le titre
 *   du jeu ne les attende pas ;
 * - **une seconde lecture en base** — les actualités et l'agenda des lieux mis
 *   en avant.
 *
 * Rien de tout cela n'atteint la coquille : la route a un segment dynamique,
 * donc rien de localisé ni de dérivé du paramètre ne peut y tenir (voir le
 * document d'adoption). Ce que le découpage gagne est l'ordre d'arrivée.
 */
export default function GameDetailPage({ params }: GameDetailPageProps) {
  // La fiche est peinte sur fond noir quel que soit le thème (bannière,
  // dégradés, titres en blanc). Elle se place donc toujours dans le thème
  // sombre : sans `dark`, en mode clair, le fil d'Ariane, ses pastilles et les
  // cartes des sections prenaient les jetons clairs — gris pâle illisible et
  // boutons blancs sur la bannière. `text-foreground` recalcule la couleur
  // héritée du `body`, restée celle du thème clair. Les menus et le panneau
  // « Configurer le jeu », rendus en portail hors de ce bloc, gardent le thème
  // choisi.
  return (
    <div className="dark min-h-screen bg-[#07090e] text-foreground">
      <Suspense fallback={<GameHeroSkeleton />}>
        <GameHero params={params} />
      </Suspense>

      <div className="relative z-20 mx-auto max-w-7xl space-y-16 px-5 py-12 sm:px-8 sm:py-16">
        {/* Pas de silhouette : le cas courant est qu'aucun direct ne tourne, et
            lui réserver sa place laisserait un trou sur toutes les fiches. */}
        <Suspense fallback={null}>
          <GameLive params={params} />
        </Suspense>

        {/* Ce qui est à moi sur ce jeu d'abord (JDR : Ma table, Fiches,
            Librairie), avant l'atelier Bento : chaque section suit son fanion
            et disparaît sans lui. */}
        <Suspense fallback={null}>
          <GameTable params={params} />
        </Suspense>

        <Suspense fallback={null}>
          <GameAbout params={params} />
        </Suspense>

        <Suspense fallback={<GameSectionSkeleton cards={6} />}>
          <GameTools params={params} />
        </Suspense>

        <Suspense fallback={<GameSectionSkeleton cards={3} columns={3} />}>
          <GameNews params={params} />
        </Suspense>

        {/* Les actualités sont la voix éditoriale de Joutes, les réseaux la voix
            brute de l'éditeur : les deux répondent à « quoi de neuf », et un
            agenda de lieux entre les deux casserait la lecture. Fallback `null`
            pour la même raison que le direct — la silhouette serait rendue
            avant que le fanion soit lu, donc sur toutes les fiches qui n'ont
            rien à montrer. */}
        <Suspense fallback={null}>
          <GameSocial params={params} />
        </Suspense>

        {/* Pas de silhouette : cet agenda n'existe que pour les jeux qui ont des
            lieux mis en avant, et lui réserver sa place laisserait un trou sur
            tous les autres. */}
        <Suspense fallback={null}>
          <GameAgenda params={params} />
        </Suspense>

        <Suspense fallback={<GameSectionSkeleton cards={3} columns={3} />}>
          <GameCommunity params={params} />
        </Suspense>

        {/* Les liens de l'éditeur ne viennent pas de la base et n'attendent
            rien : leur frontière n'existe que pour ne pas retarder ce qui la
            précède. */}
        <Suspense fallback={null}>
          <GamePublisher params={params} />
        </Suspense>
      </div>
    </div>
  );
}

type PortalToolDescriptor = {
  href: string;
  title: string;
  subtitle: string;
  shortLabel: string;
};

function describePortalTool(
  key: GamePortalToolKey,
  game: Pick<Game, "id" | "slug">,
  t: Awaited<ReturnType<typeof getTranslations<"Games">>>,
): PortalToolDescriptor {
  const slug = game.slug ?? game.id;
  switch (key) {
    case "characters":
      return {
        href: `/games/${slug}/characters?new=1`,
        title: t("detail.createCharacter"),
        subtitle: t("detail.quickDock.characterSubtitle"),
        shortLabel: t("detail.myTable.characters"),
      };
    case "campaigns":
      return {
        href: `/games/${slug}/campaigns`,
        title: t("detail.quickDock.campaigns"),
        subtitle: t("detail.myTable.campaigns"),
        shortLabel: t("detail.quickDock.campaigns"),
      };
    case "library":
      return {
        href: `/games/${slug}/library`,
        title: t("detail.quickDock.library"),
        subtitle: t("detail.library.everything"),
        shortLabel: t("detail.quickDock.library"),
      };
    case "play":
      return {
        href: `/games/${slug}/play`,
        title: t("detail.quickDock.playTitle"),
        subtitle: t("detail.toolsPlay.description"),
        shortLabel: t("detail.toolsPlay.title"),
      };
    case "cards":
      return {
        href: `/games/${slug}/cards`,
        title: t("detail.toolsCards.title"),
        subtitle: t("detail.toolsCards.description"),
        shortLabel: t("detail.quickDock.cards"),
      };
    case "decks":
      return {
        href: `/games/${slug}/decks`,
        title: t("detail.toolsDecks.title"),
        subtitle: t("detail.toolsDecks.description"),
        shortLabel: t("detail.toolsDecks.title"),
      };
    case "meta":
      return {
        href: `/games/${slug}/meta`,
        title: t("detail.toolsMeta.title"),
        subtitle: t("detail.toolsMeta.description"),
        shortLabel: t("detail.toolsMeta.title"),
      };
    case "collection":
      return {
        href: `/collection/${slug}`,
        title: t("detail.toolsCollection.title"),
        subtitle: t("detail.toolsCollection.description"),
        shortLabel: t("detail.toolsCollection.title"),
      };
    case "deckChecker":
      return {
        href: `/games/${slug}/deck-checker`,
        title: t("detail.toolsDeckChecker.title"),
        subtitle: t("detail.toolsDeckChecker.description"),
        shortLabel: t("detail.toolsDeckChecker.title"),
      };
    case "companion":
      return {
        href: `/games/${slug}/companion`,
        title: t("detail.toolsTracker.title"),
        subtitle: t("detail.toolsTracker.description"),
        shortLabel: t("detail.quickDock.companion"),
      };
    case "timers":
      return {
        href: `/games/${slug}/timers`,
        title: t("detail.toolsTimers.title"),
        subtitle: t("detail.toolsTimers.description"),
        shortLabel: t("detail.toolsTimers.title"),
      };
    case "cubes":
      return {
        href: `/games/${slug}/cubes`,
        title: t("detail.toolsCubes.title"),
        subtitle: t("detail.toolsCubes.description"),
        shortLabel: t("detail.toolsCubes.title"),
      };
    case "battleReports":
      return {
        href: `/game-matches/new?gameId=${game.id}`,
        title: t("detail.toolsBattleReports.title"),
        subtitle: t("detail.toolsBattleReports.description"),
        shortLabel: t("detail.toolsBattleReports.title"),
      };
    case "products":
      return {
        href: `/games/${slug}/products`,
        title: t("detail.toolsProducts.title"),
        subtitle: t("detail.toolsProducts.description"),
        shortLabel: t("detail.toolsProducts.title"),
      };
    case "tournaments":
      return {
        href: "/tournaments",
        title: t("detail.toolsTournaments.title"),
        subtitle: t("detail.toolsTournaments.description"),
        shortLabel: t("detail.toolsTournaments.title"),
      };
    case "rules":
      return {
        href: `/games/${slug}/rules`,
        title: t("detail.toolsRules.title"),
        subtitle: t("detail.toolsRules.description"),
        shortLabel: t("detail.quickDock.rules"),
      };
    case "policies":
      return {
        href: `/games/${slug}/policies`,
        title: t("detail.toolsPolicies.title"),
        subtitle: t("detail.toolsPolicies.description"),
        shortLabel: t("detail.toolsPolicies.title"),
      };
    case "quizz":
      return {
        href: `/games/${slug}/quizz`,
        title: t("detail.toolsQuizz.title"),
        subtitle: t("detail.toolsQuizz.description"),
        shortLabel: t("detail.toolsQuizz.title"),
      };
  }
}

/**
 * Le héros du jeu : bannière atmosphérique, identité à gauche et dock
 * d'accès rapide à droite.
 *
 * La hauteur reste un plancher, pas une mesure fixe, afin qu'une description
 * plus longue ou un écran bas ne rogne jamais l'icône ni la barre d'outils.
 */
async function GameHero({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([requireGame(gameSlugOrId), getTranslations("Games")]);
  const accent = readGameAccent(game);
  const slug = game.slug ?? game.id;

  const { primary: primaryKey, shortcuts: shortcutKeys } = resolveQuickDock(game);
  const primaryCta = primaryKey
    ? { key: primaryKey, ...describePortalTool(primaryKey, game, t) }
    : null;
  const quickShortcuts = shortcutKeys.map((key) => ({
    key,
    ...describePortalTool(key, game, t),
  }));
  const showQuickDock = primaryCta !== null;
  const PrimaryIcon = primaryCta
    ? primaryCta.key === "play"
      ? Play
      : primaryCta.key === "characters"
        ? UserRound
        : TOOL_ICONS[primaryCta.key]
    : null;

  return (
    <header
      className={`game-theme relative flex items-end overflow-hidden border-b border-white/[0.08] ${
        game.banner ? "min-h-[max(56vh,460px)]" : ""
      }`}
      style={accent.style}
    >
      {game.banner ? (
        <div className="pointer-events-none absolute inset-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- bannière du jeu, servie telle quelle */}
          <img
            src={game.banner}
            alt={game.name}
            className="h-full w-full object-cover"
          />
          {/* Voile supérieur : garantit le contraste du fil d'Ariane sur les bannières claires */}
          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 via-black/45 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#07090e] via-[#07090e]/65 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#07090e]/90 via-[#07090e]/40 to-transparent" />
        </div>
      ) : (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,var(--game-accent-14),transparent_55%),linear-gradient(180deg,#0c111b_0%,#07090e_100%)]"
        />
      )}

      {/* Le fil d'Ariane du jeu, le même que sur ses pages d'outil */}
      <div className="absolute inset-x-0 top-4 z-20 mx-auto w-full max-w-7xl px-5 sm:px-8">
        <GameToolsNavBar gameSlug={slug} />
      </div>

      <div
        className={`relative z-10 mx-auto w-full max-w-7xl px-5 sm:px-8 ${
          game.banner ? "pt-28 pb-12 sm:pt-32 sm:pb-14" : "pt-28 pb-8"
        }`}
      >
        <div className="grid items-end gap-8 lg:grid-cols-12">
          {/* Colonne gauche : identité du jeu */}
          <div className={`min-w-0 space-y-5 ${showQuickDock ? "lg:col-span-7" : "lg:col-span-10"}`}>
            <div className="flex flex-wrap items-center gap-4 sm:flex-nowrap">
              {game.icon && (
                <div className="size-20 shrink-0 overflow-hidden rounded-2xl border-2 border-[var(--game-accent-36)] bg-[#0e1420] shadow-[0_0_36px_-6px_var(--game-accent-28)] sm:size-24">
                  {/* eslint-disable-next-line @next/next/no-img-element -- icône du jeu, servie telle quelle */}
                  <img
                    src={game.icon}
                    alt={game.name}
                    className="h-full w-full object-cover"
                  />
                </div>
              )}

              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="secondary"
                    className="border border-[var(--game-accent-36)] bg-[var(--game-accent-14)] px-3 py-0.5 text-xs font-semibold uppercase tracking-wide text-[var(--game-accent-text)]"
                  >
                    {GAME_TYPES[game.type]}
                  </Badge>
                </div>

                <h1 className="text-4xl font-extrabold tracking-tight text-white drop-shadow-xl sm:text-5xl lg:text-6xl">
                  {game.name}
                </h1>
              </div>
            </div>

            {game.description && (
              <p className="line-clamp-3 max-w-2xl text-base leading-relaxed text-white/80 drop-shadow sm:text-lg">
                {markdownToText(game.description)}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {/* Les boutons de suivi demandent la session, et le compte derrière
                  elle. Leur frontière est ici plutôt qu'autour du héros : le nom
                  du jeu n'a aucune raison d'attendre l'identité du visiteur. */}
              <Suspense fallback={<GameActionsSkeleton />}>
                <GameActions gameId={game.id} />
              </Suspense>
              <Link href={`/events?gameId=${game.id}`}>
                <Button
                  size="default"
                  variant="secondary"
                  className="border border-white/15 bg-black/50 text-white backdrop-blur-md hover:bg-black/70"
                >
                  <Calendar className="mr-2 size-4" aria-hidden />
                  {t("detail.viewEvents")}
                </Button>
              </Link>
              <Link href={`/lairs?gameId=${game.id}`}>
                <Button
                  size="default"
                  variant="secondary"
                  className="border border-white/15 bg-black/50 text-white backdrop-blur-md hover:bg-black/70"
                >
                  <MapPin className="mr-2 size-4" aria-hidden />
                  {t("detail.findLair")}
                </Button>
              </Link>
            </div>
          </div>

          {/* Colonne droite : Dock d'accès rapide */}
          {showQuickDock && primaryCta && (
            <div className="min-w-0 lg:col-span-5">
              <div className="space-y-3 rounded-2xl border border-white/12 bg-black/55 p-4 shadow-2xl backdrop-blur-xl sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/55">
                  <span className="font-semibold uppercase tracking-wider">
                    {t("detail.quickDock.title")}
                  </span>
                  <a
                    href="#outils"
                    className="inline-flex min-h-6 items-center font-mono text-[11px] text-[var(--game-accent-text)] hover:underline"
                  >
                    {t("detail.quickDock.allTools")}
                  </a>
                </div>

                <Link
                  href={primaryCta.href}
                  className="group flex min-w-0 items-center justify-between gap-3 rounded-xl bg-[var(--game-accent)] px-4 py-3.5 text-[var(--game-accent-foreground)] shadow-lg transition-transform hover:scale-[1.01]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-black/15">
                      {PrimaryIcon && (
                        <PrimaryIcon
                          className={`size-4 ${primaryCta.key === "play" ? "fill-current" : ""}`}
                          aria-hidden
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-extrabold leading-tight">{primaryCta.title}</div>
                      <div className="truncate text-xs opacity-80">{primaryCta.subtitle}</div>
                    </div>
                  </div>
                  <ArrowRight
                    className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>

                {quickShortcuts.length > 0 && (
                  <div
                    className={`grid gap-2 ${
                      quickShortcuts.length === 1
                        ? "grid-cols-1"
                        : quickShortcuts.length === 2
                          ? "grid-cols-2"
                          : "grid-cols-3"
                    }`}
                  >
                    {quickShortcuts.map((shortcut) => {
                      const Icon = TOOL_ICONS[shortcut.key];
                      return (
                        <Link
                          key={shortcut.key}
                          href={shortcut.href}
                          className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-2 py-2.5 text-center transition-colors hover:border-[var(--game-accent-36)] hover:bg-white/[0.1]"
                        >
                          <Icon className="size-4 text-[var(--game-accent-text)]" aria-hidden />
                          <span className="max-w-full truncate text-xs font-medium text-white/90">
                            {shortcut.shortLabel}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

async function GameActions({ gameId }: { gameId: string }) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  let isFollowing = false;
  let isFavorite = false;
  if (session?.user?.id) {
    const user = await getUserById(session.user.id);
    isFollowing = user?.games?.includes(gameId) ?? false;
    isFavorite = user?.favoriteGames?.includes(gameId) ?? false;
  }

  return (
    <>
      <FollowGameButton
        gameId={gameId}
        isFollowing={isFollowing}
        isAuthenticated={!!session?.user?.id}
      />
      {/* Un favori se choisit parmi les jeux suivis : proposer l'étoile
          avant le suivi promettrait une action que le serveur refuse. */}
      {isFollowing && (
        <FavoriteGameButton gameId={gameId} isFavorite={isFavorite} />
      )}
    </>
  );
}

async function GameAbout({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([requireGame(gameSlugOrId), getTranslations("Games")]);

  if (markdownToText(game.description ?? "").length <= LONG_DESCRIPTION) {
    return null;
  }

  const accent = readGameAccent(game);

  return (
    <section className="game-theme space-y-5" style={accent.style}>
      <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
        {t("detail.about")}
      </h2>
      <div className="rounded-2xl game-bento-card p-6 sm:p-8">
        <RichText
          markdown={game.description}
          size="base"
          inheritColor
          className="text-base leading-relaxed text-white/80 sm:text-lg"
        />

        <div className="mt-6 grid gap-6 border-t border-white/10 pt-6 md:grid-cols-3">
          <div>
            <h3 className="mb-1 text-xs uppercase tracking-wider text-white/50">
              {t("detail.gameType")}
            </h3>
            <p className="text-base font-semibold text-white">{GAME_TYPES[game.type]}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

async function GameTable({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const game = await requireGame(gameSlugOrId);
  const f = game.features ?? {};

  // Les fanions avant la session : un jeu sans aucune de ces sections ne lit
  // ni le compte ni la base, et sa fiche reste ce qu'elle était.
  if (!f.characters && !f.campaigns && !f.library) {
    return null;
  }

  // Le pilote Mongo touche à l'horloge en lisant, ce qu'un prérendu ne sait pas
  // figer, et aucune frontière n'y change rien.
  await connection();
  const userId = await viewerId();

  return (
    <div className="space-y-16">
      <GameMyTable game={game} userId={userId} />
      <GameSheets game={game} userId={userId} />
      <GameLibrary game={game} userId={userId} />
    </div>
  );
}

/** Le visiteur peut-il lancer un deck check par photo (admins) ? */
async function canDeckCheck(): Promise<boolean> {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  return canAnalyzeDeckListImages(session);
}

async function GameTools({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([requireGame(gameSlugOrId), getTranslations("Games")]);
  const accent = readGameAccent(game);
  const slug = game.slug ?? game.id;
  const f = game.features ?? {};
  const spotlights = resolveBentoSpotlights(game);

  const items: GameToolBentoItem[] = [];

  if (f.cards) {
    items.push({
      key: "cards",
      href: `/games/${slug}/cards`,
      title: t("detail.toolsCards.title"),
      description: t("detail.toolsCards.description"),
      category: "build",
      tone: "accent",
      spotlight: spotlights.has("cards"),
      badge: t("detail.toolsBento.badges.database"),
    });
  }

  if (f.meta) {
    items.push({
      key: "meta",
      href: `/games/${slug}/meta`,
      title: t("detail.toolsMeta.title"),
      description: t("detail.toolsMeta.description"),
      category: "compete",
      tone: "sky",
      spotlight: spotlights.has("meta"),
      badge: t("detail.toolsBento.badges.competitive"),
    });
  }

  if (f.decks) {
    items.push({
      key: "decks",
      href: `/games/${slug}/decks`,
      title: t("detail.toolsDecks.title"),
      description: t("detail.toolsDecks.description"),
      category: "build",
      tone: "indigo",
      spotlight: spotlights.has("decks"),
    });
  }

  if (f.collection) {
    items.push({
      key: "collection",
      href: `/collection/${slug}`,
      title: t("detail.toolsCollection.title"),
      description: t("detail.toolsCollection.description"),
      category: "build",
      tone: "blue",
      spotlight: spotlights.has("collection"),
    });
  }

  if (f.deckChecker) {
    items.push({
      key: "deckChecker",
      href: `/games/${slug}/deck-checker`,
      title: t("detail.toolsDeckChecker.title"),
      description: t("detail.toolsDeckChecker.description"),
      category: "build",
      tone: "cyan",
      spotlight: spotlights.has("deckChecker"),
    });
  }

  // Le deck check par photo n'a pas de fanion : il vaut pour les jeux qu'il
  // sait lire, et seuls les admins le voient (la session n'est lue que là).
  if (isDeckCheckGame(game.slug) && (await canDeckCheck())) {
    items.push({
      key: "deckCheck",
      href: `/games/${slug}/deck-check`,
      title: t("DeckCheck.title"),
      description: t("DeckCheck.description"),
      category: "compete",
      tone: "amber",
      badge: t("detail.toolsBento.badges.admin"),
    });
  }

  if (f.products) {
    items.push({
      key: "products",
      href: `/games/${slug}/products`,
      title: t("detail.toolsProducts.title"),
      description: t("detail.toolsProducts.description"),
      category: "build",
      tone: "teal",
      spotlight: spotlights.has("products"),
    });
  }

  if (f.play) {
    items.push({
      key: "play",
      href: `/games/${slug}/play`,
      title: t("detail.toolsPlay.title"),
      description: t("detail.toolsPlay.description"),
      category: "play",
      tone: "accent",
      spotlight: spotlights.has("play"),
    });
  }

  if (isCompanionGame(game.slug)) {
    items.push({
      key: "companion",
      href: `/games/${slug}/companion`,
      title: t("detail.toolsTracker.title"),
      description: t("detail.toolsTracker.description"),
      category: "play",
      tone: "orange",
      spotlight: spotlights.has("companion"),
    });
  }

  if (f.timers) {
    items.push({
      key: "timers",
      href: `/games/${slug}/timers`,
      title: t("detail.toolsTimers.title"),
      description: t("detail.toolsTimers.description"),
      category: "play",
      tone: "cyan",
      spotlight: spotlights.has("timers"),
    });
  }

  if (f.cubes) {
    items.push({
      key: "cubes",
      href: `/games/${slug}/cubes`,
      title: t("detail.toolsCubes.title"),
      description: t("detail.toolsCubes.description"),
      category: "play",
      tone: "teal",
      spotlight: spotlights.has("cubes"),
    });
  }

  if (f.battleReports) {
    items.push({
      key: "battleReports",
      href: `/game-matches/new?gameId=${game.id}`,
      title: t("detail.toolsBattleReports.title"),
      description: t("detail.toolsBattleReports.description"),
      category: "play",
      tone: "amber",
      spotlight: spotlights.has("battleReports"),
    });
  }

  if (f.tournaments) {
    items.push({
      key: "tournaments",
      href: "/tournaments",
      title: t("detail.toolsTournaments.title"),
      description: t("detail.toolsTournaments.description"),
      category: "compete",
      tone: "emerald",
      spotlight: spotlights.has("tournaments"),
    });
  }

  if (f.rules) {
    items.push({
      key: "rules",
      href: `/games/${slug}/rules`,
      title: t("detail.toolsRules.title"),
      description: t("detail.toolsRules.description"),
      category: "learn",
      tone: "amber",
      spotlight: spotlights.has("rules"),
    });
  }

  if (f.policies) {
    items.push({
      key: "policies",
      href: `/games/${slug}/policies`,
      title: t("detail.toolsPolicies.title"),
      description: t("detail.toolsPolicies.description"),
      category: "learn",
      tone: "purple",
      spotlight: spotlights.has("policies"),
    });
  }

  if (f.quizz) {
    items.push({
      key: "quizz",
      href: `/games/${slug}/quizz`,
      title: t("detail.toolsQuizz.title"),
      description: t("detail.toolsQuizz.description"),
      category: "learn",
      tone: "pink",
      spotlight: spotlights.has("quizz"),
    });
  }

  const developersLink =
    game.slug === "riftbound"
      ? {
          href: `/games/${game.slug}/developers`,
          badge: "DEV",
          title: t("detail.toolsBento.developersTitle"),
          description: t("detail.toolsBento.developersDescription"),
          cta: t("detail.toolsBento.developersCta"),
        }
      : undefined;

  return (
    <div className="game-theme" style={accent.style}>
      <GameToolsBento
        eyebrow={t("detail.toolsBento.eyebrow")}
        heading={t("detail.tools")}
        items={items}
        categoryLabels={{
          all: t("detail.toolsBento.filters.all"),
          play: t("detail.toolsBento.filters.play"),
          build: t("detail.toolsBento.filters.build"),
          compete: t("detail.toolsBento.filters.compete"),
          learn: t("detail.toolsBento.filters.learn"),
        }}
        developersLink={developersLink}
      />
    </div>
  );
}

/**
 * Le direct de l'éditeur, s'il y en a un.
 *
 * Lu dans `game_streams` et non sur le jeu : le catalogue est servi en cache
 * pour des jours (`lib/db/games-cached.ts`), et un direct qui change toutes les
 * heures n'y aurait aucune fraîcheur. Voir `docs/GAME_LIVES.md`.
 */
async function GameLive({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const game = await requireGame(gameSlugOrId);

  // Le lien se lit avant la base : un jeu qui ne déclare pas de chaîne n'en a
  // aucune de suivie, et la section disparaît sans requête ni passage au rendu
  // dynamique. C'est le cas de la plupart des fiches.
  if (!game.links?.youtube) {
    return null;
  }

  // Le pilote Mongo touche à l'horloge en lisant, ce qu'un prérendu ne sait pas
  // figer, et aucune frontière n'y change rien.
  await connection();

  const stream = await getGameStream(game.id, "youtube");

  if (!stream?.live) {
    return null;
  }

  return <GameLiveSection stream={stream} gameName={game.name} />;
}

/**
 * Les dernières publications des réseaux de l'éditeur.
 *
 * Lues dans `game_social_posts` et non sur le jeu : le catalogue est servi en
 * cache pour des jours, et un contenu qui change deux fois par jour n'y aurait
 * aucune fraîcheur. Voir `docs/GAME_SOCIAL.md`.
 */
async function GameSocial({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const game = await requireGame(gameSlugOrId);

  // Le fanion avant la base : la plupart des fiches sortent ici, sans requête
  // et sans basculer au rendu dynamique.
  if (!game.features?.socialFeed) {
    return null;
  }

  // Le pilote Mongo touche à l'horloge en lisant, ce qu'un prérendu ne sait pas
  // figer, et aucune frontière n'y change rien.
  await connection();

  const posts = await listGameSocialPosts(game.id, SOCIAL_SECTION_LIMIT);
  const accent = readGameAccent(game);

  return (
    <GameSocialSection
      posts={posts}
      gameSlug={game.slug ?? gameSlugOrId}
      accentStyle={accent.style}
    />
  );
}

async function GamePublisher({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const game = await requireGame(gameSlugOrId);

  return <GamePublisherLinks game={game} />;
}

async function GameNews({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const game = await requireGame(gameSlugOrId);

  // Le fanion se lit avant la base : un jeu qui n'expose pas ses actualités
  // n'a pas à les faire lire, et la section disparaît sans requête.
  if (!game.features?.news) {
    return null;
  }

  // Le pilote Mongo touche à l'horloge en lisant les actualités, ce qu'un
  // prérendu ne sait pas figer, et aucune frontière n'y change rien.
  await connection();

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  const { news: latestNews } = await getNews({
    gameId: game.id,
    limit: 3,
    userId: session?.user?.id,
  });

  const accent = readGameAccent(game);

  return (
    <GameNewsSection
      news={latestNews}
      gameSlug={game.slug ?? gameSlugOrId}
      isLoggedIn={!!session?.user?.id}
      accentStyle={accent.style}
    />
  );
}

async function GameAgenda({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const game = await requireGame(gameSlugOrId);

  if (!game.featuredLairs || game.featuredLairs.length === 0) {
    return null;
  }

  // Le pilote Mongo touche à l'horloge en lisant les lieux, ce qu'un prérendu
  // ne sait pas figer, et aucune frontière n'y change rien.
  await connection();

  const featuredLairs = await getLairsByIds(game.featuredLairs);
  if (featuredLairs.length === 0) {
    return null;
  }

  const accent = readGameAccent(game);

  return (
    <FeaturedEventsAgenda
      featuredLairs={featuredLairs}
      gameName={game.name}
      gameId={game.id}
      accentStyle={accent.style}
    />
  );
}

async function GameCommunity({ params }: GameDetailPageProps) {
  const { gameSlugOrId } = await params;
  const [game, t] = await Promise.all([requireGame(gameSlugOrId), getTranslations("Games")]);
  const accent = readGameAccent(game);

  return (
    <section className="game-theme space-y-5" style={accent.style}>
      <div className="space-y-1">
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-[var(--game-accent-text)]">
          {t("detail.communityEyebrow")}
        </p>
        <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          {t("detail.communityTitle")}
        </h2>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Les parties en cours sont des rapports de bataille : sans eux, la
            tuile mènerait à une liste toujours vide. */}
        {game.features?.battleReports && (
          <Link
            href={`/game-matches?gameId=${game.id}`}
            className="group flex items-center gap-4 rounded-2xl game-bento-card p-5"
          >
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-blue-400/25 bg-blue-500/15 text-blue-300">
              <Users className="size-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white transition-colors group-hover:text-blue-200">
                {t("detail.communityMatches.title")}
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-white/60">
                {t("detail.communityMatches.description")}
              </p>
            </div>
          </Link>
        )}

        <Link
          href={`/events?gameId=${game.id}`}
          className="group flex items-center gap-4 rounded-2xl game-bento-card p-5"
        >
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-purple-400/25 bg-purple-500/15 text-purple-300">
            <Calendar className="size-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white transition-colors group-hover:text-purple-200">
              {t("detail.communityEvents.title")}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-white/60">
              {t("detail.communityEvents.description")}
            </p>
          </div>
        </Link>

        <Link
          href={`/lairs?gameId=${game.id}`}
          className="group flex items-center gap-4 rounded-2xl game-bento-card p-5"
        >
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-500/15 text-emerald-300">
            <MapPin className="size-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white transition-colors group-hover:text-emerald-200">
              {t("detail.communityLairs.title")}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-white/60">
              {t("detail.communityLairs.description")}
            </p>
          </div>
        </Link>

        {game.features?.campaigns && (
          <Link
            href="/play-groups"
            className="group flex items-center gap-4 rounded-2xl game-bento-card p-5"
          >
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-cyan-400/25 bg-cyan-500/15 text-cyan-300">
              <UsersRound className="size-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white transition-colors group-hover:text-cyan-200">
                {t("detail.communityGroups.title")}
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-white/60">
                {t("detail.communityGroups.description")}
              </p>
            </div>
          </Link>
        )}
      </div>
    </section>
  );
}

import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation.ts";
import type { GameSocialPost } from "@/lib/types/GameSocialPost";
import SocialPostCard from "./social/SocialPostCard.tsx";

const SOCIAL_HUB_PREVIEW_COUNT = 4;

/**
 * « Sur les réseaux », en aperçu compact sur la fiche du jeu.
 *
 * Une seule rangée de quatre publications sur grand écran pour éviter un mur
 * vertical qui écrase l'agenda et la communauté ; l'ensemble du flux reste à
 * un clic sur `/games/[slug]/social`.
 */
export async function GameSocialSection({
  posts,
  gameSlug,
  accentStyle,
}: {
  posts: GameSocialPost[];
  gameSlug: string;
  accentStyle?: React.CSSProperties;
}) {
  if (posts.length === 0) {
    return null;
  }

  const t = await getTranslations("Games.detail.social");
  const visiblePosts = posts.slice(0, SOCIAL_HUB_PREVIEW_COUNT);

  return (
    <section className="game-theme space-y-5" style={accentStyle}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-white/50">
            {t("eyebrow")}
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {t("title")}
          </h2>
        </div>

        <Link
          href={`/games/${gameSlug}/social`}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.06] px-4 py-1.5 text-xs font-medium text-white/85 transition-colors hover:border-white/25 hover:bg-white/[0.12] hover:text-white"
        >
          {t("viewAll")}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {visiblePosts.map((post) => (
          <SocialPostCard key={post.id} post={post} />
        ))}
      </div>
    </section>
  );
}

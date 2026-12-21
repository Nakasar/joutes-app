import Image from "next/image";
import { DateTime } from "luxon";
import { ArrowRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation.ts";
import type { Locale } from "@/i18n/config.ts";
import type { News } from "@/lib/types/News.ts";
import { localizeNews, newsOriginalLang, newsPath, resolveNewsLang } from "@/lib/news/localize.ts";
import LikeButton from "@/app/[locale]/(app)/news/[newsId]/LikeButton.tsx";

type GameNewsSectionProps = {
  news: News[];
  gameSlug: string;
  isLoggedIn: boolean;
  accentStyle?: React.CSSProperties;
};

/**
 * Les dernières actualités du jeu, en mise en page « magazine » :
 * un article à la une en grand format accompagné des brèves empilées à droite.
 */
export async function GameNewsSection({
  news,
  gameSlug,
  isLoggedIn,
  accentStyle,
}: GameNewsSectionProps) {
  if (news.length === 0) {
    return null;
  }

  const [t, tNews, locale] = await Promise.all([
    getTranslations("Games"),
    getTranslations("Games.news"),
    getLocale(),
  ]);

  const [featured, ...secondary] = news;

  const formatItem = (item: News) => {
    const localized = localizeNews(item, resolveNewsLang(item, locale as Locale));
    const href = newsPath(item.id, localized.lang, newsOriginalLang(item));
    const date = DateTime.fromJSDate(new Date(item.createdAt))
      .setLocale(locale)
      .toLocaleString(DateTime.DATE_FULL);
    const authorName =
      item.author?.displayName && item.author?.discriminator
        ? `${item.author.displayName}#${item.author.discriminator}`
        : tNews("unknownAuthor");

    return { item, localized, href, date, authorName };
  };

  const lead = formatItem(featured);
  const briefs = secondary.map(formatItem);

  return (
    <section className="game-theme space-y-6" style={accentStyle}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-[var(--game-accent-text)]">
            {t("detail.news.eyebrow")}
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {t("detail.news.title")}
          </h2>
        </div>

        <Link
          href={`/games/${gameSlug}/news`}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.06] px-4 py-1.5 text-xs font-medium text-white/85 transition-colors hover:border-white/25 hover:bg-white/[0.12] hover:text-white"
        >
          {t("detail.news.viewAll")}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>

      <div className={briefs.length > 0 ? "grid gap-5 lg:grid-cols-12" : "grid gap-5"}>
        {/* Article à la une */}
        <article
          className={`group relative flex min-h-[300px] flex-col justify-end overflow-hidden rounded-2xl game-bento-card p-6 ${
            briefs.length > 0 ? "lg:col-span-7" : ""
          }`}
        >
          {lead.item.banner ? (
            <div className="pointer-events-none absolute inset-0">
              <Image
                src={lead.item.banner}
                alt={lead.localized.title.text}
                fill
                className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                unoptimized
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#07090e] via-[#07090e]/75 to-[#07090e]/20" />
            </div>
          ) : (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[var(--game-accent-14)] via-[#0d1320] to-[#07090e]"
            />
          )}

          <div className="relative z-10 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/70">
              <span className="rounded-full border border-[var(--game-accent-36)] bg-[var(--game-accent-14)] px-2.5 py-0.5 font-semibold text-[var(--game-accent-text)]">
                {t("detail.news.featuredBadge")}
              </span>
              <span>{lead.date}</span>
              <span aria-hidden>·</span>
              <span>{lead.authorName}</span>
            </div>

            <Link href={lead.href} className="block">
              <h3
                className="text-xl font-bold leading-snug text-white transition-colors group-hover:text-[var(--game-accent-text)] sm:text-2xl"
                lang={lead.localized.title.lang}
              >
                {lead.localized.title.text}
              </h3>
            </Link>

            <p
              className="line-clamp-2 max-w-xl text-sm leading-relaxed text-white/75"
              lang={lead.localized.summary.lang}
            >
              {lead.localized.summary.text}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Link
                href={lead.href}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--game-accent-text)] transition-transform group-hover:translate-x-0.5"
              >
                {tNews("readMore")}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>

              <LikeButton
                newsId={lead.item.id}
                initialLiked={lead.item.userHasLiked ?? false}
                initialCount={lead.item.likesCount}
                isLoggedIn={isLoggedIn}
              />
            </div>
          </div>
        </article>

        {/* Brèves empilées à droite */}
        {briefs.length > 0 && (
          <div className="flex flex-col gap-5 lg:col-span-5">
            {briefs.map((brief) => (
              <article
                key={brief.item.id}
                className="group flex flex-1 flex-col justify-between gap-4 rounded-2xl game-bento-card p-5"
              >
                <div className="flex items-start gap-4">
                  {brief.item.banner && (
                    <Link
                      href={brief.href}
                      className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-white/10 sm:size-24"
                    >
                      <Image
                        src={brief.item.banner}
                        alt={brief.localized.title.text}
                        fill
                        className="object-cover transition-transform duration-300 group-hover:scale-105"
                        unoptimized
                      />
                    </Link>
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/55">
                      <span>{brief.date}</span>
                      <span aria-hidden>·</span>
                      <span className="truncate">{brief.authorName}</span>
                    </div>
                    <Link href={brief.href} className="block">
                      <h3
                        className="line-clamp-2 text-base font-bold leading-snug text-white transition-colors group-hover:text-[var(--game-accent-text)]"
                        lang={brief.localized.title.lang}
                      >
                        {brief.localized.title.text}
                      </h3>
                    </Link>
                    <p
                      className="line-clamp-2 text-xs leading-relaxed text-white/65"
                      lang={brief.localized.summary.lang}
                    >
                      {brief.localized.summary.text}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                  <Link
                    href={brief.href}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--game-accent-text)] hover:underline"
                  >
                    {tNews("readMore")}
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                  <LikeButton
                    newsId={brief.item.id}
                    initialLiked={brief.item.userHasLiked ?? false}
                    initialCount={brief.item.likesCount}
                    isLoggedIn={isLoggedIn}
                  />
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

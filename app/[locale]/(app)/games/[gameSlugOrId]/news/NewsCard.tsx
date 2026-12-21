import { Link } from "@/i18n/navigation.ts";
import Image from "next/image";
import { DateTime } from "luxon";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, Newspaper } from "lucide-react";
import { News } from "@/lib/types/News.ts";
import { localizeNews, newsOriginalLang, newsPath, resolveNewsLang } from "@/lib/news/localize.ts";
import type { Locale } from "@/i18n/config.ts";
import { Badge } from "@/components/ui/badge.tsx";
import LikeButton from "@/app/[locale]/(app)/news/[newsId]/LikeButton.tsx";

type NewsCardProps = {
  news: News;
  isLoggedIn: boolean;
  compact?: boolean;
};

export default async function NewsCard({ news, isLoggedIn, compact = false }: NewsCardProps) {
  const t = await getTranslations("Games.news");
  const locale = await getLocale();

  // La carte parle la langue du lecteur, et son lien mène droit à cette
  // version-là plutôt qu'à la VO qu'il faudrait ensuite quitter.
  const localized = localizeNews(news, resolveNewsLang(news, locale as Locale));
  const href = newsPath(news.id, localized.lang, newsOriginalLang(news));

  const date = DateTime.fromJSDate(new Date(news.createdAt))
    .setLocale(locale)
    .toLocaleString(DateTime.DATE_FULL);
  const authorName =
    news.author?.displayName && news.author?.discriminator
      ? `${news.author.displayName}#${news.author.discriminator}`
      : t("unknownAuthor");

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-lg">
      <Link
        href={href}
        className="relative block aspect-[16/9] w-full overflow-hidden border-b border-border/50 bg-muted/30"
      >
        {news.banner ? (
          <>
            <Image
              src={news.banner}
              alt={localized.title.text}
              fill
              className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              unoptimized
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent"
            />
          </>
        ) : (
          <div
            aria-hidden
            className="flex size-full items-center justify-center bg-gradient-to-br from-primary/12 via-muted/40 to-card"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--foreground) 10%, transparent) 1px, transparent 0)",
              backgroundSize: "18px 18px",
            }}
          >
            <div className="flex size-12 items-center justify-center rounded-2xl border border-primary/25 bg-card/85 text-primary shadow-sm backdrop-blur-sm">
              <Newspaper className="size-6" />
            </div>
          </div>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{date}</span>
          <span aria-hidden>·</span>
          <span className="truncate">{authorName}</span>
        </div>

        <Link href={href} className="mt-2 block">
          <h3
            className="line-clamp-2 text-lg font-bold leading-snug text-foreground transition-colors group-hover:text-primary"
            lang={localized.title.lang}
          >
            {localized.title.text}
          </h3>
        </Link>

        <p
          className={`mt-2 text-sm leading-relaxed text-muted-foreground ${compact ? "line-clamp-2" : "line-clamp-3"}`}
          lang={localized.summary.lang}
        >
          {localized.summary.text}
        </p>

        {!compact && news.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {news.tags.map((tag) => (
              <Badge key={tag} variant="outline" className="text-xs font-normal">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
          <Link
            href={href}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary transition-colors hover:underline"
          >
            <span>{t("readMore")}</span>
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>

          <LikeButton
            newsId={news.id}
            initialLiked={news.userHasLiked ?? false}
            initialCount={news.likesCount}
            isLoggedIn={isLoggedIn}
          />
        </div>
      </div>
    </article>
  );
}

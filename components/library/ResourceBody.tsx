"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkRichText } from "@/lib/rich-text/remark";
import { Crown, Eye, EyeOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { splitGmBlocks } from "@/lib/library/model";

/** Une adresse de lien sûre : http(s), courriel, ou ancre de la page. */
function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const value = href.trim();
  if (value.startsWith("#")) return value;
  return /^(https?:|mailto:)/i.test(value) ? value : undefined;
}

/** Du markdown de membre : pas de HTML brut, liens ouverts à part. */
export function LibraryMarkdown({ markdown }: { markdown: string }) {
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkRichText]}
        components={{
          // react-markdown neutralise déjà `javascript:` ; on ne garde de toute façon que le web et le courriel.
          a: ({ href, children }) =>
            safeHref(href) ? (
              <a href={safeHref(href)} target="_blank" rel="noopener noreferrer nofollow ugc">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          img: ({ src, alt }) => {
            const url = typeof src === "string" ? safeHref(src) : undefined;
            // eslint-disable-next-line @next/next/no-img-element
            return url ? <img src={url} alt={alt ?? ""} className="max-w-full rounded-md" loading="lazy" /> : null;
          },
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

/**
 * Le texte d'une ressource, ses blocs `:::meneur` repliés : un joueur qui lit
 * le scénario de sa prochaine partie ne tombe pas sur l'intrigue par mégarde.
 * C'est une protection contre le divulgâchage, pas un secret : le meneur et
 * les joueurs lisent la même page.
 */
export function ResourceBody({ body }: { body: string }) {
  const t = useTranslations("Library.resource");
  const segments = splitGmBlocks(body);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());

  const toggle = (index: number) =>
    setRevealed((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  return (
    <div className="flex flex-col gap-4">
      {segments.map((segment, index) =>
        segment.gm ? (
          <div key={index} className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-200">
                <Crown className="size-4" />
                {t("gmBlock")}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => toggle(index)}>
                {revealed.has(index) ? <EyeOff /> : <Eye />}
                {revealed.has(index) ? t("gmHide") : t("gmReveal")}
              </Button>
            </div>
            {revealed.has(index) ? (
              <div className="mt-3">
                <LibraryMarkdown markdown={segment.text} />
              </div>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">{t("gmBlockHint")}</p>
            )}
          </div>
        ) : segment.text.trim() ? (
          <LibraryMarkdown key={index} markdown={segment.text} />
        ) : null
      )}
    </div>
  );
}

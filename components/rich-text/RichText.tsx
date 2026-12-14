"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";
import { isAppBlobImageUrl } from "@/lib/media/blob-image-url";
import { remarkLiteralHeadings, remarkRichText } from "@/lib/rich-text/remark";

/** Une adresse de lien sûre : web, courriel, chemin du site ou ancre. */
function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const value = href.trim();
  if (/^(https?:|mailto:|tel:)/i.test(value) || value.startsWith("#") || (value.startsWith("/") && !value.startsWith("//"))) {
    return value;
  }
  return undefined;
}

const REMARK_PLUGINS = [remarkGfm, remarkRichText];
const PLAIN_REMARK_PLUGINS = [remarkGfm, remarkLiteralHeadings, remarkRichText];

/**
 * Le rendu d'un texte écrit avec l'éditeur (RichTextEditor) : Markdown GFM,
 * retours à la ligne gardés, cartes citées `[[Nom]]`, pas de HTML brut.
 * Les textes qui ont besoin des fiches de cartes au survol passent par
 * `AnnotatedMarkdown`, qui lit la même syntaxe.
 */
export default function RichText({
  markdown,
  className,
  size = "sm",
  inheritColor = false,
  headings = false,
}: {
  markdown: string;
  className?: string;
  /** `sm` pour les champs courts (commentaires, descriptions), `base` pour un article. */
  size?: "sm" | "base";
  /** Le texte garde la couleur de son parent (texte atténué d'une carte, d'un commentaire…). */
  inheritColor?: boolean;
  /**
   * Titres lus comme des titres : seulement pour un champ rempli par l'éditeur
   * complet. Ailleurs (éditeur compact, anciens textes bruts), un `# …` reste
   * du texte.
   */
  headings?: boolean;
}) {
  if (!markdown.trim()) return null;
  return (
    <div
      className={cn(
        "prose dark:prose-invert max-w-none break-words prose-a:text-blue-600 dark:prose-a:text-blue-400 prose-img:rounded-md",
        size === "sm" && "prose-sm",
        inheritColor &&
          "[--tw-prose-body:currentColor] [--tw-prose-invert-body:currentColor] [--tw-prose-bullets:currentColor] [--tw-prose-invert-bullets:currentColor] [--tw-prose-counters:currentColor] [--tw-prose-invert-counters:currentColor]",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={headings ? REMARK_PLUGINS : PLAIN_REMARK_PLUGINS}
        components={{
          a: ({ href, children }) => {
            const url = safeHref(href);
            if (!url) return <span>{children}</span>;
            const external = /^https?:/i.test(url);
            return (
              <a href={url} {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" } : {})}>
                {children}
              </a>
            );
          },
          img: ({ src, alt }) => {
            const url = typeof src === "string" ? safeHref(src) : undefined;
            if (!url) return null;
            // Seules nos images s'affichent : une image d'ailleurs ferait charger
            // à chaque lecteur une adresse tierce (cf. lib/media/blob-image-url.ts).
            if (!isAppBlobImageUrl(url) && !/^\/(?!\/)/.test(url)) {
              return (
                <a href={url} target="_blank" rel="noopener noreferrer nofollow ugc">
                  {alt || url}
                </a>
              );
            }
            // eslint-disable-next-line @next/next/no-img-element
            return <img src={url} alt={alt ?? ""} className="max-w-full" loading="lazy" />;
          },
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

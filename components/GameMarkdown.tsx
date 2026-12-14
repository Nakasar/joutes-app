"use client";

import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkRichText } from "@/lib/rich-text/remark";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { KeywordBadge } from "@/components/games/KeywordBadge";
import CardNameHoverPopover from "@/components/CardNameHoverPopover";
import { CardNameMatch } from "@/lib/db/cards";

// rehype-raw alone lets embedded raw HTML through completely unsanitized —
// e.g. a literal <script> tag renders and executes as-is. rehype-sanitize
// strips dangerous tags/attributes (script, event handlers, javascript:
// URLs, ...) from the whole tree, so it must always run right after
// rehype-raw when raw HTML is allowed. The schema is extended to keep
// allowing our keyword:// and card:// pseudo-links, which the default
// schema's protocol allowlist would otherwise strip.
const sanitizeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), "keyword", "card"],
  },
};

export default function GameMarkdown({
  markdown,
  cardsById = {},
  gameSlug,
  ruleLang,
  allowRawHtml = false,
}: {
  markdown: string;
  cardsById?: Record<string, CardNameMatch>;
  gameSlug: string;
  ruleLang: "en" | "fr";
  /** Renders raw HTML embedded in the markdown (e.g. existing policy content authored with HTML tags). */
  allowRawHtml?: boolean;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkRichText]}
      rehypePlugins={allowRawHtml ? [rehypeRaw, [rehypeSanitize, sanitizeSchema]] : []}
      // react-markdown's default URL sanitizer only allows a fixed list of
      // "safe" protocols (http/https/mailto/...) and silently blanks out
      // anything else — including our keyword:// and card:// pseudo-links —
      // so keywords/card mentions would render as plain unstyled text.
      urlTransform={(url) =>
        url.startsWith("keyword://") || url.startsWith("card://") ? url : defaultUrlTransform(url)
      }
      components={{
        img: ({ src, alt }) => {
          if (typeof src === "string" && src.includes("/riot-glyphs/")) {
            return (
              <img src={src} alt={alt ?? ""} className="inline h-4 w-4 align-middle mx-0.5" />
            );
          }
          return <img src={src} alt={alt ?? ""} className="max-w-full rounded-md" />;
        },
        a: ({ href, children }) => {
          if (href?.startsWith("keyword://")) {
            const [id, shape] = href.slice("keyword://".length).split("/");
            return (
              <KeywordBadge
                id={id}
                shape={shape === "arrow" ? "arrow" : undefined}
                asLink
                href={`/games/${gameSlug}/rules/CR?lang=${ruleLang}#rule-${id}`}
              >
                {children}
              </KeywordBadge>
            );
          }

          if (href?.startsWith("card://")) {
            const id = href.slice("card://".length);
            const card = cardsById[id];
            if (!card) return <>{children}</>;
            return (
              <CardNameHoverPopover card={card} gameSlug={gameSlug} ruleLang={ruleLang}>
                {children}
              </CardNameHoverPopover>
            );
          }

          return (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
              {children}
            </a>
          );
        },
      }}
    >
      {markdown}
    </ReactMarkdown>
  );
}

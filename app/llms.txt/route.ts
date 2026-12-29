import { CRAWLER_CACHE_CONTROL } from "@/lib/net/crawler-cache";
import { buildLlmsTxt } from "@/lib/well-known/data-access";

/** `/llms.txt` : ce qu'un agent IA doit lire avant d'écrire du code sur Joutes. */
export function GET() {
  return new Response(buildLlmsTxt(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": CRAWLER_CACHE_CONTROL,
    },
  });
}

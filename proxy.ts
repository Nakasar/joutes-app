import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import createIntlProxy from 'next-intl/middleware'

import { routing } from '@/i18n/routing'
import { isCredentialedOrigin } from '@/lib/net/own-origins'
import { isBlockedMetaBot, isMetaPath } from '@/lib/net/meta-bots'
import { META_PAUSED, metaPausedPage } from '@/lib/meta/paused'
import { isBlockedBot, pagePathBehind } from '@/lib/net/blocked-bots'
import { isProbePath } from '@/lib/net/probe-paths'
import { isCloudScraper, requestAddress, requestCountry } from '@/lib/net/cloud-clients'
import { refusalBody } from '@/lib/well-known/data-access'

const intlProxy = createIntlProxy(routing);

/**
 * Deux responsabilités qui ne se croisent jamais, sur deux familles d'adresses
 * disjointes : le CORS pour l'API, la résolution de langue pour les pages.
 *
 * L'API ne passe pas par la langue — ses réponses sont du JSON, pas des pages —
 * et les pages n'ont pas besoin du CORS. Les traiter dans le même passage évite
 * d'avoir deux proxys, que Next ne permet de toute façon pas.
 */
export function proxy(request: NextRequest) {
  // La page visée, même demandée par la route de conversion en markdown.
  const pagePath = pagePathBehind(request.nextUrl.pathname);

  // Sondes de scanners (`lib/net/probe-paths.ts`) : rien de tel n'existe ici,
  // et la réponse part sans rendu ni base.
  if (isProbePath(request.nextUrl.pathname)) {
    return new NextResponse("Not found.", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  // Robots d'IA et robots indésirables (`lib/net/blocked-bots.ts`), API
  // comprise : refus avant tout rendu, sauf le serveur MCP et son OAuth. Le
  // corps dit où lire les mêmes données (`lib/well-known/data-access.ts`).
  if (isBlockedBot(pagePath, request.headers.get("user-agent"))) {
    return new NextResponse(refusalBody("Robot non admis. / Automated access to this address is not allowed.", pagePath), {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
    });
  }

  // Faux navigateurs venus d'un centre de données ou du réseau GTT (`lib/net/cloud-clients.ts`) :
  // refus avant tout rendu, avec l'adresse de l'API et de l'export d'un jeu.
  if (
    isCloudScraper(
      pagePath,
      request.headers.get("user-agent"),
      requestAddress(request.headers),
      requestCountry(request.headers),
    )
  ) {
    return new NextResponse(refusalBody(
      `Lecture automatisée non admise depuis un centre de données.
Automated access to pages from a data center is not allowed.

Vous êtes une personne et vous voyez ce message ? Écrivez-nous : https://discord.gg/dZEGkZwJGB
If you are a person seeing this message, please contact us: https://discord.gg/dZEGkZwJGB`,
      pagePath,
    ), {
      status: 403,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow",
        Link: '</api/docs>; rel="service-desc", </en/integrations/api>; rel="service-doc", </llms.txt>; rel="help"',
      },
    });
  }

  if (request.nextUrl.pathname.startsWith("/api/")) {
    const origin = request.headers.get("origin");
    const res = NextResponse.next();

    // Le cookie de session n'est accordé qu'à nos propres pages et à
    // l'application mobile (`lib/net/own-origins.ts`). Renvoyer l'origine
    // appelante quelle qu'elle soit, avec `Allow-Credentials`, laissait
    // n'importe quel site lire l'API au nom d'un compte connecté dès que le
    // navigateur joignait le cookie.
    //
    // Les autres origines restent servies, sans identifiants : l'API publique
    // et les clés `jts_…` (en-tête `Authorization`, qui n'est pas un
    // « identifiant » au sens du CORS) continuent de fonctionner depuis un
    // site tiers.
    if (isCredentialedOrigin(origin)) {
      res.headers.set("Access-Control-Allow-Origin", origin!);
      res.headers.set("Access-Control-Allow-Credentials", "true");
    } else if (origin) {
      res.headers.set("Access-Control-Allow-Origin", "*");
    }
    // La réponse dépend de l'origine : un cache partagé ne doit pas servir à
    // l'une les en-têtes calculés pour l'autre.
    res.headers.append("Vary", "Origin");
    res.headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    // `x-joutes-locale` : la langue des libellés des modèles de fiche officiels.
    res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, x-joutes-locale");

    return res;
  }

  // La méta est coupée pour tout le monde (`lib/meta/paused.ts`) : la page
  // d'attente part d'ici, sans rendu ni base, quels que soient les filtres.
  if (META_PAUSED && isMetaPath(request.nextUrl.pathname)) {
    return new NextResponse(metaPausedPage(), {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Retry-After": "86400",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  // Les robots n'ont rien à faire sur la méta, qui recalcule ses statistiques
  // à chaque adresse (`lib/net/meta-bots.ts`) : refus avant tout rendu.
  if (isBlockedMetaBot(request.nextUrl.pathname, request.headers.get("user-agent"))) {
    return new NextResponse("Robots non admis sur cette page.", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
    });
  }

  // Hors API, seule reste la négociation de langue : `next-intl` lit le
  // préfixe s'il y en a un, sinon le cookie `NEXT_LOCALE`, sinon
  // `accept-language` — exactement l'ordre que `getUserLocale` appliquait au
  // rendu, désormais résolu avant lui.
  //
  // Aucun en-tête CORS ici : le proxy ne s'exécutait jusqu'ici que sur `/api/`,
  // les pages n'en ont jamais porté, et ce n'est pas à cette migration d'en
  // ajouter.
  return intlProxy(request);
}

export const config = {
  /*
   * Tout sauf ce qui n'est ni une page ni l'API : les fichiers internes de
   * Next, les ressources statiques, et les adresses qui doivent rester à la
   * racine quelle que soit la langue — découverte (`.well-known`), robots et
   * plans de site, MCP, et les fichiers d'icônes servis depuis `app/`.
   *
   * Les deux lignes suivantes font revenir dans le proxy les chemins à point
   * que seuls les scanners demandent (`lib/net/probe-paths.ts`, dont la liste
   * d'extensions est recopiée ici : `matcher` n'accepte que des littéraux).
   */
  matcher: [
    '/((?!_next|_vercel|\\.well-known|mcp|discord|auth\\.md|robots\\.txt|sitemap\\.xml|sitemap_index\\.xml|sitemaps|favicon\\.ico|icon\\.png|apple-icon\\.png|.*\\..*).*)',
    '/(.*\\.(?:php|phtml|asp|aspx|jsp|cgi|env|sql|bak|old|orig|ini|yml|yaml|conf|config|log|sh|swp|pem|key)\\d?)',
    '/((?:.*/)?\\.(?!well-known).*)',
  ],
};

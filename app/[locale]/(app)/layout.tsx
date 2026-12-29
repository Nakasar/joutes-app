import { Suspense } from "react";
import { Analytics } from "@vercel/analytics/next"
import type { Metadata } from "next";
import { DATA_ACCESS_SUMMARY, DATA_ACCESS_TITLE, LLMS_TXT_PATH } from "@/lib/well-known/data-access.ts";
import { OG_DEFAULTS } from "@/lib/seo/open-graph.ts";
import { Geist, Geist_Mono } from "next/font/google";
import "../../globals.css";
import HeaderWithGames from "@/components/HeaderWithGames.tsx";
import HeaderFallback from "@/components/HeaderFallback.tsx";
import FooterFallback from "@/components/FooterFallback.tsx";
import { DateTime } from "luxon";
import { cacheLife } from "next/cache";
import { QuietLink } from "@/components/navigation/QuietLink.tsx";
import { Github } from "lucide-react";
import WinterDecorations from "@/components/WinterDecorations.tsx";
import HalloweenDecorations from "@/components/HalloweenDecorations.tsx";
import WebMcpTools from "@/components/WebMcpTools.tsx";
import { Toaster } from "@/components/ui/sonner.tsx";
import { UnlockWatcher } from "@/components/achievements/UnlockWatcher.tsx";
import {NextIntlClientProvider} from "next-intl";
import {getMessages, getTranslations, setRequestLocale} from "next-intl/server";
import {pickMessages, SHARED_NAMESPACES} from "@/i18n/client-messages.ts";
import {locale as rootLocale} from "next/root-params";
import {notFound} from "next/navigation";
import {locales, type Locale} from "@/i18n/config.ts";
import {ThemeProvider} from "next-themes";
import {ThemeToggle} from "@/components/theme-toggle.tsx";
import { InAppHistoryTracker } from "@/components/navigation/InAppHistoryTracker.tsx";

/**
 * Les langues préfabriquées : chacune reçoit sa propre coquille, au lieu d'une
 * seule impossible à figer parce qu'un cookie en décidait le contenu.
 *
 * Seules `fr` et `en` y figurent, alors que `locales` en compte quatre : `de` et
 * `it` sont rendues à la demande. Le commentaire annonçait « les quatre »
 * depuis que la liste a été réduite.
 */
export function generateStaticParams() {
  return [{ locale: 'fr' }, { locale: 'en' }];
}

// Charger le thème hivernal si activé
const isWinterTheme = process.env.NEXT_PUBLIC_THEME === "winter";
// Idem pour l'habillage d'Halloween. Les deux ne peuvent pas coexister :
// NEXT_PUBLIC_THEME ne porte qu'une valeur, et deux palettes ne se mélangent pas.
const isHalloweenTheme = process.env.NEXT_PUBLIC_THEME === "halloween";

/**
 * L'année du pied de page est lue au rendu, ce qu'un prérendu ne sait pas
 * figer : mise en cache sans échéance, elle reste dans la coquille statique de
 * toutes les pages au lieu d'y ouvrir un trou qui n'attend qu'un changement
 * d'année.
 */
async function getCurrentYear() {
  "use cache";
  cacheLife("max");

  return DateTime.now().year;
}

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://www.joutes.app"),
  title: {
    default: "Joutes - Ligues et rencontres multi-jeux à proximité",
    template: "%s - Joutes",
  },
  description: "Ligues et rencontres multi-jeux à proximité pour les passionnés de jeux de cartes à collectionner et de jeux de société. Trouvez des événements organisés et consultez les règles et rulings communautaires.",
  applicationName: "Joutes App",
  keywords: ["tcg", "board games", "events", "organized play", "rules", "rulings", "cards", "local gaming community", "local game stores"],
  creator: "Nakasar",
  publisher: "Nakasar",
  // Ni titre, ni description, ni URL ici : une page qui n'écrit pas son propre
  // `openGraph` reprend alors son `title` et sa `description` (Next les recopie),
  // au lieu d'afficher le slogan de l'accueil quand on la partage sur Discord.
  // Une page qui écrit `openGraph` le remplace en entier : passer par
  // `ogImage()` (lib/seo/open-graph.ts) pour garder ces champs.
  openGraph: OG_DEFAULTS,
  twitter: {
    card: "summary_large_image",
    site: "@JoutesApp",
  },
};

/**
 * La coquille : tout ce qui se prérend sans connaître la langue.
 *
 * Sous Cache Components, `dynamicParams` est interdit : toute route à segment
 * dynamique a donc forcément une coquille de repli, servie quand le paramètre
 * n'était pas connu au build. Dans cette coquille **aucun paramètre n'est
 * résolu, pas même `[locale]`** — lire la langue ici la vidait, et avec elle le
 * prérendu de toutes ces routes (mesuré : fichiers de 0 octet).
 *
 * D'où le partage : ce composant ne contient que du non-localisé — la structure
 * du document, les polices, le thème. Le reste est derrière `<Suspense>`.
 *
 * Ça ne coûte rien aux routes **sans segment dynamique** : elles n'ont pas de
 * coquille partagée, la langue y est connue, `LocalizedFrame` rend d'un trait
 * et son contenu atterrit dans le HTML statique comme avant. Mesuré :
 * `/fr/games.html` fait 235 690 o après la bascule, contre 223 738 o avant.
 *
 * Sur une route **à segment dynamique**, en revanche, la frontière suspend
 * toujours — y compris sur un chemin énuméré par `generateStaticParams`, la
 * lecture de la langue y restant une donnée de requête. Le cadre est prérendu,
 * le contenu part en flux : `◐` et non `○`. C'est le prix de la coquille
 * partagée, et c'est un gain net, puisque ces routes ne prérendaient rien du
 * tout auparavant.
 */
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // `lang` est posé par `HtmlLang`, plus bas : c'est un attribut, il ne peut
    // pas attendre une frontière, et le calculer ici viderait la coquille.
    <html suppressHydrationWarning>
      <head>
        {/* Vérification du site par Impact (affiliation). La balise est recopiée
            telle qu'Impact la donne, avec `value` et non `content` : c'est
            celle que son vérificateur lit. `value` n'étant pas un attribut
            typé de `<meta>`, il passe par une décomposition. */}
        <meta name="impact-site-verification" {...{ value: "8d3423f5-8f0a-4f83-8952-3496a9f547c6" }} />
        {/* Pour l'agent IA qui lit le HTML avant d'écrire un scraper : les
            mêmes données existent en JSON (lib/well-known/data-access.ts). */}
        <meta name="data-access" content={DATA_ACCESS_SUMMARY} />
        <link rel="help" type="text/plain" href={LLMS_TXT_PATH} title={DATA_ACCESS_TITLE} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen${isWinterTheme ? ' winter-theme' : ''}${isHalloweenTheme ? ' halloween-theme' : ''}`}
      >
        {/* Le thème ne dépend pas de la langue : il reste dans la coquille,
            sinon le repli s'afficherait en clair avant de basculer. */}
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <Suspense fallback={<AppFrameFallback />}>
            <LocalizedFrame>{children}</LocalizedFrame>
          </Suspense>
          <Toaster />
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}

/** La silhouette du cadre, le temps que la langue soit connue. */
function AppFrameFallback() {
  return (
    <div className="relative min-h-screen flex flex-col pb-(--nav-bottom)">
      <HeaderFallback />
      <main className="flex-1" />
      <FooterFallback />
    </div>
  );
}

/**
 * Pose `lang` sur `<html>` depuis une frontière.
 *
 * L'attribut ne peut pas être calculé dans la coquille. Sur un chemin connu, ce
 * script est inclus dans le HTML statique et s'exécute avant tout rendu
 * visible ; sur la coquille de repli il arrive avec le flux. Ce qu'on perd est
 * précis : `lang` absent à l'analyse du document. Une langue non déclarée
 * plutôt qu'une langue fausse.
 */
function HtmlLang({ locale }: { locale: string }) {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `document.documentElement.lang=${JSON.stringify(locale)}`,
      }}
    />
  );
}

async function LocalizedFrame({ children }: { children: React.ReactNode }) {
  // `next/root-params` plutôt que la prop `params` : la promesse `params` porte
  // les paramètres de la route entière, et l'attendre depuis le layout obligeait
  // à connaître des segments situés plus bas.
  const locale = await rootLocale();

  if (!locales.includes(locale as Locale)) {
    notFound();
  }

  // Fixe la langue pour tout le sous-arbre rendu ici. Sans cet appel, les
  // fonctions de traduction retomberaient sur une lecture par requête et
  // rouvriraient le trou que cette migration vient de fermer.
  setRequestLocale(locale);

  // Le navigateur ne reçoit ici que les textes communs : chaque section ajoute
  // les siens (`i18n/client-messages.ts`). Tout le catalogue pesait ~350 Ko
  // dans chaque page.
  const messages = pickMessages(await getMessages({ locale }), SHARED_NAMESPACES);
  const t = await getTranslations({ locale, namespace: "Navigation.footer" });

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <HtmlLang locale={locale} />
      {/* Expose les outils du site aux agents IA (WebMCP) ; ne rend rien.

          La frontière n'est pas décorative : le composant lit le chemin
          courant, inconnu au prérendu d'une route à segment dynamique. Sans
          elle, il bloquait toutes ces routes depuis le layout — les routes
          statiques passaient, leur chemin étant connu, ce qui masquait la
          cause. Le repli est vide parce qu'il n'y a rien à approcher : ce
          composant ne rend rien. */}
      <Suspense fallback={null}>
        <WebMcpTools />
      </Suspense>
      {/* Compte les pages parcourues, pour que les boutons « retour » ramènent
          là d'où l'on vient (voir `BackLink`). Ne rend rien ; même frontière
          que ci-dessus, et pour la même raison : il lit le chemin courant. */}
      <Suspense fallback={null}>
        <InAppHistoryTracker />
      </Suspense>
      {/* Annonce les succès gagnés (toast, ou célébration pour l'or et le
          légendaire). Lit le chemin courant : même frontière. */}
      <Suspense fallback={null}>
        <UnlockWatcher />
      </Suspense>
      {isWinterTheme && <WinterDecorations />}
      {isHalloweenTheme && <HalloweenDecorations />}
      <div className="relative min-h-screen flex flex-col pb-(--nav-bottom)">
        {/* L'en-tête lit le chemin courant à travers ses liens localisés,
            inconnu au prérendu d'une route à segment dynamique : sans cette
            frontière il bloquait toutes ces routes, soit la majorité du
            site. Le repli en reprend la silhouette pour que rien ne saute
            quand le vrai en-tête le remplace. */}
        <Suspense fallback={<HeaderFallback />}>
          <HeaderWithGames />
        </Suspense>
        <main className="flex-1">
          {children}
        </main>
        {/* Même raison que pour l'en-tête : les liens localisés du pied
            lisent le chemin courant, inconnu au prérendu d'une route à
            segment dynamique. C'était le dernier des trois à recevoir sa
            frontière. Sur une route statique le chemin est connu, le vrai
            pied ne suspend pas et le repli ne s'affiche jamais. */}
        <Suspense fallback={<FooterFallback />}>
          <footer data-print-hidden className="border-t py-8 mt-auto bg-muted/30">
            <div className="container mx-auto px-4">
              <div className="flex flex-col md:flex-row justify-between items-center gap-6">
                {/* Liens sociaux et externes */}
                <div className="flex flex-wrap justify-center gap-4 items-center">
                  <QuietLink
                    href="https://discord.gg/dZEGkZwJGB"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-6 items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <svg aria-hidden className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515a.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0a12.64 12.64 0 0 0-.617-1.25a.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057a19.9 19.9 0 0 0 5.993 3.03a.078.078 0 0 0 .084-.028a14.09 14.09 0 0 0 1.226-1.994a.076.076 0 0 0-.041-.106a13.107 13.107 0 0 1-1.872-.892a.077.077 0 0 1-.008-.128a10.2 10.2 0 0 0 .372-.292a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127a12.299 12.299 0 0 1-1.873.892a.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028a19.839 19.839 0 0 0 6.002-3.03a.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419c0-1.333.956-2.419 2.157-2.419c1.21 0 2.176 1.096 2.157 2.42c0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419c0-1.333.955-2.419 2.157-2.419c1.21 0 2.176 1.096 2.157 2.42c0 1.333-.946 2.418-2.157 2.418z"/>
                    </svg>
                    Discord
                  </QuietLink>

                  <QuietLink
                    href="https://github.com/Joutes"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-6 items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <Github className="w-5 h-5" />
                    GitHub
                  </QuietLink>

                  <QuietLink
                    href="https://x.com/JoutesApp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-6 items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <svg aria-hidden className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                    </svg>
                    X
                  </QuietLink>
                </div>

                <div>
                  <ThemeToggle />
                </div>

                {/* Liens légaux et info */}
                <div className="flex flex-wrap justify-center gap-4 text-sm text-muted-foreground">
                  <QuietLink href="/about" className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
                    {t("about")}
                  </QuietLink>
                  <span aria-hidden className="text-muted-foreground/50">•</span>
                  <QuietLink href="/features/organizers" className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
                    {t("organizers")}
                  </QuietLink>
                  <span aria-hidden className="text-muted-foreground/50">•</span>
                  <QuietLink href="/pricing" className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
                    {t("support")}
                  </QuietLink>
                  <span aria-hidden className="text-muted-foreground/50">•</span>
                  <QuietLink href="/cgu" className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
                    {t("terms")}
                  </QuietLink>
                  <span aria-hidden className="text-muted-foreground/50">•</span>
                  <QuietLink href="/privacy" className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
                    {t("privacy")}
                  </QuietLink>
                  <span aria-hidden className="text-muted-foreground/50">•</span>
                  <QuietLink href="/integrations" className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
                    {t("developers")}
                  </QuietLink>
                  <span aria-hidden className="text-muted-foreground/50">•</span>
                  <QuietLink href="/open-source" className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
                    Open Source
                  </QuietLink>
                </div>
              </div>

              <div className="mt-6 text-center text-sm text-muted-foreground">
                <p>© {await getCurrentYear()} Joutes - {t("tagline")}</p>
              </div>
            </div>
          </footer>
        </Suspense>
      </div>
    </NextIntlClientProvider>
  );
}

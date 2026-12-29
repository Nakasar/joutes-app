import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { ArrowLeft } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { setRequestLocale } from "next-intl/server";
import ApiDocsViewer from "./ApiDocsViewer.tsx";
import type {Metadata} from "next";


export const metadata: Metadata = {
  // Page écrite en français seulement : une seule adresse de référence, sans hreflang.
  alternates: { canonical: "/integrations/api" },
    title: "Documentation développeurs et API",
    description: "Intégrer Joutes dans vos propres applications avec notre API ouverte.",
    keywords: ["api", "développeurs", "intégration", "openapi", "données ouvertes"],
};

export default async function IntegrationsAPIPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  // Fixe la langue pour cette page : sans cet appel, le `Link` localisé la lit
  // à la requête et fait basculer toute la route en rendu dynamique.
  const { locale } = await params;
  setRequestLocale(locale);

    return (
        <div className="min-h-screen bg-gradient-to-b from-background to-muted/20 py-8">
            <div className="container mx-auto px-4 max-w-5xl">
                <div className="space-y-8">
                    {/* Header avec retour */}
                    <div className="flex items-center gap-4">
                        <Link href="/integrations">
                            <Button variant="ghost" size="sm">
                                <ArrowLeft className="h-4 w-4 mr-2" />
                                Retour
                            </Button>
                        </Link>
                        <div className="flex-1 space-y-2">
                            <h1 className="text-4xl font-bold tracking-tight">API Joutes</h1>
                            <p className="text-muted-foreground">
                                Accès aux APIs ouvertes de Joutes.
                            </p>
                        </div>
                    </div>

                    <Card>
                        <CardHeader>
                            <CardTitle>Récupérer toutes les cartes d&apos;un jeu</CardTitle>
                            <CardDescription>
                                Inutile de parcourir les pages du site : l&apos;export réunit tout dans un seul fichier.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm">
                            <pre className="overflow-x-auto rounded bg-muted p-3 font-mono">GET https://www.joutes.app/api/games/riftbound/exports</pre>
                            <p>
                                La réponse donne l&apos;adresse (<code>url</code>) d&apos;un fichier JSON avec les cartes, leurs prix, les erratas, les policies et les règles du jeu. Il est refait au plus une fois par jour, et aucune clé n&apos;est demandée.
                            </p>
                            <p>
                                Vous faites écrire votre programme par une IA ? Donnez-lui <a href="/llms.txt" className="underline">notre mode d&apos;emploi pour agents</a>.
                            </p>
                        </CardContent>
                    </Card>

                    <ApiDocsViewer />
                </div>
            </div>
        </div>
    );
}
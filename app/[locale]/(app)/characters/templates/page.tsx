import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { listMyTemplates, officialTemplateInfos } from "@/lib/db/sheet-templates";
import { userHasEntitlement } from "@/lib/subscriptions/access";
import { CollectionSkeleton } from "@/components/CollectionSkeleton";
import TemplatesClient from "./TemplatesClient";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Characters.templates");
  return { title: t("title"), robots: { index: false } };
}

async function TemplatesContent() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");
  const [mine, officials, canImport] = await Promise.all([
    listMyTemplates(session.user.id),
    officialTemplateInfos(await getLocale()),
    userHasEntitlement(session.user.id, "sub:sheet-import"),
  ]);
  return <TemplatesClient userId={session.user.id} mine={mine} officials={officials} canImport={canImport} />;
}

/** Mes modèles de fiche : créer (vide, depuis un officiel, depuis un PDF), ouvrir l'éditeur. */
export default function TemplatesPage() {
  return (
    <div className="container mx-auto max-w-5xl p-4 sm:p-6">
      <Suspense fallback={<CollectionSkeleton tiles={4} label="Chargement des modèles" />}>
        <TemplatesContent />
      </Suspense>
    </div>
  );
}

import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth.ts";
import { getLoansOverview } from "@/lib/db/loans.ts";
import { CollectionSkeleton } from "@/components/CollectionSkeleton.tsx";
import LoansClient from "./LoansClient.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Loans.page");
  return { title: t("title"), robots: { index: false } };
}

async function LoansContent() {
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");

  const overview = await getLoansOverview(session.user.id);
  return <LoansClient initialOverview={overview} />;
}

/** Ma collection > Prêts : ce que je prête, ce qu'on me prête, les demandes et l'historique. */
export default function LoansPage() {
  return (
    <div className="container mx-auto max-w-4xl p-4 sm:p-6">
      <Suspense fallback={<CollectionSkeleton tiles={4} label="Chargement des prêts" />}>
        <LoansContent />
      </Suspense>
    </div>
  );
}

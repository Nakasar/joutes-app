import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { Eraser, FileCheck2, TriangleAlert } from "lucide-react";

import { AccountPanelSkeleton } from "@/components/AccountPanelSkeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Link } from "@/i18n/navigation.ts";
import { auth } from "@/lib/auth.ts";

import DeleteAccountForm from "./DeleteAccountForm.tsx";

/**
 * La page de suppression de compte, publique : les magasins d'applications
 * exigent une adresse lisible sans être connecté. Seul le formulaire demande
 * une session.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("DeleteAccount");
  return { title: t("title"), description: t("intro") };
}

const ERASED = ["identity", "content", "messages", "events"] as const;
const KEPT = ["tournaments", "comments", "groups", "lairs"] as const;
const BEFORE = ["patreon", "tournaments", "export", "final"] as const;

export default async function DeleteAccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("DeleteAccount");

  const sections = [
    { key: "erased", icon: Eraser, items: ERASED },
    { key: "kept", icon: FileCheck2, items: KEPT },
    { key: "before", icon: TriangleAlert, items: BEFORE },
  ] as const;

  return (
    <div className="container mx-auto max-w-2xl space-y-8 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
      </header>

      {sections.map(({ key, icon: Icon, items }) => (
        <section key={key} className="space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Icon className="size-5 text-muted-foreground" aria-hidden />
            {t(`${key}.title`)}
          </h2>
          <ul className="list-disc space-y-1.5 pl-6 text-sm">
            {items.map((item) => (
              <li key={item}>{t(`${key}.${item}` as Parameters<typeof t>[0])}</li>
            ))}
          </ul>
        </section>
      ))}

      <Suspense fallback={<AccountPanelSkeleton cards={1} label={t("loading")} />}>
        <DeleteAccountAction />
      </Suspense>
    </div>
  );
}

async function DeleteAccountAction() {
  const session = await auth.api.getSession({ headers: await headers() });
  const t = await getTranslations("DeleteAccount");

  if (session?.user) return <DeleteAccountForm email={session.user.email} />;

  return (
    <section className="space-y-3 rounded-xl border p-5">
      <p className="text-sm">{t("signedOut")}</p>
      <Button asChild>
        <Link href="/login?redirect=/account/delete">{t("signIn")}</Link>
      </Button>
    </section>
  );
}

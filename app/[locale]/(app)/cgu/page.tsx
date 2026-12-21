import { Metadata } from "next";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import { getLocale, setRequestLocale } from "next-intl/server";
import { LegalDocumentView, formatLegalDate, resolveLegalLocale } from "@/components/legal/LegalDocument.tsx";
import { CGU_LAST_UPDATED } from "@/lib/constants/legal.ts";
import { cguFr } from "./content.fr.tsx";
import { cguEn } from "./content.en.tsx";

/**
 * La langue vient du sélecteur de l'en-tête (cookie `NEXT_LOCALE`), comme
 * partout ailleurs sur le site, mais elle est d'abord ramenée aux deux langues
 * réellement traduites : l'italien et l'allemand lisent le texte français,
 * seul texte contractuel, et sa date dans le même français.
 */
async function getDocument() {
  const locale = resolveLegalLocale(await getLocale());

  return {
    content: locale === "en" ? cguEn : cguFr,
    formattedDate: await formatLegalDate(CGU_LAST_UPDATED, locale),
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const { content } = await getDocument();

  return {
    alternates: await pageAlternates("/cgu", ["fr", "en"]),
    title: content.meta.title,
    description: content.meta.description,
    keywords: content.meta.keywords,
  };
}

export default async function CGUPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const { content, formattedDate } = await getDocument();

  return <LegalDocumentView content={content} formattedDate={formattedDate} />;
}

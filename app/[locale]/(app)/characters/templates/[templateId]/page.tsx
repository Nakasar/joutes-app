import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { Metadata } from "next/types";
import { auth } from "@/lib/auth";
import { getTemplateDraft } from "@/lib/db/sheet-templates";
import { getAllGames } from "@/lib/db/games";
import { validateTemplate, templateBodySchema } from "@/lib/sheets/template";
import { EditorFormSkeleton } from "@/components/EditorFormSkeleton";
import TemplateEditorClient from "./TemplateEditorClient";

type Props = { params: Promise<{ templateId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Characters.editor");
  return { title: t("title"), robots: { index: false } };
}

async function EditorContent({ params }: Props) {
  await connection();
  const { templateId } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");
  const draft = await getTemplateDraft(templateId, session.user.id).catch(() => null);
  if (!draft) notFound();
  const games = (await getAllGames()).filter((game) => game.type === "RolePlaying").map((game) => ({ id: game.id, name: game.name }));
  const parsed = templateBodySchema.safeParse(draft.draft);
  const issues = parsed.success ? validateTemplate(parsed.data) : parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
  return <TemplateEditorClient initial={draft} games={games} initialIssues={issues} />;
}

/** L'éditeur de modèle de fiche : palette, aperçu en direct, inspecteur. */
export default function TemplateEditorPage(props: Props) {
  return (
    <div className="mx-auto max-w-[1600px] p-3 sm:p-4">
      <Suspense fallback={<EditorFormSkeleton />}>
        <EditorContent {...props} />
      </Suspense>
    </div>
  );
}

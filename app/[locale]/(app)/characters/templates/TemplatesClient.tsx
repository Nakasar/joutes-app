"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeft, Copy, Loader2, Plus, Sparkles } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { SheetTemplateInfo } from "@/lib/types/Character";
import { readAsDataUrl, sheetFetch } from "@/components/characters/api";

export default function TemplatesClient({ mine, officials, canImport }: { mine: SheetTemplateInfo[]; officials: SheetTemplateInfo[]; canImport: boolean }) {
  const t = useTranslations("Characters.templates");
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function create(from?: SheetTemplateInfo) {
    setBusy(from?.id ?? "empty");
    try {
      const { id } = await sheetFetch<{ id: string }>("/api/sheet-templates", {
        method: "POST",
        json: { name: from ? t("copyOf", { name: from.name }) : t("newName"), ...(from ? { from: { id: from.id } } : {}), ...(from?.gameId ? { gameId: from.gameId } : {}) },
      });
      router.push(`/characters/templates/${id}`);
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
    }
  }

  async function importPdf(files: File[]) {
    if (!files.length) return;
    setBusy("import");
    try {
      const dataUrls = await Promise.all(files.slice(0, 4).map(readAsDataUrl));
      const { id } = await sheetFetch<{ id: string }>("/api/sheet-templates/import", { method: "POST", json: { files: dataUrls.map((dataUrl) => ({ dataUrl })) } });
      router.push(`/characters/templates/${id}`);
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <Link href="/characters" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {t("back")}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!canImport || busy !== null} onClick={() => fileInput.current?.click()} title={canImport ? undefined : t("expertOnly")}>
            {busy === "import" ? <Loader2 className="animate-spin" /> : <Sparkles />} {t("fromPdf")}
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">Expert</Badge>
          </Button>
          <Button disabled={busy !== null} onClick={() => create()}>
            {busy === "empty" ? <Loader2 className="animate-spin" /> : <Plus />} {t("new")}
          </Button>
          <input ref={fileInput} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => importPdf([...(event.target.files ?? [])])} />
        </div>
      </div>
      {busy === "import" && <p className="text-sm text-muted-foreground">{t("importing")}</p>}

      <section>
        <h2 className="mb-3 text-lg font-semibold">{t("mine")}</h2>
        {mine.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {mine.map((template) => (
              <Link key={template.id} href={`/characters/templates/${template.id}`} className="rounded-xl border bg-card p-4 transition hover:border-primary/50">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{template.name}</p>
                  <Badge variant={template.version ? "secondary" : "outline"}>{template.version ? `v${template.version}` : t("draft")}</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {[template.gameName, t(`visibility.${template.visibility}`), template.usageCount ? t("uses", { count: template.usageCount }) : null, template.forkedFrom?.name ? t("forkedFrom", { name: template.forkedFrom.name }) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-lg font-semibold">{t("officials")}</h2>
        <p className="mb-3 text-sm text-muted-foreground">{t("officialsHelp")}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {officials.map((template) => (
            <div key={template.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <p className="font-semibold">{template.name}</p>
              {template.description && <p className="text-sm text-muted-foreground">{template.description}</p>}
              <Button variant="outline" size="sm" className="mt-auto self-start" disabled={busy !== null} onClick={() => create(template)}>
                {busy === template.id ? <Loader2 className="animate-spin" /> : <Copy />} {t("fork")}
              </Button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

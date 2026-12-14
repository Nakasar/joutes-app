"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { createPolicy } from "./actions.ts";
import { useLocale, useTranslations } from "next-intl";
import { Locale, locales, localeLabels } from "@/i18n/config.ts";

export default function AddPolicyDialog({ gameId }: { gameId: string; gameSlug: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [source, setSource] = useState("");
  const interfaceLocale = useLocale() as Locale;
  const [originalLang, setOriginalLang] = useState<Locale>(interfaceLocale);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const t = useTranslations("Games");

  const openDialog = (isOpen: boolean) => {
    setOpen(isOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;

    setIsSubmitting(true);
    try {
      await createPolicy({
        gameId,
        title: title.trim(),
        content: content.trim(),
        originalLang,
        source: source.trim() || undefined,
      });
      setOpen(false);
      setTitle("");
      setContent("");
      setSource("");
    } catch (error) {
      console.error("Erreur lors de la création de la policy:", error);
      alert(t("policies.addDialog.errors.createError"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={openDialog}>
      <DialogTrigger asChild>
        <Button>{t("policies.addDialog.trigger")}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{t("policies.addDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("policies.addDialog.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <label htmlFor="title" className="text-sm font-medium">{t("policies.addDialog.fields.title")}</label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("policies.addDialog.fields.titlePlaceholder")}
                required
              />
            </div>
            <div className="grid gap-2">
              <label htmlFor="originalLang" className="text-sm font-medium">
                {t("policies.addDialog.fields.originalLang")}
              </label>
              <Select value={originalLang} onValueChange={(value) => setOriginalLang(value as Locale)}>
                <SelectTrigger id="originalLang">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {locales.map((lang) => (
                    <SelectItem key={lang} value={lang}>
                      {localeLabels[lang]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <label htmlFor="content" className="text-sm font-medium">{t("policies.addDialog.fields.content")}</label>
              <RichTextEditor
                id="content"
                value={content}
                onChange={setContent}
                placeholder={t("policies.addDialog.fields.contentPlaceholder")}
                rows={10}
              />
            </div>
            <div className="grid gap-2">
              <label htmlFor="source" className="text-sm font-medium">{t("policies.addDialog.fields.source")}</label>
              <Input
                id="source"
                type="url"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder={t("policies.addDialog.fields.sourcePlaceholder")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isSubmitting}>
              {t("policies.addDialog.actions.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting || !title.trim() || !content.trim()}>
              {isSubmitting ? t("policies.addDialog.actions.submitting") : t("policies.addDialog.actions.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

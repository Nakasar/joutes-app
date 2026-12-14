"use client";

import RichTextEditor from "@/components/rich-text/RichTextEditor";

type MarkdownEditorProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  gameSlug?: string;
};

/** Ancien nom de l'éditeur des actualités et des quiz : c'est désormais l'éditeur de texte enrichi. */
export default function MarkdownEditor({ value, onChange, placeholder, rows = 16, gameSlug }: MarkdownEditorProps) {
  return <RichTextEditor value={value} onChange={onChange} placeholder={placeholder} rows={rows} gameSlug={gameSlug} />;
}

"use client";

import "./rich-text.css";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Bold,
  ChevronDown,
  Crown,
  Heading2,
  Heading3,
  ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Spade,
  Strikethrough,
  Table,
  Unlink,
  Upload,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { Block, Inline } from "@/lib/rich-text/model";
import { parseMarkdown, serializeMarkdown } from "@/lib/rich-text/markdown";
import { cardHtml, docToHtml, domToDoc, escapeHtml, gmHtml, inlineToHtml, linkInput, safeUrl, type DomNode } from "@/lib/rich-text/html";
import {
  caretRect,
  closestTag,
  closestTextBlock,
  exec,
  placeCaretAtEnd,
  placeCaretAtStart,
  caretOffset,
  setCaretOffset,
  queryState,
  restoreRange,
  selectBeforeCaret,
  selectionRange,
  textBeforeCaret,
  topBlocksInRange,
} from "./editor-dom";

/*
 * Éditeur de texte enrichi maison : on écrit « comme dans un traitement de
 * texte » (mode Visuel) ou en Markdown, et le texte reste stocké en Markdown.
 *
 * Mode Visuel : une zone contentEditable pilotée par `document.execCommand`.
 * Listes, citations, blocs meneur et collages sont construits à la main dans le
 * DOM, hors de la pile d'annulation du navigateur : l'éditeur tient donc la
 * sienne (instantanés du HTML et du curseur, Ctrl+Z / Ctrl+Maj+Z / Ctrl+Y). Le HTML n'est réécrit qu'au
 * montage, quand la valeur change de l'extérieur et au changement de mode ;
 * à chaque frappe on relit seulement le DOM (`domToDoc`) pour écrire le Markdown.
 */

export type RichTextVariant = "full" | "compact";

export type RichTextEditorProps = {
  value: string;
  onChange: (markdown: string) => void;
  /** `full` : titres, tableaux, images ; `compact` : champs courts (deck, commentaires…). */
  variant?: RichTextVariant;
  placeholder?: string;
  /** Hauteur minimale, en lignes. */
  rows?: number;
  /** Affiche « n / max » ; le texte compté est le Markdown enregistré. */
  maxLength?: number;
  /** Le bouton « Bloc meneur » (`:::meneur`) de la librairie. */
  gmBlock?: boolean;
  /** Recherche de cartes limitée à ce jeu (slug ou id). */
  gameSlug?: string;
  /** Envoi d'une image ; sans lui, les images s'insèrent par adresse. */
  onUploadImage?: (file: File) => Promise<string>;
  /** La barre n'apparaît qu'une fois le champ touché (commentaires). */
  toolbarOnFocus?: boolean;
  /** Champ de formulaire caché portant le Markdown. */
  name?: string;
  id?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  "aria-label"?: string;
  /** Pied de l'éditeur, à droite (boutons d'un commentaire…). */
  footer?: ReactNode;
  /** Le champ perd la main (enregistrement automatique des notes…). */
  onBlur?: () => void;
};

type Mode = "visual" | "markdown";
const MODE_KEY = "joutes:rich-text-mode";

type CardHit = { label: string; sublabel?: string; image?: string };

type Floating =
  | { kind: "slash"; x: number; y: number; query: string; index: number }
  | { kind: "card"; x: number; y: number; query: string; index: number }
  | null;

type Panel =
  | { kind: "link"; x: number; y: number; href: string; text: string; needsText: boolean; range: Range | null; existing: boolean }
  | { kind: "image"; x: number; y: number; src: string; alt: string; range: Range | null }
  | null;

type Active = {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  ul: boolean;
  ol: boolean;
  block: "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote";
  link: boolean;
  gm: boolean;
};

const NO_ACTIVE: Active = { bold: false, italic: false, strike: false, ul: false, ol: false, block: "p", link: false, gm: false };

type SlashItem = {
  id: string;
  label: string;
  icon: ReactNode;
  hint?: string;
  section: "blocks" | "insert";
  keywords: string;
};

function readMode(): Mode {
  if (typeof window === "undefined") return "visual";
  try {
    return window.localStorage.getItem(MODE_KEY) === "markdown" ? "markdown" : "visual";
  } catch {
    return "visual";
  }
}

function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function wordCount(markdown: string): number {
  const words = markdown
    .replace(/[#>*_~`|[\]()!-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  return words.length;
}

function ToolButton({
  label,
  active,
  onClick,
  children,
  disabled,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn("rt-tool", active && "rt-tool-on")}
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      // Garder la sélection de la zone d'édition.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export default function RichTextEditor({
  value,
  onChange,
  variant = "full",
  placeholder,
  rows,
  maxLength,
  gmBlock = false,
  gameSlug,
  onUploadImage,
  toolbarOnFocus = false,
  name,
  id,
  disabled = false,
  autoFocus = false,
  className,
  "aria-label": ariaLabel,
  footer,
  onBlur,
}: RichTextEditorProps) {
  const t = useTranslations("RichText");
  const generatedId = useId();
  const editorId = id ?? `rt-${generatedId}`;
  const compact = variant === "compact";
  const minRows = rows ?? (compact ? 4 : 12);

  const [mode, setMode] = useState<Mode>("visual");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState<Active>(NO_ACTIVE);
  const [bubble, setBubble] = useState<{ x: number; y: number } | null>(null);
  const [floating, setFloating] = useState<Floating>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [cardHits, setCardHits] = useState<CardHit[]>([]);
  const [cardLoading, setCardLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [empty, setEmpty] = useState(!value.trim());

  const wrapperRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageSrcRef = useRef<HTMLInputElement>(null);
  const imageAltRef = useRef<HTMLInputElement>(null);
  const lastEmitted = useRef<string | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Limite de longueur : une fois atteinte, on n'ajoute plus rien (effacer reste possible).
  useEffect(() => {
    const root = editorRef.current;
    if (!root || !maxLength) return;
    const onBeforeInput = (event: InputEvent) => {
      if (valueRef.current.length >= maxLength && event.inputType.startsWith("insert")) event.preventDefault();
    };
    root.addEventListener("beforeinput", onBeforeInput);
    return () => root.removeEventListener("beforeinput", onBeforeInput);
  }, [maxLength, mode]);

  // Le mode préféré est relu après le montage (le serveur ne le connaît pas).
  useEffect(() => {
    setMode(readMode());
  }, []);

  const switchMode = (next: Mode) => {
    setMode(next);
    setFloating(null);
    setPanel(null);
    setBubble(null);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      // Navigation privée : le choix vaut pour la page.
    }
  };

  /**
   * Coordonnées de la fenêtre → coordonnées dans l'éditeur. Les menus se placent
   * en absolu dans l'éditeur : un `position: fixed` se trompe dans une fenêtre
   * de dialogue (ancêtre transformé).
   */
  const toLocal = (x: number, y: number) => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    const width = wrapperRef.current?.clientWidth ?? 0;
    const localX = x - (rect?.left ?? 0);
    return { x: Math.max(4, Math.min(localX, Math.max(4, width - 260))), y: y - (rect?.top ?? 0) };
  };

  // --- Écriture du HTML de la zone d'édition ------------------------------

  // --- Annuler / rétablir ----------------------------------------------------

  type Snapshot = { html: string; caret: number };
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const lastSnapshot = useRef<{ at: number; kind: string }>({ at: 0, kind: "" });

  /**
   * Garde l'état d'avant une modification. Une frappe suivie d'autres frappes
   * du même genre ne fait qu'un seul pas ; une commande en fait toujours un.
   */
  const snapshot = useCallback((kind = "command") => {
    const root = editorRef.current;
    if (!root) return;
    const now = Date.now();
    const previous = lastSnapshot.current;
    lastSnapshot.current = { at: now, kind };
    if (kind !== "command" && kind === previous.kind && now - previous.at < 1000) return;
    const html = root.innerHTML;
    if (undoStack.current[undoStack.current.length - 1]?.html === html) return;
    undoStack.current.push({ html, caret: caretOffset(root) });
    if (undoStack.current.length > 200) undoStack.current.shift();
    redoStack.current = [];
  }, []);

  const render = useCallback((markdown: string) => {
    const root = editorRef.current;
    if (!root) return;
    undoStack.current = [];
    redoStack.current = [];
    root.innerHTML = docToHtml(parseMarkdown(markdown));
    lastEmitted.current = markdown;
    setEmpty(!markdown.trim());
  }, []);

  useLayoutEffect(() => {
    if (mode !== "visual") return;
    if (lastEmitted.current === value && editorRef.current?.innerHTML) return;
    render(value);
  }, [mode, value, render]);

  useEffect(() => {
    if (mode !== "visual") return;
    exec("defaultParagraphSeparator", "p");
    exec("styleWithCSS", "false");
  }, [mode]);

  useEffect(() => {
    if (autoFocus && mode === "visual") editorRef.current?.focus();
  }, [autoFocus, mode]);

  /** Relit la zone d'édition et publie le Markdown. */
  const emit = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const markdown = serializeMarkdown(domToDoc(root as unknown as DomNode));
    lastEmitted.current = markdown;
    setEmpty(!markdown.trim() && !root.querySelector("img,hr,table,[data-card],[data-raw-block],[data-gm]"));
    if (markdown !== valueRef.current) onChangeRef.current(markdown);
  }, []);

  /** Revient à l'instantané précédent (ou suivant) et publie le Markdown. */
  const travel = (direction: "undo" | "redo") => {
    const root = editorRef.current;
    if (!root) return;
    const from = direction === "undo" ? undoStack.current : redoStack.current;
    const to = direction === "undo" ? redoStack.current : undoStack.current;
    const target = from.pop();
    if (!target) return;
    to.push({ html: root.innerHTML, caret: caretOffset(root) });
    root.innerHTML = target.html;
    setCaretOffset(root, target.caret);
    lastSnapshot.current = { at: 0, kind: "" };
    emit();
    refreshActive();
  };
  const travelRef = useRef(travel);
  travelRef.current = travel;

  // La frappe passe par beforeinput : instantané avant, et « Annuler » du menu du navigateur.
  useEffect(() => {
    const root = editorRef.current;
    if (!root || mode !== "visual") return;
    const onBeforeInput = (event: InputEvent) => {
      if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
        event.preventDefault();
        travelRef.current(event.inputType === "historyUndo" ? "undo" : "redo");
        return;
      }
      snapshot(event.inputType.startsWith("delete") ? "delete" : event.inputType === "insertText" ? "type" : "command");
    };
    root.addEventListener("beforeinput", onBeforeInput);
    return () => root.removeEventListener("beforeinput", onBeforeInput);
  }, [mode, snapshot]);

  // --- État de la barre ----------------------------------------------------

  const refreshActive = useCallback(() => {
    const root = editorRef.current;
    const range = selectionRange(root);
    if (!root || !range) {
      setBubble(null);
      return;
    }
    const blockEl = closestTag(range.startContainer, root, (el) => /^(P|H[1-6]|BLOCKQUOTE)$/.test(el.tagName));
    const quote = closestTag(range.startContainer, root, (el) => el.tagName === "BLOCKQUOTE");
    setActive({
      bold: queryState("bold"),
      italic: queryState("italic"),
      strike: queryState("strikeThrough"),
      ul: queryState("insertUnorderedList"),
      ol: queryState("insertOrderedList"),
      block: quote ? "blockquote" : ((blockEl?.tagName.toLowerCase() ?? "p") as Active["block"]),
      link: !!closestTag(range.startContainer, root, (el) => el.tagName === "A"),
      gm: !!closestTag(range.startContainer, root, (el) => el.hasAttribute("data-gm")),
    });
    if (!range.collapsed && range.toString().trim()) {
      const rect = range.getBoundingClientRect();
      const wrapper = wrapperRef.current?.getBoundingClientRect();
      setBubble({ x: rect.left + rect.width / 2 - (wrapper?.left ?? 0), y: rect.top - (wrapper?.top ?? 0) });
    } else {
      setBubble(null);
    }
  }, []);

  useEffect(() => {
    if (mode !== "visual") return;
    const onSelection = () => refreshActive();
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, [mode, refreshActive]);

  // Les menus suivent le texte : un changement de taille les déplacerait.
  useEffect(() => {
    if (!floating && !bubble) return;
    const close = () => {
      setFloating(null);
      setBubble(null);
    };
    window.addEventListener("resize", close);
    return () => window.removeEventListener("resize", close);
  }, [floating, bubble]);

  // --- Commandes -----------------------------------------------------------

  const focusEditor = () => {
    const root = editorRef.current;
    if (root && document.activeElement !== root) root.focus();
  };

  const run = (command: () => void) => {
    focusEditor();
    snapshot();
    command();
    emit();
    refreshActive();
  };

  /**
   * Citation faite à la main : formatBlock de Chrome produit un <blockquote>
   * sans paragraphe intérieur, dont on ne sort plus avec Entrée.
   */
  const toggleQuote = () => {
    const root = editorRef.current;
    const range = selectionRange(root);
    if (!root) return;
    const current = range ? closestTag(range.startContainer, root, (el) => el.tagName === "BLOCKQUOTE") : null;
    if (current) {
      const first = current.firstChild;
      current.replaceWith(...Array.from(current.childNodes));
      if (first) placeCaretAtStart(first);
      return;
    }
    const blocks = range ? topBlocksInRange(root, range).filter((block) => block.tagName !== "BLOCKQUOTE") : [];
    const quote = document.createElement("blockquote");
    if (!blocks.length) {
      quote.innerHTML = "<p><br></p>";
      root.append(quote);
    } else {
      blocks[0].before(quote);
      for (const block of blocks) {
        if (/^(H[1-6]|DIV)$/.test(block.tagName) && !block.hasAttribute("data-gm")) {
          const paragraph = document.createElement("p");
          while (block.firstChild) paragraph.append(block.firstChild);
          block.remove();
          quote.append(paragraph);
        } else quote.append(block);
      }
    }
    if (!quote.nextElementSibling) quote.after(Object.assign(document.createElement("p"), { innerHTML: "<br>" }));
    placeCaretAtStart(quote.firstChild ?? quote);
  };

  const setBlock = (tag: Active["block"]) =>
    run(() => {
      if (tag === "blockquote") return toggleQuote();
      const current = active.block;
      exec("formatBlock", `<${current === tag && tag !== "p" ? "p" : tag}>`);
    });

  const insertHtml = (html: string, inline = true) => run(() => insertFragment(html, inline));

  const insertCard = (name: string) => insertHtml(`${cardHtml(name)}&nbsp;`);

  const insertTable = () =>
    insertHtml(
      `<table><tbody><tr><th><br></th><th><br></th></tr><tr><td><br></td><td><br></td></tr></tbody></table><p><br></p>`,
      false
    );

  /** Entoure les blocs sélectionnés d'un bloc meneur, ou retire celui où l'on est. */
  const toggleGm = () =>
    run(() => {
      const root = editorRef.current;
      const range = selectionRange(root);
      if (!root) return;
      const current = range ? closestTag(range.startContainer, root, (el) => el.hasAttribute("data-gm")) : null;
      if (current) {
        const first = current.firstChild;
        current.replaceWith(...Array.from(current.childNodes));
        if (first) placeCaretAtStart(first);
        return;
      }
      if (!range) {
        root.insertAdjacentHTML("beforeend", gmHtml());
        return;
      }
      const blocks = topBlocksInRange(root, range).filter((block) => !block.hasAttribute("data-gm"));
      if (!blocks.length) {
        exec("insertHTML", gmHtml());
        return;
      }
      const wrapper = document.createElement("div");
      wrapper.setAttribute("data-gm", "");
      wrapper.className = "rt-gm";
      blocks[0].before(wrapper);
      for (const block of blocks) wrapper.append(block);
      if (!wrapper.nextElementSibling) wrapper.after(Object.assign(document.createElement("p"), { innerHTML: "<br>" }));
      placeCaretAtStart(wrapper.firstChild ?? wrapper);
    });

  const panelPosition = () => {
    const wrapper = wrapperRef.current?.getBoundingClientRect();
    const caret = editorRef.current ? caretRect(editorRef.current) : null;
    const rect = caret ?? wrapper;
    return toLocal(rect?.left ?? 0, (rect?.bottom ?? 0) + 6);
  };

  const openLinkPanel = () => {
    const root = editorRef.current;
    if (!root) return;
    let range = selectionRange(root);
    const anchor = range ? (closestTag(range.startContainer, root, (el) => el.tagName === "A") as HTMLAnchorElement | null) : null;
    if (anchor && range) {
      range = document.createRange();
      range.selectNodeContents(anchor);
      restoreRange(range);
    }
    const text = range?.toString() ?? "";
    setBubble(null);
    setPanel({
      kind: "link",
      ...panelPosition(),
      href: anchor?.getAttribute("href") ?? "",
      text,
      needsText: !text.trim(),
      range: range?.cloneRange() ?? null,
      existing: !!anchor,
    });
  };

  const applyLink = (href: string, text: string) => {
    if (panel?.kind !== "link") return;
    const url = linkInput(href);
    const saved = panel.range;
    setPanel(null);
    focusEditor();
    restoreRange(saved);
    if (!url) return;
    run(() => {
      const range = selectionRange(editorRef.current);
      if (!range || range.collapsed || panel.needsText) {
        const label = text.trim() || href;
        exec("insertHTML", `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>&nbsp;`);
      } else {
        exec("createLink", url);
      }
    });
  };

  const removeLink = () => {
    if (panel?.kind !== "link") return;
    const saved = panel.range;
    setPanel(null);
    focusEditor();
    restoreRange(saved);
    run(() => exec("unlink"));
  };

  const openImagePanel = () => {
    const range = selectionRange(editorRef.current);
    setPanel({ kind: "image", ...panelPosition(), src: "", alt: "", range: range?.cloneRange() ?? null });
  };

  const insertImage = (src: string, alt: string, saved: Range | null) => {
    const url = safeUrl(src);
    setPanel(null);
    if (!url) return;
    if (mode === "markdown") {
      insertMarkdown(`![${alt.replace(/[[\]]/g, "")}](${/[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url})`, "", "");
      return;
    }
    focusEditor();
    restoreRange(saved);
    insertHtml(`<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}">`);
  };

  const uploadFiles = async (files: File[], saved: Range | null) => {
    if (!onUploadImage) return;
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (!images.length) return;
    setUploading(true);
    try {
      for (const file of images) {
        const url = await onUploadImage(file);
        insertImage(url, file.name.replace(/\.[a-z0-9]+$/i, ""), saved);
        saved = null;
      }
    } finally {
      setUploading(false);
    }
  };

  // --- Menu « / » ----------------------------------------------------------

  const slashItems: SlashItem[] = useMemo(() => {
    const items: SlashItem[] = [
      { id: "p", label: t("paragraph"), icon: <Pilcrow />, section: "blocks", keywords: "texte paragraphe text" },
      { id: "h2", label: t("heading"), icon: <Heading2 />, hint: "##", section: "blocks", keywords: "titre heading h2" },
      { id: "h3", label: t("subheading"), icon: <Heading3 />, hint: "###", section: "blocks", keywords: "sous-titre subheading h3" },
      { id: "ul", label: t("bulletList"), icon: <List />, hint: "-", section: "blocks", keywords: "liste puces list bullet" },
      { id: "ol", label: t("orderedList"), icon: <ListOrdered />, hint: "1.", section: "blocks", keywords: "liste numerotee ordered number" },
      { id: "quote", label: t("quote"), icon: <Quote />, hint: ">", section: "blocks", keywords: "citation quote" },
      { id: "table", label: t("table"), icon: <Table />, section: "insert", keywords: "tableau table" },
      { id: "image", label: t("image"), icon: <ImageIcon />, section: "insert", keywords: "image photo" },
      { id: "card", label: t("card"), icon: <Spade />, hint: "[[", section: "insert", keywords: "carte card" },
      { id: "rule", label: t("rule"), icon: <Minus />, hint: "---", section: "insert", keywords: "separateur ligne rule divider" },
    ];
    if (gmBlock) items.push({ id: "gm", label: t("gmBlock"), icon: <Crown />, section: "insert", keywords: "meneur mj gm" });
    return compact ? items.filter((item) => ["p", "ul", "ol", "quote", "card"].includes(item.id)) : items;
  }, [t, gmBlock, compact]);

  const slashMatches = useMemo(() => {
    if (floating?.kind !== "slash") return [];
    const query = normalizeSearch(floating.query);
    return slashItems.filter((item) => !query || normalizeSearch(`${item.label} ${item.keywords}`).includes(query));
  }, [floating, slashItems]);

  const runSlash = (item: SlashItem) => {
    if (floating?.kind !== "slash") return;
    const length = 1 + floating.query.length;
    setFloating(null);
    focusEditor();
    selectBeforeCaret(length);
    exec("delete");
    switch (item.id) {
      case "p":
      case "h2":
      case "h3":
        run(() => exec("formatBlock", `<${item.id}>`));
        break;
      case "quote":
        run(toggleQuote);
        break;
      case "ul":
        run(() => exec("insertUnorderedList"));
        break;
      case "ol":
        run(() => exec("insertOrderedList"));
        break;
      case "table":
        insertTable();
        break;
      case "image":
        openImagePanel();
        break;
      case "card":
        run(() => exec("insertText", "[["));
        openCardMenu("");
        break;
      case "rule":
        run(() => exec("insertHorizontalRule"));
        break;
      case "gm":
        toggleGm();
        break;
    }
  };

  // --- Recherche de cartes « [[ » ------------------------------------------

  const openCardMenu = (query: string) => {
    const root = editorRef.current;
    const rect = root ? caretRect(root) : null;
    if (!rect) return;
    setFloating((current) => ({
      kind: "card",
      ...toLocal(rect.left, rect.bottom + 4),
      query,
      index: current?.kind === "card" && current.query === query ? current.index : 0,
    }));
  };

  const cardQuery = floating?.kind === "card" ? floating.query : null;
  useEffect(() => {
    if (cardQuery === null || cardQuery.trim().length < 2) {
      setCardHits([]);
      setCardLoading(false);
      return;
    }
    const controller = new AbortController();
    setCardLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: cardQuery.trim(), only: "cards" });
        if (gameSlug) params.set("game", gameSlug);
        const response = await fetch(`/api/search?${params}`, { signal: controller.signal });
        const data = (await response.json()) as { cards?: CardHit[] };
        // Une carte par nom : les impressions d'un même nom dans deux jeux se confondent dans le texte.
        const seen = new Set<string>();
        setCardHits((data.cards ?? []).filter((card) => !seen.has(card.label) && seen.add(card.label)));
      } catch {
        if (!controller.signal.aborted) setCardHits([]);
      } finally {
        if (!controller.signal.aborted) setCardLoading(false);
      }
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [cardQuery, gameSlug]);

  const pickCard = (name: string) => {
    if (floating?.kind !== "card") return;
    const length = 2 + floating.query.length;
    setFloating(null);
    if (mode === "markdown") {
      const area = textareaRef.current;
      if (!area) return;
      area.focus();
      area.setSelectionRange(area.selectionStart - length, area.selectionStart);
      insertTextarea(`[[${name}]] `);
      return;
    }
    focusEditor();
    selectBeforeCaret(length);
    exec("delete");
    insertCard(name);
  };

  // --- Frappe --------------------------------------------------------------

  /** Ouvre ou ferme les menus selon le texte qui précède le curseur. */
  const watchTriggers = (before: string | null) => {
    if (before === null) {
      setFloating(null);
      return;
    }
    const card = before.match(/\[\[([^[\]\n]{0,40})$/);
    if (card) {
      if (mode === "markdown") openTextareaCardMenu(card[1]);
      else openCardMenu(card[1]);
      return;
    }
    if (mode === "visual") {
      const slash = before.match(/(?:^|\s)\/([\p{L}\d-]{0,20})$/u);
      if (slash) {
        const rect = editorRef.current ? caretRect(editorRef.current) : null;
        if (rect) {
          setFloating((current) => ({
            kind: "slash",
            ...toLocal(rect.left, rect.bottom + 4),
            query: slash[1],
            index: current?.kind === "slash" ? Math.min(current.index, 20) : 0,
          }));
          return;
        }
      }
    }
    setFloating(null);
  };

  /** `**gras**`, `*italique*`, `~~barré~~`, `` `code` `` tapés au fil du texte. */
  const applyInlineShortcut = (before: string): boolean => {
    const rules: { pattern: RegExp; wrap: (text: string) => string; off?: string }[] = [
      { pattern: /(?:\*\*|__)([^*_\s](?:[^*_]*[^*_\s])?)(?:\*\*|__)$/, wrap: (x) => `<strong>${x}</strong>`, off: "bold" },
      { pattern: /~~([^~\s](?:[^~]*[^~\s])?)~~$/, wrap: (x) => `<s>${x}</s>`, off: "strikeThrough" },
      { pattern: /(?:^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, wrap: (x) => `<em>${x}</em>`, off: "italic" },
      { pattern: /(?:^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_$/, wrap: (x) => `<em>${x}</em>`, off: "italic" },
      { pattern: /`([^`]+)`$/, wrap: (x) => `<code>${x}</code>\u200b` },
    ];
    for (const rule of rules) {
      const match = before.match(rule.pattern);
      if (!match) continue;
      const inner = match[1];
      const full = match[0].replace(/^[^*_~`]/, "");
      selectBeforeCaret(full.length);
      if (!rule.off) {
        exec("insertHTML", rule.wrap(escapeHtml(inner)));
        return true;
      }
      // Texte nu puis commande : insertHTML ajouterait des styles en ligne.
      exec("insertText", inner);
      selectBeforeCaret(inner.length);
      exec(rule.off);
      window.getSelection()?.collapseToEnd();
      if (queryState(rule.off)) exec(rule.off);
      return true;
    }
    return false;
  };

  const onInput = (event: React.FormEvent<HTMLDivElement>) => {
    const native = event.nativeEvent as InputEvent;
    const root = editorRef.current;
    if (!root) return;
    // Une zone vidée garde un paragraphe, sinon le navigateur écrit du texte nu.
    if (!root.firstChild) root.innerHTML = "<p><br></p>";
    const before = textBeforeCaret(root);
    if (native.inputType === "insertText" && before && /[*_~`]$/.test(before)) {
      snapshot();
      applyInlineShortcut(before);
    }
    emit();
    watchTriggers(textBeforeCaret(root));
  };

  /**
   * Transforme un paragraphe en liste à la main : sur un paragraphe vidé,
   * insertUnorderedList de Chrome loge parfois la liste dans le <p>.
   */
  const makeList = (block: HTMLElement, ordered: boolean, start = 1) => {
    const root = editorRef.current;
    if (!root) return;
    if (block === root || block.tagName !== "P") {
      exec(ordered ? "insertOrderedList" : "insertUnorderedList");
      return;
    }
    const list = document.createElement(ordered ? "ol" : "ul");
    if (ordered && start !== 1) list.setAttribute("start", String(start));
    const item = document.createElement("li");
    while (block.firstChild) item.append(block.firstChild);
    if (!item.textContent && !item.querySelector("br")) item.innerHTML = "<br>";
    list.append(item);
    block.replaceWith(list);
    placeCaretAtStart(item);
  };

  /** `# `, `- `, `1. `, `> ` en début de ligne, puis espace. */
  const applyBlockShortcut = (): boolean => {
    const root = editorRef.current;
    const range = selectionRange(root);
    if (!root || !range) return false;
    const before = textBeforeCaret(root);
    if (before === null) return false;
    const block = closestTextBlock(range.startContainer, root);
    const inList = block.tagName === "LI";
    const inCell = block.tagName === "TD" || block.tagName === "TH";
    if (inCell) return false;
    let command: (() => void) | null = null;
    const heading = before.match(/^(#{1,6})$/);
    if (heading && !inList && !compact) command = () => exec("formatBlock", `<h${heading[1].length}>`);
    else if (/^[-*+]$/.test(before) && !inList) command = () => makeList(block, false);
    else if (/^\d{1,3}[.)]$/.test(before) && !inList) command = () => makeList(block, true, parseInt(before, 10));
    else if (before === ">" && !inList) command = toggleQuote;
    if (!command) return false;
    snapshot();
    selectBeforeCaret(before.length);
    exec("delete");
    command();
    return true;
  };

  /** Entrée dans un paragraphe vide d'une citation ou d'un bloc meneur : on en sort. */
  const leaveContainer = (): boolean => {
    const root = editorRef.current;
    const range = selectionRange(root);
    if (!root || !range || !range.collapsed) return false;
    const block = closestTextBlock(range.startContainer, root);
    if (block.textContent?.trim() || block.tagName !== "P") return false;
    const container = block.parentElement;
    if (!container || container === root) return false;
    if (container.tagName !== "BLOCKQUOTE" && !container.hasAttribute("data-gm")) return false;
    if (block !== container.lastElementChild) return false;
    snapshot();
    block.remove();
    const paragraph = document.createElement("p");
    paragraph.innerHTML = "<br>";
    container.after(paragraph);
    if (!container.firstElementChild) container.remove();
    placeCaretAtStart(paragraph);
    return true;
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const menu = floating;
    if (menu) {
      const count = menu.kind === "slash" ? slashMatches.length : cardHits.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!count) return;
        const step = event.key === "ArrowDown" ? 1 : -1;
        setFloating({ ...menu, index: (menu.index + step + count) % count });
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && count) {
        event.preventDefault();
        if (menu.kind === "slash") runSlash(slashMatches[Math.min(menu.index, count - 1)]);
        else pickCard(cardHits[Math.min(menu.index, count - 1)].label);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setFloating(null);
        return;
      }
    }

    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === "z" || key === "y") {
        event.preventDefault();
        travel(key === "y" || event.shiftKey ? "redo" : "undo");
        return;
      }
      if (key === "b") {
        event.preventDefault();
        run(() => exec("bold"));
        return;
      }
      if (key === "i") {
        event.preventDefault();
        run(() => exec("italic"));
        return;
      }
      if (key === "k") {
        event.preventDefault();
        openLinkPanel();
        return;
      }
      if (key === "u") {
        // Pas de souligné en Markdown.
        event.preventDefault();
        return;
      }
    }

    if (event.key === " " && !mod && applyBlockShortcut()) {
      event.preventDefault();
      emit();
      refreshActive();
      return;
    }

    if (event.key === "Enter" && !event.shiftKey && !mod) {
      const root = editorRef.current;
      const before = root ? textBeforeCaret(root) : null;
      if (before !== null && /^(-{3,}|\*{3,}|_{3,})$/.test(before.trim()) && !compact) {
        event.preventDefault();
        snapshot();
        selectBeforeCaret(before.length);
        exec("delete");
        run(() => exec("insertHorizontalRule"));
        return;
      }
      if (leaveContainer()) {
        event.preventDefault();
        emit();
        refreshActive();
        return;
      }
    }

    if (event.key === "Tab" && !mod) {
      const root = editorRef.current;
      const range = selectionRange(root);
      if (root && range && closestTag(range.startContainer, root, (el) => el.tagName === "LI")) {
        event.preventDefault();
        run(() => exec(event.shiftKey ? "outdent" : "indent"));
      }
    }
  };

  const onPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const data = event.clipboardData;
    const files = Array.from(data.files ?? []);
    if (files.some((file) => file.type.startsWith("image/")) && onUploadImage) {
      event.preventDefault();
      void uploadFiles(files, selectionRange(editorRef.current)?.cloneRange() ?? null);
      return;
    }
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    event.preventDefault();
    if (maxLength && valueRef.current.length >= maxLength) return;
    insertExternal(html, text);
  };

  /** Ce qui vient d'ailleurs passe par le document : on ne garde que ce que le Markdown sait dire. */
  const insertExternal = (html: string, text: string) => {
    let doc;
    if (html) {
      const parsed = new DOMParser().parseFromString(html, "text/html");
      doc = domToDoc(parsed.body as unknown as DomNode);
    } else {
      doc = parseMarkdown(text);
    }
    if (!doc.length) return;
    if (compact) {
      // Pas de titres ni de tableaux dans les petits champs.
      // Ni images : un petit champ n'a pas de quoi en déposer.
      doc = withoutImages(doc.map((block) => (block.type === "heading" ? { type: "paragraph" as const, content: block.content } : block)));
      if (!doc.length) return;
    }
    const first = doc[0];
    const inline = doc.length === 1 && first.type === "paragraph";
    const out = first.type === "paragraph" && inline ? inlineToHtml(first.content) : docToHtml(doc);
    run(() => insertFragment(out, inline));
  };

  /**
   * Insère du HTML déjà nettoyé, à la main : insertHTML recopierait les styles
   * calculés de la page dans des attributs style. L'annulation passe par la
   * pile de l'éditeur (`run` prend l'instantané).
   */
  const insertFragment = (html: string, inline: boolean) => {
    const root = editorRef.current;
    if (!root) return;

    let range = selectionRange(root);
    if (range && !range.collapsed) {
      exec("delete");
      range = selectionRange(root);
    }
    const template = document.createElement("template");
    template.innerHTML = html;
    const fragment = template.content;
    const lastNode = fragment.lastChild;
    if (!lastNode) return;
    if (!range) {
      root.append(fragment);
      placeCaretAtEnd(lastNode);
      return;
    }
    if (inline) {
      range.insertNode(fragment);
      placeCaretAtEnd(lastNode);
      return;
    }
    // Des blocs : on coupe le bloc de premier niveau au curseur et on les glisse entre les deux moitiés.
    let top: Node = range.startContainer;
    while (top.parentNode && top.parentNode !== root) top = top.parentNode;
    if (top === root || top.parentNode !== root) {
      root.append(fragment);
      placeCaretAtEnd(lastNode);
      return;
    }
    const tail = document.createRange();
    tail.setStart(range.startContainer, range.startOffset);
    tail.setEndAfter(top);
    const rest = tail.extractContents();
    const restBlock = rest.firstChild;
    const head = top as HTMLElement;
    head.after(fragment);
    if (restBlock && restBlock.textContent?.trim()) lastNode.parentNode?.insertBefore(restBlock, lastNode.nextSibling);
    if (!head.textContent?.trim() && !head.querySelector?.("img,hr,table")) head.remove();
    placeCaretAtEnd(lastNode);
  };

  /** Vrai pendant qu'une sélection de la zone est glissée : son dépôt reste au navigateur. */
  const draggingInside = useRef(false);

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    const data = event.dataTransfer;
    const files = Array.from(data.files ?? []);
    // Un glisser-déposer à l'intérieur de la zone reste au navigateur.
    if (!files.length && !data.types.includes("text/html")) return;
    if (draggingInside.current) return;
    event.preventDefault();
    const caret = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(
      event.clientX,
      event.clientY
    );
    focusEditor();
    if (caret) restoreRange(caret);
    if (files.length) {
      void uploadFiles(files, caret ?? null);
      return;
    }
    insertExternal(data.getData("text/html"), data.getData("text/plain"));
  };

  // --- Mode Markdown -------------------------------------------------------

  const insertTextarea = (text: string) => {
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    // insertText garde l'annulation du navigateur ; sinon on remplace à la main.
    if (!exec("insertText", text)) {
      const start = area.selectionStart;
      area.setRangeText(text, start, area.selectionEnd, "end");
      onChangeRef.current(area.value);
    }
  };

  /** Entoure la sélection (ou insère un modèle) dans la zone Markdown. */
  const insertMarkdown = (before: string, after: string, fallback: string) => {
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    const { selectionStart: start, selectionEnd: end } = area;
    const selected = area.value.slice(start, end) || fallback;
    insertTextarea(`${before}${selected}${after}`);
    const caretStart = start + before.length;
    area.setSelectionRange(caretStart, caretStart + selected.length);
  };

  /** Ajoute un préfixe à chaque ligne sélectionnée (titres, listes, citation). */
  const prefixLines = (prefix: (index: number) => string) => {
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    const { value: text, selectionStart, selectionEnd } = area;
    const lineStart = text.lastIndexOf("\n", selectionStart - 1) + 1;
    const lineEnd = text.indexOf("\n", selectionEnd);
    const end = lineEnd === -1 ? text.length : lineEnd;
    const lines = text.slice(lineStart, end).split("\n");
    const replaced = lines.map((line, index) => `${prefix(index)}${line.replace(/^(#{1,6} |[-*+] |\d+\. |> )/, "")}`).join("\n");
    area.setSelectionRange(lineStart, end);
    insertTextarea(replaced);
  };

  const openTextareaCardMenu = (query: string) => {
    const area = textareaRef.current;
    if (!area) return;
    const rect = area.getBoundingClientRect();
    setFloating((current) => ({
      kind: "card",
      ...toLocal(rect.left + 12, rect.bottom - 8),
      query,
      index: current?.kind === "card" && current.query === query ? current.index : 0,
    }));
  };

  const onTextareaKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (floating?.kind === "card") {
      const count = cardHits.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (count) setFloating({ ...floating, index: (floating.index + (event.key === "ArrowDown" ? 1 : -1) + count) % count });
        return;
      }
      if (event.key === "Enter" && count) {
        event.preventDefault();
        pickCard(cardHits[Math.min(floating.index, count - 1)].label);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setFloating(null);
        return;
      }
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "b") {
      event.preventDefault();
      insertMarkdown("**", "**", t("boldSample"));
    } else if (mod && event.key.toLowerCase() === "i") {
      event.preventDefault();
      insertMarkdown("*", "*", t("italicSample"));
    } else if (mod && event.key.toLowerCase() === "k") {
      event.preventDefault();
      insertMarkdown("[", "](https://)", t("linkSample"));
    }
  };

  // --- Barre d'outils ------------------------------------------------------

  const md = mode === "markdown";
  const actions = {
    bold: () => (md ? insertMarkdown("**", "**", t("boldSample")) : run(() => exec("bold"))),
    italic: () => (md ? insertMarkdown("*", "*", t("italicSample")) : run(() => exec("italic"))),
    strike: () => (md ? insertMarkdown("~~", "~~", t("strikeSample")) : run(() => exec("strikeThrough"))),
    link: () => (md ? insertMarkdown("[", "](https://)", t("linkSample")) : openLinkPanel()),
    ul: () => (md ? prefixLines(() => "- ") : run(() => exec("insertUnorderedList"))),
    ol: () => (md ? prefixLines((index) => `${index + 1}. `) : run(() => exec("insertOrderedList"))),
    quote: () => (md ? prefixLines(() => "> ") : setBlock("blockquote")),
    image: () => (md ? setPanel({ kind: "image", ...markdownPanelPosition(), src: "", alt: "", range: null }) : openImagePanel()),
    table: () =>
      md
        ? insertMarkdown(`\n\n| ${t("tableColumn")} 1 | ${t("tableColumn")} 2 |\n| --- | --- |\n| `, " |  |\n\n", "")
        : insertTable(),
    card: () => {
      if (md) {
        insertTextarea("[[");
        openTextareaCardMenu("");
      } else {
        run(() => exec("insertText", "[["));
        openCardMenu("");
      }
    },
    rule: () => (md ? insertMarkdown("\n\n---\n\n", "", "") : run(() => exec("insertHorizontalRule"))),
    gm: () => (md ? insertMarkdown("\n\n:::meneur\n", "\n:::\n\n", t("gmSample")) : toggleGm()),
    block: (tag: "p" | "h2" | "h3") =>
      md ? prefixLines(() => (tag === "p" ? "" : tag === "h2" ? "## " : "### ")) : setBlock(tag),
  };

  const markdownPanelPosition = () => {
    return { x: 8, y: 44 };
  };

  const blockLabel =
    active.block === "h2" || active.block === "h1"
      ? t("heading")
      : active.block === "h3" || active.block === "h4" || active.block === "h5" || active.block === "h6"
        ? t("subheading")
        : t("paragraph");
  const [blockMenu, setBlockMenu] = useState(false);

  const showToolbar = !toolbarOnFocus || focused || !!value.trim() || panel !== null;
  const count = maxLength ? value.length : null;
  const words = compact ? null : wordCount(value);

  const onWrapperBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && wrapperRef.current?.contains(next)) return;
    if (next && (next as HTMLElement).closest?.("[data-rt-floating]")) return;
    setFocused(false);
    setFloating(null);
    setBubble(null);
    setBlockMenu(false);
    onBlur?.();
  };

  return (
    <div
      ref={wrapperRef}
      className={cn("rt-wrapper relative rounded-md border border-input bg-transparent shadow-xs", focused && "border-ring ring-ring/50 ring-[3px]", disabled && "opacity-60", className)}
      onFocus={() => setFocused(true)}
      onBlur={onWrapperBlur}
    >
      {name && <input type="hidden" name={name} value={value} />}

      {showToolbar && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-border px-1.5 py-1" role="toolbar" aria-label={t("toolbar")}>
          {!compact && (
            <div className="relative">
              <button
                type="button"
                className="rt-block-select"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setBlockMenu((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={blockMenu}
                disabled={disabled}
              >
                {md ? t("paragraph") : blockLabel}
                <ChevronDown className="size-3.5 opacity-60" />
              </button>
              {blockMenu && (
                <div className="rt-menu absolute left-0 top-full z-50 mt-1 w-44" role="menu">
                  {(["p", "h2", "h3"] as const).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      role="menuitem"
                      className="rt-menu-item"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setBlockMenu(false);
                        actions.block(tag);
                      }}
                    >
                      <span className="rt-menu-icon">{tag === "p" ? <Pilcrow /> : tag === "h2" ? <Heading2 /> : <Heading3 />}</span>
                      {tag === "p" ? t("paragraph") : tag === "h2" ? t("heading") : t("subheading")}
                      <span className="rt-menu-hint">{tag === "p" ? "" : tag === "h2" ? "##" : "###"}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {!compact && <span className="rt-sep" />}
          <ToolButton label={t("bold")} active={!md && active.bold} onClick={actions.bold} disabled={disabled}>
            <Bold />
          </ToolButton>
          <ToolButton label={t("italic")} active={!md && active.italic} onClick={actions.italic} disabled={disabled}>
            <Italic />
          </ToolButton>
          {!compact && (
            <ToolButton label={t("strike")} active={!md && active.strike} onClick={actions.strike} disabled={disabled}>
              <Strikethrough />
            </ToolButton>
          )}
          <ToolButton label={t("link")} active={!md && active.link} onClick={actions.link} disabled={disabled}>
            <Link2 />
          </ToolButton>
          <span className="rt-sep" />
          <ToolButton label={t("bulletList")} active={!md && active.ul} onClick={actions.ul} disabled={disabled}>
            <List />
          </ToolButton>
          <ToolButton label={t("orderedList")} active={!md && active.ol} onClick={actions.ol} disabled={disabled}>
            <ListOrdered />
          </ToolButton>
          {!compact && (
            <ToolButton label={t("quote")} active={!md && active.block === "blockquote"} onClick={actions.quote} disabled={disabled}>
              <Quote />
            </ToolButton>
          )}
          <span className="rt-sep" />
          {!compact && (
            <>
              <ToolButton label={t("image")} onClick={actions.image} disabled={disabled}>
                <ImageIcon />
              </ToolButton>
              <ToolButton label={t("table")} onClick={actions.table} disabled={disabled}>
                <Table />
              </ToolButton>
            </>
          )}
          <ToolButton label={t("card")} onClick={actions.card} disabled={disabled}>
            <Spade />
          </ToolButton>
          {!compact && (
            <ToolButton label={t("rule")} onClick={actions.rule} disabled={disabled}>
              <Minus />
            </ToolButton>
          )}
          {gmBlock && (
            <ToolButton label={t("gmBlock")} active={!md && active.gm} onClick={actions.gm} disabled={disabled}>
              <Crown />
            </ToolButton>
          )}

          <div className="ml-auto flex items-center rounded-md bg-muted/40 p-0.5" role="group" aria-label={t("mode")}>
            {compact ? (
              <button
                type="button"
                className={cn("rt-seg", md && "rt-seg-on")}
                aria-pressed={md}
                title={md ? t("modeVisual") : t("modeMarkdown")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => switchMode(md ? "visual" : "markdown")}
              >
                M↓
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={cn("rt-seg", !md && "rt-seg-on")}
                  aria-pressed={!md}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => switchMode("visual")}
                >
                  {t("modeVisual")}
                </button>
                <button
                  type="button"
                  className={cn("rt-seg", md && "rt-seg-on")}
                  aria-pressed={md}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => switchMode("markdown")}
                >
                  {t("modeMarkdown")}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {md ? (
        <textarea
          ref={textareaRef}
          id={editorId}
          className="rt-textarea"
          value={value}
          rows={minRows}
          maxLength={maxLength}
          placeholder={placeholder ?? t("placeholder")}
          aria-label={ariaLabel}
          disabled={disabled}
          onChange={(event) => {
            onChange(event.target.value);
            const area = event.target;
            watchTriggers(area.value.slice(area.value.lastIndexOf("\n", area.selectionStart - 1) + 1, area.selectionStart));
          }}
          onKeyDown={onTextareaKeyDown}
          spellCheck
        />
      ) : (
        <div
          ref={editorRef}
          id={editorId}
          className={cn("rt-editor prose prose-sm dark:prose-invert max-w-none", compact && "rt-compact")}
          style={
            {
              minHeight: `${minRows * 1.6 + 1.25}rem`,
              "--rt-gm-label": JSON.stringify(t("gmLabel")),
              "--rt-raw-label": JSON.stringify(t("rawBlock")),
            } as React.CSSProperties
          }
          contentEditable={!disabled}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          data-placeholder={placeholder ?? t("placeholder")}
          data-empty={empty ? "" : undefined}
          spellCheck
          onInput={onInput}
          onKeyDown={onKeyDown}
          onKeyUp={refreshActive}
          onMouseUp={refreshActive}
          onPaste={onPaste}
          onDrop={onDrop}
          onDragStart={() => {
            draggingInside.current = true;
          }}
          onDragEnd={() => {
            draggingInside.current = false;
          }}
          onBlur={() => {
            // Une saisie que le navigateur aurait faite hors d'un événement input.
            if (editorRef.current) emit();
          }}
        />
      )}

      {(!compact || count !== null || footer) && (showToolbar || footer) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          {!compact && <span className="min-w-0 flex-1">{md ? t("hintMarkdown") : t("hintVisual")}</span>}
          {compact && <span className="flex-1" />}
          {uploading && <span>{t("uploading")}</span>}
          {count !== null && maxLength ? (
            <span className={cn("tabular-nums", count > maxLength && "font-medium text-destructive")}>
              {t("counter", { count, max: maxLength })}
            </span>
          ) : words !== null ? (
            <span className="tabular-nums">{t("words", { count: words })}</span>
          ) : null}
          {footer}
        </div>
      )}

      {/* Bulle de sélection */}
      {bubble && !md && !panel && (
        <div
          data-rt-floating=""
          className="rt-bubble"
          style={{ left: bubble.x, top: bubble.y }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <ToolButton label={t("bold")} active={active.bold} onClick={actions.bold}>
            <Bold />
          </ToolButton>
          <ToolButton label={t("italic")} active={active.italic} onClick={actions.italic}>
            <Italic />
          </ToolButton>
          <span className="rt-sep" />
          <button type="button" className="rt-bubble-link" onClick={openLinkPanel}>
            <Link2 className="size-3.5" />
            {t("linkShort")}
          </button>
        </div>
      )}

      {/* Menu « / » */}
      {floating?.kind === "slash" && slashMatches.length > 0 && (
        <div data-rt-floating="" className="rt-menu rt-floating w-64" style={{ left: floating.x, top: floating.y }} role="listbox">
          {(["blocks", "insert"] as const).map((section) => {
            const items = slashMatches.filter((item) => item.section === section);
            if (!items.length) return null;
            return (
              <div key={section}>
                <div className="rt-menu-title">{section === "blocks" ? t("slashBlocks") : t("slashInsert")}</div>
                {items.map((item) => {
                  const index = slashMatches.indexOf(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={index === floating.index}
                      className={cn("rt-menu-item", index === floating.index && "rt-menu-item-on")}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => runSlash(item)}
                    >
                      <span className="rt-menu-icon">{item.icon}</span>
                      {item.label}
                      {item.hint && <span className="rt-menu-hint">{item.hint}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* Recherche de cartes */}
      {floating?.kind === "card" && (
        <div data-rt-floating="" className="rt-menu rt-floating w-80" style={{ left: floating.x, top: floating.y }} role="listbox">
          {floating.query.trim().length < 2 ? (
            <div className="px-2.5 py-2 text-sm text-muted-foreground">{t("cardSearchHint")}</div>
          ) : cardHits.length === 0 ? (
            <div className="px-2.5 py-2 text-sm text-muted-foreground">{cardLoading ? t("cardSearching") : t("cardNoResult")}</div>
          ) : (
            cardHits.map((card, index) => (
              <button
                key={`${card.label}-${index}`}
                type="button"
                role="option"
                aria-selected={index === floating.index}
                className={cn("rt-menu-item", index === floating.index && "rt-menu-item-on")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pickCard(card.label)}
              >
                {card.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={card.image} alt="" className="h-9 w-6 shrink-0 rounded-sm object-cover" />
                ) : (
                  <span className="rt-menu-icon">
                    <Spade />
                  </span>
                )}
                <span className="flex min-w-0 flex-col items-start">
                  <span className="truncate font-medium">{card.label}</span>
                  {card.sublabel && <span className="truncate text-xs text-muted-foreground">{card.sublabel}</span>}
                </span>
              </button>
            ))
          )}
          <div className="rt-menu-footer">{t("cardFooter")}</div>
        </div>
      )}

      {/* Lien */}
      {panel?.kind === "link" && (
        <LinkPanel
          panel={panel}
          labels={{
            url: t("linkUrl"),
            text: t("linkText"),
            apply: t("linkApply"),
            remove: t("linkRemove"),
            cancel: t("cancel"),
          }}
          onApply={applyLink}
          onRemove={removeLink}
          onClose={() => {
            setPanel(null);
            focusEditor();
            restoreRange(panel.range);
          }}
        />
      )}

      {/* Image */}
      {panel?.kind === "image" && (
        <div data-rt-floating="" className="rt-menu rt-floating w-80 p-3" style={{ left: panel.x, top: panel.y }}>
          {/* Pas de formulaire HTML : l'éditeur vit souvent dans un formulaire, et un formulaire imbriqué soumettrait le parent. */}
          <div
            className="flex flex-col gap-2"
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") {
                event.preventDefault();
                event.stopPropagation();
                insertImage(imageSrcRef.current?.value ?? "", imageAltRef.current?.value ?? "", panel.range);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setPanel(null);
              }
            }}
          >
            <label className="text-xs font-medium text-muted-foreground" htmlFor={`${editorId}-img-src`}>
              {t("imageUrl")}
            </label>
            <input ref={imageSrcRef} id={`${editorId}-img-src`} className="rt-input" placeholder="https://" autoFocus />
            <label className="text-xs font-medium text-muted-foreground" htmlFor={`${editorId}-img-alt`}>
              {t("imageAlt")}
            </label>
            <input ref={imageAltRef} id={`${editorId}-img-alt`} className="rt-input" />
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {onUploadImage && (
                <>
                  <button type="button" className="rt-btn rt-btn-ghost" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    <Upload className="size-3.5" />
                    {t("imageUpload")}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []);
                      event.target.value = "";
                      const saved = panel.range;
                      setPanel(null);
                      if (mode === "visual") focusEditor();
                      void uploadFiles(files, saved);
                    }}
                  />
                </>
              )}
              <span className="flex-1" />
              <button type="button" className="rt-btn rt-btn-ghost" onClick={() => setPanel(null)}>
                {t("cancel")}
              </button>
              <button
                type="button"
                className="rt-btn rt-btn-primary"
                onClick={() => insertImage(imageSrcRef.current?.value ?? "", imageAltRef.current?.value ?? "", panel.range)}
              >
                {t("imageInsert")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LinkPanel({
  panel,
  labels,
  onApply,
  onRemove,
  onClose,
}: {
  panel: Extract<Panel, { kind: "link" }>;
  labels: { url: string; text: string; apply: string; remove: string; cancel: string };
  onApply: (href: string, text: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [href, setHref] = useState(panel.href);
  const [text, setText] = useState(panel.text);
  return (
    <div data-rt-floating="" className="rt-menu rt-floating w-80 p-3" style={{ left: panel.x, top: panel.y }}>
      {/* Pas de formulaire HTML : un formulaire imbriqué soumettrait celui de la page. */}
      <div
        className="flex flex-col gap-2"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            onApply(href, text);
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        {panel.needsText && (
          <input className="rt-input" value={text} onChange={(event) => setText(event.target.value)} placeholder={labels.text} aria-label={labels.text} />
        )}
        <div className="flex items-center gap-2">
          <input
            className="rt-input min-w-0 flex-1"
            value={href}
            onChange={(event) => setHref(event.target.value)}
            placeholder="https://"
            aria-label={labels.url}
            autoFocus
          />
          <button type="button" className="rt-btn rt-btn-primary" onClick={() => onApply(href, text)}>
            {labels.apply}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {panel.existing && (
            <button type="button" className="rt-btn rt-btn-ghost" onClick={onRemove}>
              <Unlink className="size-3.5" />
              {labels.remove}
            </button>
          )}
          <span className="flex-1" />
          <button type="button" className="rt-btn rt-btn-ghost" onClick={onClose}>
            {labels.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Le document sans ses images (collage dans un petit champ). */
function withoutImages(blocks: Block[]): Block[] {
  const inline = (content: Inline[]) => content.filter((run) => run.kind !== "image");
  return blocks.flatMap((block): Block[] => {
    switch (block.type) {
      case "paragraph":
      case "heading": {
        const content = inline(block.content);
        return content.length ? [{ ...block, content }] : [];
      }
      case "quote":
      case "gm":
        return [{ ...block, blocks: withoutImages(block.blocks) }];
      case "list":
        return [{ ...block, items: block.items.map(withoutImages) }];
      case "table":
        return [{ ...block, rows: block.rows.map((row) => row.map(inline)) }];
      default:
        return [block];
    }
  });
}

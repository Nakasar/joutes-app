/*
 * Petits outils de sélection pour la zone d'édition (contentEditable).
 * Rien ici ne connaît React : on manipule la sélection du navigateur.
 */

const TEXT_BLOCKS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "TD", "TH", "PRE", "BLOCKQUOTE"]);

export function selectionRange(root: HTMLElement | null): Range | null {
  if (!root) return null;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return root.contains(range.commonAncestorContainer) ? range : null;
}

export function restoreRange(range: Range | null) {
  if (!range) return;
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** Le bloc de texte qui contient un nœud : paragraphe, titre, élément de liste, cellule… */
export function closestTextBlock(node: Node | null, root: HTMLElement): HTMLElement {
  let current: Node | null = node;
  while (current && current !== root) {
    if (current.nodeType === Node.ELEMENT_NODE && TEXT_BLOCKS.has((current as HTMLElement).tagName)) {
      return current as HTMLElement;
    }
    if (current.parentNode === root) return current as HTMLElement;
    current = current.parentNode;
  }
  return root;
}

export function closestTag(node: Node | null, root: HTMLElement, test: (element: HTMLElement) => boolean): HTMLElement | null {
  let current: Node | null = node;
  while (current && current !== root) {
    if (current.nodeType === Node.ELEMENT_NODE && test(current as HTMLElement)) return current as HTMLElement;
    current = current.parentNode;
  }
  return null;
}

/** Le texte du bloc courant entre son début et le curseur. */
export function textBeforeCaret(root: HTMLElement): string | null {
  const range = selectionRange(root);
  if (!range || !range.collapsed) return null;
  const block = closestTextBlock(range.startContainer, root);
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString();
}

/** Sélectionne les `count` caractères qui précèdent le curseur. */
export function selectBeforeCaret(count: number) {
  const selection = window.getSelection() as (Selection & { modify?: (alter: string, direction: string, granularity: string) => void }) | null;
  if (!selection?.modify) return;
  for (let i = 0; i < count; i++) selection.modify("extend", "backward", "character");
}

/** Où afficher un menu sous le curseur (coordonnées de la fenêtre). */
export function caretRect(root: HTMLElement): DOMRect | null {
  const range = selectionRange(root);
  if (!range) return null;
  const rects = range.getClientRects();
  const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
  if (rect && (rect.width || rect.height)) return rect;
  const block = closestTextBlock(range.startContainer, root);
  return block.getBoundingClientRect();
}

/** Les blocs de premier niveau touchés par la sélection. */
export function topBlocksInRange(root: HTMLElement, range: Range): HTMLElement[] {
  const top = (node: Node): HTMLElement | null => {
    let current: Node | null = node;
    while (current && current.parentNode !== root) current = current.parentNode;
    return current && current.nodeType === Node.ELEMENT_NODE ? (current as HTMLElement) : null;
  };
  const first = top(range.startContainer.nodeType === Node.ELEMENT_NODE && range.startContainer === root
    ? root.childNodes[Math.min(range.startOffset, root.childNodes.length - 1)]
    : range.startContainer);
  const last = top(range.endContainer.nodeType === Node.ELEMENT_NODE && range.endContainer === root
    ? root.childNodes[Math.max(0, Math.min(range.endOffset - 1, root.childNodes.length - 1))]
    : range.endContainer);
  if (!first) return [];
  const blocks: HTMLElement[] = [];
  let current: Element | null = first;
  while (current) {
    blocks.push(current as HTMLElement);
    if (current === last || !last) break;
    current = current.nextElementSibling;
  }
  return blocks;
}

export function placeCaretAtStart(element: Node) {
  const range = document.createRange();
  range.setStart(element, 0);
  range.collapse(true);
  restoreRange(range);
}

export function placeCaretAtEnd(node: Node) {
  const range = document.createRange();
  if (node.nodeType === Node.TEXT_NODE) range.setStart(node, node.textContent?.length ?? 0);
  else range.selectNodeContents(node);
  range.collapse(false);
  restoreRange(range);
}

/** Position du curseur en nombre de caractères depuis le début de la zone. */
export function caretOffset(root: HTMLElement): number {
  const range = selectionRange(root);
  if (!range) return 0;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().length;
}

/** Remet le curseur à `offset` caractères du début de la zone. */
export function setCaretOffset(root: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = offset;
  let node = walker.nextNode();
  let last: Node | null = null;
  while (node) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) {
      const range = document.createRange();
      range.setStart(node, left);
      range.collapse(true);
      restoreRange(range);
      return;
    }
    left -= length;
    last = node;
    node = walker.nextNode();
  }
  if (last) placeCaretAtEnd(last);
  else if (root.firstChild) placeCaretAtStart(root.firstChild);
}

export function exec(command: string, value?: string): boolean {
  try {
    return document.execCommand(command, false, value);
  } catch {
    return false;
  }
}

export function queryState(command: string): boolean {
  try {
    return document.queryCommandState(command);
  } catch {
    return false;
  }
}

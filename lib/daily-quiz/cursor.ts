/**
 * Curseurs des listes du quiz du jour (archives, banque, contestations) : une
 * page se lit après (ou avant) un couple (valeur de tri, identifiant), comme
 * les propositions de contribution. Une question ajoutée entre deux pages ne
 * décale pas les suivantes.
 *
 * La valeur de tri est une date (contestations, banque) ou un jour
 * « 2026-12-15 » (archives).
 */

export type PageCursor = { value: Date | string; id: string };

export function encodeCursor(cursor: PageCursor): string {
  const value = cursor.value instanceof Date ? `d${cursor.value.getTime()}` : `s${cursor.value}`;
  return `${value}~${cursor.id}`;
}

/** Un curseur illisible vaut l'absence de curseur : la première page. */
export function decodeCursor(raw: string | null | undefined): PageCursor | null {
  if (!raw) return null;
  const index = raw.lastIndexOf("~");
  if (index < 2) return null;
  const head = raw.slice(0, index);
  const id = raw.slice(index + 1);
  if (!/^[0-9a-f]{24}$/.test(id)) return null;
  if (head.startsWith("d")) {
    const ms = Number(head.slice(1));
    return Number.isFinite(ms) ? { value: new Date(ms), id } : null;
  }
  if (head.startsWith("s")) {
    const value = head.slice(1);
    return /^[\w-]{1,40}$/.test(value) ? { value, id } : null;
  }
  return null;
}

export function readOffset(value: string | null | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

export type Page<T> = { items: T[]; next: string | null; prev: string | null; total: number };

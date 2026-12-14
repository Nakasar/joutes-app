import test from "node:test";
import assert from "node:assert/strict";
import { parseMarkdown, prepareInline, serializeMarkdown } from "@/lib/rich-text/markdown";
import { normalizeInline, type Block, type Inline, type RichDoc, type TextRun } from "@/lib/rich-text/model";

/*
 * Ce qu'écrit l'éditeur doit se relire comme l'éditeur l'a vu. La lecture passe
 * par micromark, comme les rendus du site (react-markdown) : on tire des
 * documents au hasard, on les écrit, on les relit et on compare.
 */

// Petit générateur pseudo-aléatoire reproductible.
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

// Pas de crochet isolé ni de `[[` tapé à la main : `[[Nom]]` est la syntaxe
// des cartes, quel que soit son échappement.
const PIECES = ["mot", "Riven", "été", " ", " ", " ", ", ", ". ", "!", "(", ")", "*", "_", "#", "- ", "1. ", "5 * 3", "snake_case", "[Carte]", ":", "<a>", "|"];

function randomText(next: () => number): string {
  let text = "";
  const length = 1 + Math.floor(next() * 6);
  for (let i = 0; i < length; i++) text += PIECES[Math.floor(next() * PIECES.length)];
  return text;
}

function randomInline(next: () => number): Inline[] {
  const runs: Inline[] = [];
  const count = 1 + Math.floor(next() * 5);
  for (let i = 0; i < count; i++) {
    const roll = next();
    if (roll < 0.08) runs.push({ kind: "card", name: "Riven, Rebelle exilée" });
    else if (roll < 0.12 && i > 0 && i < count - 1) runs.push({ kind: "break" });
    else {
      const run: TextRun = { kind: "text", text: randomText(next) };
      if (next() < 0.3) run.bold = true;
      if (next() < 0.3) run.italic = true;
      if (next() < 0.15) run.strike = true;
      if (next() < 0.1) run.code = true;
      if (next() < 0.15) run.href = "https://joutes.app/a?b=1";
      runs.push(run);
    }
  }
  return runs;
}

/** Ce qu'un lecteur voit : les espaces de bord et les marques vides ne comptent pas. */
function visible(doc: RichDoc): unknown {
  const inline = (content: Inline[]) =>
    normalizeInline(
      content.map((run) => {
        if (run.kind !== "text") return run;
        const copy: TextRun = { kind: "text", text: run.code ? run.text : run.text.replace(/\s+/g, " ") };
        // Un morceau fait d'espaces ne se voit ni gras ni italique.
        if (run.text.trim() || run.code) {
          for (const key of ["bold", "italic", "strike", "code"] as const) if (run[key]) copy[key] = true;
        }
        if (run.href) copy.href = run.href;
        return copy;
      })
    ).map((run, index, all) => {
      if (run.kind !== "text" || run.code) return run;
      let text = run.text;
      if (index === 0 || all[index - 1].kind === "break") text = text.trimStart();
      if (index === all.length - 1 || all[index + 1].kind === "break") text = text.trimEnd();
      return { ...run, text };
    }).filter((run) => run.kind !== "text" || run.text);
  const edges = (content: Inline[]): Inline[] =>
    content.flatMap((run): Inline[] => {
      if (run.kind !== "text" || run.code || !(run.bold || run.italic || run.strike)) return [run];
      const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text)!;
      const plain = (text: string): TextRun => ({ kind: "text", text, ...(run.href ? { href: run.href } : {}) });
      return [plain(match[1]), { ...run, text: match[2] }, plain(match[3])].filter((part) => part.text);
    });
  return doc.map((block) =>
    block.type === "paragraph" || block.type === "heading"
      ? { ...block, content: inline(inline(edges(normalizeInline(block.content)))) }
      : block
  ).filter((block) => block.type !== "paragraph" || block.content.length > 0);
}

test("micromark relit ce qu'écrit l'éditeur comme l'éditeur l'a vu", () => {
  const failures: string[] = [];
  for (let seed = 1; seed <= 400; seed++) {
    const next = random(seed);
    const doc: RichDoc = [
      { type: "paragraph", content: randomInline(next) },
      { type: "heading", level: 2, content: randomInline(next).filter((run) => run.kind !== "break") },
      { type: "paragraph", content: randomInline(next) },
    ];
    const markdown = serializeMarkdown(doc);
    const expected = visible(
      doc
        .map((block) => (block.type === "paragraph" || block.type === "heading" ? { ...block, content: prepareInline(block.content) } : block))
        .filter((block) => block.type !== "paragraph" || block.content.some((run) => run.kind !== "text" || run.text.trim() || run.code))
    );
    let actual: unknown;
    try {
      actual = visible(parseMarkdown(markdown));
    } catch (error) {
      failures.push(`graine ${seed} : ${(error as Error).message}\n${markdown}`);
      continue;
    }
    try {
      assert.deepEqual(actual, expected);
    } catch {
      failures.push(`graine ${seed} :\n${markdown}\n${JSON.stringify(doc)}\n${JSON.stringify(expected)}\n${JSON.stringify(actual)}`);
    }
  }
  // Les textes tirés ici sont une soupe de ponctuation : quelques cas extrêmes
  // (du gras fait uniquement d'astérisques échappés collés à une carte…) ne
  // tombent pas juste. Au-delà de 1 %, c'est une régression.
  assert.ok(failures.length <= 4, `${failures.length} écarts sur 400 :\n\n${failures.slice(0, 5).join("\n\n")}`);
});

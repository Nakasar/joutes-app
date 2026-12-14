import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cardMentionsToBrackets, remarkRichText } from "@/lib/rich-text/remark";

function render(markdown: string, cards = true): string {
  return renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, [remarkRichText, { cards }]] }, markdown)
  );
}

test("un retour à la ligne dans un paragraphe devient un vrai retour", () => {
  assert.equal(render("un\ndeux"), "<p>un<br/>\ndeux</p>");
  assert.equal(render("**un\ndeux**"), "<p><strong>un<br/>\ndeux</strong></p>");
});

test("le code garde ses retours à la ligne et ses crochets", () => {
  assert.equal(render("```\na\n[[b]]\n```"), "<pre><code>a\n[[b]]\n</code></pre>");
  assert.equal(render("`[[b]]`"), "<p><code>[[b]]</code></p>");
});

test("une carte citée devient une mention stylée", () => {
  const html = render("Jouez [[Riven, Exilée]] tôt.");
  assert.match(html, /<span class="rt-card-mention[^"]*" data-card="Riven, Exilée">Riven, Exilée<\/span>/);
  assert.ok(html.startsWith("<p>Jouez "));
  assert.ok(html.endsWith(" tôt.</p>"));
});

test("sans les cartes, les crochets restent pour les annotations", () => {
  assert.equal(render("[[Jinx]]", false), "<p>[[Jinx]]</p>");
  assert.equal(cardMentionsToBrackets("A [[ Jinx ]] et [Vi]"), "A [Jinx] et [Vi]");
});

test("un titre d'un ancien texte brut reste du texte", async () => {
  const { remarkLiteralHeadings } = await import("@/lib/rich-text/remark");
  const html = renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkLiteralHeadings, remarkRichText] }, "# 1 du tournoi\n\nCombo\n---")
  );
  assert.equal(html, "<p># 1 du tournoi</p>\n<p>Combo<br/>\n---</p>");
});

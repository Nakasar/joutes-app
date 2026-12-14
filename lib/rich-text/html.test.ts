import test from "node:test";
import assert from "node:assert/strict";
import { parse, type Node as ParsedNode, type HTMLElement } from "node-html-parser";
import { docToHtml, domToDoc, safeUrl, type DomNode } from "@/lib/rich-text/html";
import { parseMarkdown, serializeMarkdown } from "@/lib/rich-text/markdown";

/** Le DOM de node-html-parser vu par l'interface que lit `domToDoc`. */
function adapt(node: ParsedNode): DomNode {
  const element = node.nodeType === 1 ? (node as HTMLElement) : null;
  return {
    nodeType: node.nodeType,
    nodeName: element ? element.tagName ?? "#document" : "#text",
    nodeValue: element ? null : node.text,
    childNodes: node.childNodes.map(adapt),
    getAttribute: element ? (name: string) => element.getAttribute(name) ?? null : undefined,
  };
}

function htmlToMarkdown(html: string): string {
  return serializeMarkdown(domToDoc(adapt(parse(html))));
}

function throughEditor(markdown: string): string {
  return htmlToMarkdown(docToHtml(parseMarkdown(markdown)));
}

test("un document passe par la zone d'édition sans rien perdre", () => {
  const samples = [
    "Bonjour **tout** le *monde*, ~~pas~~ `code` et [lien](https://joutes.app).",
    "## Titre\n\nUn paragraphe\navec un retour à la ligne.",
    "- un\n- deux\n  - deux bis\n- trois",
    "3. trois\n4. quatre",
    "> Citation\n>\n> sur deux paragraphes",
    "Avant\n\n---\n\nAprès",
    "| Carte | Coût |\n| :-- | --: |\n| [[Jinx]] | 3 |",
    "Jouez [[Riven, Exilée]] puis [Jinx] en réponse.",
    "![Plateau](https://joutes.app/a.png)",
    "```js\nconst a = 1;\n```",
    ":::meneur\nLe traître est **Bob**.\n:::",
    ":::info\nbloc inconnu\n:::",
    "Texte <span>html</span> brut.",
  ];
  for (const markdown of samples) {
    const once = throughEditor(markdown);
    assert.deepEqual(parseMarkdown(once), parseMarkdown(markdown), `${markdown}\n→\n${once}`);
  }
});

test("une zone vide donne un paragraphe éditable", () => {
  assert.equal(docToHtml([]), "<p><br></p>");
  assert.equal(htmlToMarkdown("<p><br></p>"), "");
});

test("lit le gras et l'italique posés en style, comme Google Docs", () => {
  const html =
    '<b style="font-weight:normal" id="docs-internal-guid-1"><span style="font-weight:700">Gras</span><span style="font-weight:400"> puis </span><span style="font-style:italic">italique</span></b>';
  assert.equal(htmlToMarkdown(html), "**Gras** puis *italique*");
});

test("lit les <div> de Chrome comme des paragraphes", () => {
  assert.equal(htmlToMarkdown("<div>un</div><div>deux</div><div><br></div><div>trois</div>"), "un\n\ndeux\n\ntrois");
});

test("rattache une liste imbriquée hors <li> à l'élément précédent", () => {
  assert.equal(htmlToMarkdown("<ul><li>un</li><ul><li>sous</li></ul><li>deux</li></ul>"), "- un\n  - sous\n- deux");
});

test("ramasse les blancs du HTML et garde les espaces insécables comme des espaces", () => {
  assert.equal(htmlToMarkdown("<p>\n  a\n  b&nbsp;c  </p>"), "a b c");
});

test("garde un <pre> collé comme un bloc de code", () => {
  assert.equal(htmlToMarkdown("<pre>a\n  b</pre>"), "```\na\n  b\n```");
});

test("ignore les scripts, les styles et les adresses dangereuses", () => {
  assert.equal(htmlToMarkdown('<p>a<script>alert(1)</script><style>p{}</style> <a href="javascript:alert(1)">b</a></p>'), "a b");
  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("https://joutes.app"), "https://joutes.app");
  assert.equal(safeUrl("/decks/1"), "/decks/1");
  assert.equal(safeUrl("joutes.app/x"), "joutes.app/x");
});

test("échappe le texte mis dans la zone d'édition", () => {
  const html = docToHtml(parseMarkdown("a \\<b> & [[Carte \"x\"]]"));
  assert.ok(!html.includes("<b>"));
  assert.ok(html.includes("&lt;b&gt;"));
  assert.ok(html.includes('data-card="Carte &quot;x&quot;"'));
});

test("lit un tableau collé avec thead et cellules à paragraphes", () => {
  const html =
    '<table><thead><tr><th style="text-align:center">A</th><th>B</th></tr></thead><tbody><tr><td><p>1</p><p>2</p></td><td>3</td></tr></tbody></table>';
  assert.equal(htmlToMarkdown(html), "| A | B |\n| :---: | --- |\n| 1 2 | 3 |");
});

test("traverse le <b> de Google Docs qui enveloppe des blocs", () => {
  const html =
    '<meta charset="utf-8"><b style="font-weight:normal" id="docs-internal-guid-x"><p><span style="font-weight:700">Collé</span><span> depuis Docs</span></p><ul><li><span style="font-style:italic">point</span></li></ul></b>';
  assert.equal(htmlToMarkdown(html), "**Collé** depuis Docs\n\n- *point*");
});

test("un lien tapé sans schéma devient https, une adresse e-mail un mailto", async () => {
  const { linkInput } = await import("@/lib/rich-text/html");
  assert.equal(linkInput("exemple.com/page"), "https://exemple.com/page");
  assert.equal(linkInput("moi@exemple.com"), "mailto:moi@exemple.com");
  assert.equal(linkInput("/decks/1"), "/decks/1");
  assert.equal(linkInput("java\tscript:alert(1)"), "");
  assert.equal(safeUrl("java\tscript:alert(1)"), "");
});

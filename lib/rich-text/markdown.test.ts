import test from "node:test";
import assert from "node:assert/strict";
import { markdownToText, parseInline, parseMarkdown, serializeMarkdown } from "@/lib/rich-text/markdown";
import type { RichDoc } from "@/lib/rich-text/model";

/** Un aller-retour ne doit rien changer à ce que le lecteur voit, et se stabiliser. */
function roundTrip(markdown: string): string {
  const once = serializeMarkdown(parseMarkdown(markdown));
  assert.deepEqual(parseMarkdown(once), parseMarkdown(markdown), `le document change :\n${once}`);
  assert.equal(serializeMarkdown(parseMarkdown(once)), once, "l'écriture ne se stabilise pas");
  return once;
}

test("lit le gras, l'italique, le barré, le code et les liens", () => {
  assert.deepEqual(parseInline("a **b** *c* ~~d~~ `e` [f](https://x.fr)"), [
    { kind: "text", text: "a " },
    { kind: "text", text: "b", bold: true },
    { kind: "text", text: " " },
    { kind: "text", text: "c", italic: true },
    { kind: "text", text: " " },
    { kind: "text", text: "d", strike: true },
    { kind: "text", text: " " },
    { kind: "text", text: "e", code: true },
    { kind: "text", text: " " },
    { kind: "text", text: "f", href: "https://x.fr" },
  ]);
});

test("lit les emphases imbriquées et les soulignés", () => {
  assert.deepEqual(parseInline("***tout*** et __gras__ et _ita_"), [
    { kind: "text", text: "tout", bold: true, italic: true },
    { kind: "text", text: " et " },
    { kind: "text", text: "gras", bold: true },
    { kind: "text", text: " et " },
    { kind: "text", text: "ita", italic: true },
  ]);
  assert.deepEqual(parseInline("**gras *et ita* fin**"), [
    { kind: "text", text: "gras ", bold: true },
    { kind: "text", text: "et ita", bold: true, italic: true },
    { kind: "text", text: " fin", bold: true },
  ]);
});

test("un délimiteur seul reste du texte", () => {
  assert.deepEqual(parseInline("5 * 3 et snake_case_name"), [{ kind: "text", text: "5 * 3 et snake_case_name" }]);
});

test("lit une carte citée", () => {
  assert.deepEqual(parseInline("avec [[Riven, Rebelle exilée]] !"), [
    { kind: "text", text: "avec " },
    { kind: "card", name: "Riven, Rebelle exilée" },
    { kind: "text", text: " !" },
  ]);
});

test("garde les mentions de carte entre simples crochets des errata", () => {
  assert.equal(roundTrip("Jouer [Leblanc, Deceiver] puis [Predict 2]."), "Jouer [Leblanc, Deceiver] puis [Predict 2].");
});

test("un saut de ligne dans un paragraphe est un retour à la ligne", () => {
  assert.deepEqual(parseMarkdown("ligne 1\nligne 2"), [
    { type: "paragraph", content: [{ kind: "text", text: "ligne 1" }, { kind: "break" }, { kind: "text", text: "ligne 2" }] },
  ]);
  assert.equal(roundTrip("ligne 1  \nligne 2\\\nligne 3"), "ligne 1\nligne 2\nligne 3");
});

test("aller-retour d'un article complet", () => {
  const markdown = [
    "# Titre",
    "",
    "Le Riven a pesé **43 %** des decks. Voir [le site](https://playriftbound.com/news?a=1).",
    "",
    "## Ce qui change",
    "",
    "- un",
    "- deux avec *italique*",
    "  - imbriqué",
    "- trois",
    "",
    "3. trois",
    "4. quatre",
    "",
    "> Une citation",
    "> sur deux lignes",
    "",
    "---",
    "",
    "| Carte | Statut |",
    "| :--- | ---: |",
    "| [[Riven]] | Bannie |",
    "| Lame \\| brisée | Autorisée |",
    "",
    "![Illustration](https://img.example/a.png)",
  ].join("\n");
  assert.equal(roundTrip(markdown), markdown);
});

test("garde mot pour mot ce que l'éditeur ne sait pas montrer", () => {
  const markdown = [
    "```js",
    "const a = **1**;",
    "```",
    "",
    "<div align=\"center\">",
    "<b>HTML</b>",
    "</div>",
    "",
    ":::info",
    "Une directive",
    ":::",
    "",
    "    code indenté",
  ].join("\n");
  const doc = parseMarkdown(markdown);
  assert.deepEqual(
    doc.map((block) => block.type),
    ["raw", "raw", "raw", "raw"]
  );
  assert.equal(roundTrip(markdown), markdown);
});

test("lit et écrit les blocs meneur", () => {
  const markdown = "Accroche.\n\n:::meneur\nLe **secret**.\n:::\n\nSuite.";
  const doc = parseMarkdown(markdown);
  assert.equal(doc[1].type, "gm");
  assert.equal(roundTrip(markdown), markdown);
});

test("échappe ce qui serait lu comme de la syntaxe", () => {
  const doc: RichDoc = [
    { type: "paragraph", content: [{ kind: "text", text: "# pas un titre, 5 * 3, [a](b) et _x_" }] },
    { type: "paragraph", content: [{ kind: "text", text: "1. pas une liste" }] },
    { type: "paragraph", content: [{ kind: "text", text: "- pas une puce" }] },
  ];
  const markdown = serializeMarkdown(doc);
  assert.deepEqual(parseMarkdown(markdown), doc, markdown);
});

test("sort les espaces de bord du gras", () => {
  const doc: RichDoc = [
    { type: "paragraph", content: [{ kind: "text", text: "Un " }, { kind: "text", text: "mot gras ", bold: true }, { kind: "text", text: "ici" }] },
  ];
  assert.equal(serializeMarkdown(doc), "Un **mot gras** ici");
});

test("écrit les marques qui se chevauchent", () => {
  const doc: RichDoc = [
    {
      type: "paragraph",
      content: [
        { kind: "text", text: "a", bold: true },
        { kind: "text", text: "b", bold: true, italic: true },
        { kind: "text", text: "c", italic: true },
      ],
    },
  ];
  const markdown = serializeMarkdown(doc);
  assert.deepEqual(parseMarkdown(markdown), doc, markdown);
});

test("un lien qui contient du gras", () => {
  const doc: RichDoc = [
    {
      type: "paragraph",
      content: [
        { kind: "text", text: "lire ", href: "https://a.fr" },
        { kind: "text", text: "ceci", bold: true, href: "https://a.fr" },
      ],
    },
  ];
  assert.equal(serializeMarkdown(doc), "[lire **ceci**](https://a.fr)");
  assert.deepEqual(parseMarkdown(serializeMarkdown(doc)), doc);
});

test("deux listes de même sorte restent séparées", () => {
  const doc: RichDoc = [
    { type: "list", ordered: false, items: [[{ type: "paragraph", content: [{ kind: "text", text: "a" }] }]] },
    { type: "list", ordered: false, items: [[{ type: "paragraph", content: [{ kind: "text", text: "b" }] }]] },
  ];
  const markdown = serializeMarkdown(doc);
  assert.equal(parseMarkdown(markdown).filter((block) => block.type === "list").length, 2, markdown);
});

test("des contenus réels de la prod restent stables", () => {
  const samples = [
    "**Format :** Standard\n**Inscription :** 5 €\n\nVenez nombreux !",
    "Tournoi *Riftbound* au [Dernier Bar](https://maps.app.goo.gl/x).\n\n1. Inscriptions à 13 h\n2. Rondes suisses\n\nLots :\n* 1er : un booster display\n* 2e : 3 boosters",
    "Hi everyone, Dave here. Today we're taking _some_ steps.\n\n### Riven\n\nThere's a lot to be concerned about:\n\n*   Accounted for 43% of decks.\n*   Occupied 3 of the top 4 slots.",
    "Ligne avec un lien nu https://joutes.app et une adresse <https://a.fr>.",
  ];
  for (const sample of samples) roundTrip(sample);
});

test("donne le texte nu d'un Markdown pour les extraits", () => {
  assert.equal(
    markdownToText("## Titre\n\nUn **gras** et [[Jinx]].\n\n- un\n- [lien](https://a.fr)\n\n:::meneur\nsecret\n:::"),
    "Titre\nUn gras et Jinx.\nun\nlien\nsecret"
  );
});

test("un passage dans l'éditeur ne change plus rien au second", () => {
  const samples = [
    "- a\n  ```\n  code\n  ```\n- b",
    "> ```\n> code\n> ```",
    "> <div>\n> html\n> </div>",
    "- [ ] a\n  suite\n- [x] b",
    "```\n:::meneur\nx\n:::\n```",
  ];
  for (const sample of samples) {
    const once = serializeMarkdown(parseMarkdown(sample));
    assert.equal(once, sample);
    assert.equal(serializeMarkdown(parseMarkdown(once)), once);
  }
});

test("deux listes voisines gardent chacune leur marqueur, sans commentaire", () => {
  const doc = parseMarkdown("- a\n\n* b\n\n1. c\n\n2) d");
  assert.equal(doc.length, 4);
  assert.equal(serializeMarkdown(doc), "- a\n\n* b\n\n1. c\n\n2) d");
});

test("le texte saisi ne se relit pas comme de la syntaxe", () => {
  const text = (value: string) => serializeMarkdown([{ type: "paragraph", content: [{ kind: "text", text: value }] }]);
  for (const value of ["[Note]: important", "Total\n=", "&copy; &amp;", "| a | b |\n|---|---|", "voir [x](y)"]) {
    const doc = parseMarkdown(text(value));
    assert.equal(doc.length, 1, value);
    assert.equal(doc[0].type, "paragraph", value);
  }
  assert.equal(text("Jouer [Riven]."), "Jouer [Riven].");
});

test("les adresses nues restent nues", () => {
  const sample = "Voir http://exemple.com/a_b_c, foo@bar.com et www.x.com";
  assert.equal(serializeMarkdown(parseMarkdown(sample)), sample);
});

test("markdownToText ne garde ni balises ni commentaires", () => {
  assert.equal(markdownToText("a <b>x</b>\n\n<!-- c -->\n\n<div>y</div>"), "a x\ny");
});

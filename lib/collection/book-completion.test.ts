import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bookCompletion } from "./book-completion.ts";
import { productProfileOf } from "../products/profile.ts";
import { hasPrint } from "../constants/book-copies.ts";
import { entryPatchError } from "../products/entry-fields.ts";
import { RPG_ATTRIBUTES } from "../constants/rpg-products.ts";
import { cardAttributeKeySchema } from "../schemas/card.schema.ts";

const catalog = [
  { id: "EOTE-core-fr", setCode: "EOTE", work: "eote-core", category: "Livre de base" },
  { id: "EOTE-core-en", setCode: "EOTE", work: "eote-core", category: "Livre de base" },
  { id: "AOR-core-en", setCode: "AOR", work: "aor-core", category: "Livre de base" },
  { id: "EOTE-dangerous-covenants", setCode: "EOTE", work: "dangerous-covenants", category: "Supplément" },
  { id: "dice", category: "Dés" },
];

describe("bookCompletion", () => {
  it("compte une fois un titre possédé en VF et en VO", () => {
    const result = bookCompletion(catalog, { "EOTE-core-fr": 1, "EOTE-core-en": 2 });
    assert.equal(result.titlesTotal, 4);
    assert.equal(result.titlesOwned, 1);
    assert.deepEqual(
      result.lines.find((line) => line.setCode === "EOTE"),
      { setCode: "EOTE", titlesOwned: 1, titlesTotal: 2 }
    );
  });

  it("tient un titre pour possédé dès qu'une de ses impressions l'est", () => {
    const result = bookCompletion(catalog, { "EOTE-core-en": 1 });
    assert.equal(result.coreOwned, 1);
    assert.equal(result.coreTotal, 2);
  });

  it("fait de chaque produit sans titre commun son propre titre, hors de toute ligne s'il n'en a pas", () => {
    const result = bookCompletion(catalog, { dice: 1 });
    assert.equal(result.titlesOwned, 1);
    assert.deepEqual(result.lines.map((line) => line.setCode), ["AOR", "EOTE"]);
    assert.equal(result.lines.reduce((sum, line) => sum + line.titlesTotal, 0), 3);
  });

  it("rend une gamme vide sans rien posséder", () => {
    assert.deepEqual(bookCompletion([], {}), {
      titlesOwned: 0,
      titlesTotal: 0,
      coreOwned: 0,
      coreTotal: 0,
      lines: [],
    });
  });
});

describe("productProfileOf", () => {
  it("range les jeux de rôle parmi les livres, tout le reste parmi les figurines", () => {
    assert.equal(productProfileOf("RolePlaying"), "books");
    assert.equal(productProfileOf("Miniatures"), "miniatures");
    assert.equal(productProfileOf(undefined), "miniatures");
  });
});

describe("hasPrint", () => {
  it("ne donne un état qu'à un exemplaire papier", () => {
    assert.equal(hasPrint("print"), true);
    assert.equal(hasPrint("printAndPdf"), true);
    assert.equal(hasPrint("pdf"), false);
    assert.equal(hasPrint(undefined), true);
  });
});

describe("entryPatchError", () => {
  it("keeps each copy to the fields of its world", () => {
    assert.ok(entryPatchError("books", "print", { paintState: "painted" }));
    assert.ok(entryPatchError("miniatures", undefined, { format: "pdf" }));
    assert.ok(entryPatchError("miniatures", undefined, { condition: "worn" }));
    assert.equal(entryPatchError("books", "print", { paintState: null }), null);
    assert.equal(entryPatchError("miniatures", undefined, { paintState: "painted" }), null);
  });

  it("refuses a condition on a PDF, stored or requested", () => {
    assert.ok(entryPatchError("books", "pdf", { condition: "worn" }));
    assert.ok(entryPatchError("books", "print", { format: "pdf", condition: "worn" }));
    assert.equal(entryPatchError("books", "pdf", { format: "print", condition: "worn" }), null);
    assert.equal(entryPatchError("books", undefined, { condition: "good" }), null);
  });
});

describe("RPG_ATTRIBUTES", () => {
  it("only uses keys a product attribute may carry", () => {
    // `lang` est réservé aux champs communs d'une carte : l'import l'aurait refusé.
    for (const key of Object.values(RPG_ATTRIBUTES)) {
      assert.ok(cardAttributeKeySchema.safeParse(key).success, key);
    }
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { variantDraft, variantProductId } from "@/lib/products/variants";

describe("variantDraft", () => {
  it("keeps the work and drops what belongs to one printing", () => {
    const draft = variantDraft({
      id: "ESOR202FR",
      name: "L'Anneau Unique – Livre de base",
      kind: "book",
      setCode: "OR",
      attributes: {
        work: "OR202",
        language: "FR",
        category: "Livre de base",
        pages: 240,
        ean: "8435407634275",
        sku: "ESOR202FR",
        releaseDate: "2022-11",
      },
    });

    assert.equal(draft.name, "L'Anneau Unique – Livre de base");
    assert.equal(draft.setCode, "OR");
    assert.equal(draft.baseNeedsWork, false);
    assert.deepEqual(draft.attributes, { work: "OR202", language: "FR", category: "Livre de base", pages: 240 });
  });

  it("uses the base id as the work when the base has none", () => {
    const draft = variantDraft({ id: "manuel", name: "Manuel", kind: "book", attributes: {} });
    assert.equal(draft.attributes.work, "manuel");
    assert.equal(draft.baseNeedsWork, true);
  });
});

describe("variantProductId", () => {
  it("suffixes the base id with the variant", () => {
    assert.equal(variantProductId("ESOR202FR", "Collector"), "ESOR202FR-collector");
    assert.equal(variantProductId("ESOR202FR", "Édition limitée"), "ESOR202FR-edition-limitee");
    assert.equal(variantProductId("ESOR202FR", ""), "");
  });
});

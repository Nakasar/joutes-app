import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { splitPrintings } from "@/lib/products/printings";

describe("splitPrintings", () => {
  const printings = [
    { id: "ESOR202FR-collector", lang: "FR", variant: "Collector" },
    { id: "FLF-TOR001", lang: "EN" },
    { id: "FLF-TOR001-collector", lang: "EN", variant: "Collector" },
    { id: "sans-langue" },
  ];

  it("puts the same language in versions and the others in translations", () => {
    const { versions, translations } = splitPrintings(printings, "fr");
    assert.deepEqual(versions.map((p) => p.id), ["ESOR202FR-collector", "sans-langue"]);
    assert.deepEqual(translations.map((p) => p.id), ["FLF-TOR001", "FLF-TOR001-collector"]);
  });

  it("keeps everything as versions when the product has no language", () => {
    assert.equal(splitPrintings(printings, undefined).translations.length, 0);
  });
});

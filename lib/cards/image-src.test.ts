import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardImageSrc } from "./image-src";

describe("cardImageSrc", () => {
  it("demande une image réduite au CDN des cartes Riftbound, sans perdre ses paramètres", () => {
    const url = new URL(cardImageSrc("https://cmsassets.rgpub.io/sanity/images/a/b/c-744x1039.png?accountingTag=RB", 600));
    assert.equal(url.searchParams.get("w"), "600");
    assert.equal(url.searchParams.get("fm"), "webp");
    assert.equal(url.searchParams.get("accountingTag"), "RB");
  });

  it("rend les autres adresses telles quelles", () => {
    for (const src of ["https://cards.scryfall.io/normal/front/e/8/x.jpg?178", "/local.png", ""]) {
      assert.equal(cardImageSrc(src, 600), src);
    }
  });
});

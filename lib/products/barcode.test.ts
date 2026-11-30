import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { barcodeLookupValues, JOUTES_HOSTS, normalizeBarcode, parseProductLink } from "@/lib/products/barcode";

describe("product barcodes", () => {
  describe("normalizeBarcode", () => {
    it("keeps an ISBN-13 and files it under isbn", () => {
      assert.deepEqual(normalizeBarcode("9782843440502"), { code: "9782843440502", attribute: "isbn" });
    });

    it("drops spaces and dashes", () => {
      assert.deepEqual(normalizeBarcode(" 978-2-84344-050-2 "), { code: "9782843440502", attribute: "isbn" });
    });

    it("files an EAN-13 that is not a book under ean", () => {
      assert.deepEqual(normalizeBarcode("8435407612341"), { code: "8435407612341", attribute: "ean" });
    });

    it("turns an ISBN-10 into the ISBN-13 printed under the bars", () => {
      assert.deepEqual(normalizeBarcode("2-84344-050-5"), { code: "9782843440502", attribute: "isbn" });
    });

    it("turns a UPC-A into its EAN-13", () => {
      assert.deepEqual(normalizeBarcode("036000291452"), { code: "0036000291452", attribute: "ean" });
    });

    it("accepts an EAN-8", () => {
      assert.deepEqual(normalizeBarcode("96385074"), { code: "96385074", attribute: "ean" });
    });

    it("refuses a wrong check digit", () => {
      assert.equal(normalizeBarcode("9782843440503"), null);
      assert.equal(normalizeBarcode("2843440504"), null);
    });

    it("refuses what is not a barcode", () => {
      assert.equal(normalizeBarcode(""), null);
      assert.equal(normalizeBarcode("12345"), null);
      assert.equal(normalizeBarcode("https://joutes.app"), null);
      assert.equal(normalizeBarcode("97828434405021"), null);
    });
  });

  describe("barcodeLookupValues", () => {
    it("also looks for a UPC stored without its leading zero", () => {
      assert.deepEqual(barcodeLookupValues({ code: "0036000291452", attribute: "ean" }), [
        "0036000291452",
        "036000291452",
      ]);
    });

    it("looks for an ISBN as is", () => {
      assert.deepEqual(barcodeLookupValues({ code: "9782843440502", attribute: "isbn" }), ["9782843440502"]);
    });
  });

  describe("parseProductLink", () => {
    it("reads a catalogue link, with or without locale", () => {
      assert.deepEqual(parseProductLink("https://www.joutes.app/fr/games/sw-rpg/products?product=core-fr", JOUTES_HOSTS), {
        gameSlug: "sw-rpg",
        productId: "core-fr",
      });
      assert.deepEqual(parseProductLink("https://joutes.app/collection/l5r/products?product=a%20b", JOUTES_HOSTS), {
        gameSlug: "l5r",
        productId: "a b",
      });
    });

    it("ignores other sites and other pages", () => {
      assert.equal(parseProductLink("https://edgestudio.fr/games/x/products?product=y", JOUTES_HOSTS), null);
      assert.equal(parseProductLink("https://joutes.app/fr/games/sw-rpg/products", JOUTES_HOSTS), null);
      assert.equal(parseProductLink("https://joutes.app/fr/events/1?product=y", JOUTES_HOSTS), null);
      assert.equal(parseProductLink("9782843440502", JOUTES_HOSTS), null);
      assert.equal(parseProductLink("https://joutes.app/games/%E0%A4%A/products?product=y", JOUTES_HOSTS), null);
    });
  });
});

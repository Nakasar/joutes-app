import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasSameNamePrintings, otherPrintingsFilter, sortPrintings } from "./other-printings";

/**
 * Autres impressions d'une carte publiées comme des cartes à part (SWU,
 * Riftbound). Exécution : `npm run test`.
 */

describe("hasSameNamePrintings", () => {
  it("ne vaut que pour les jeux où un nom désigne une seule carte", () => {
    assert.equal(hasSameNamePrintings("swu"), true);
    assert.equal(hasSameNamePrintings("riftbound"), true);
    assert.equal(hasSameNamePrintings("fab"), false);
    assert.equal(hasSameNamePrintings(undefined), false);
  });
});

describe("otherPrintingsFilter", () => {
  it("cherche le même nom, le même type et la même langue, sans la carte elle-même", () => {
    assert.deepEqual(
      otherPrintingsFilter({ id: "SHD-318", name: "Intercepteurs de Concord Dawn", type: "Unit", lang: "fr" }),
      { name: "Intercepteurs de Concord Dawn", id: { $ne: "SHD-318" }, type: "Unit", lang: "fr" }
    );
  });

  it("ne filtre pas sur ce que la carte ne renseigne pas", () => {
    assert.deepEqual(otherPrintingsFilter({ id: "X-1", name: "X" }), { name: "X", id: { $ne: "X-1" } });
  });
});

describe("sortPrintings", () => {
  it("range par extension puis par numéro lu comme un nombre", () => {
    const sorted = sortPrintings([
      { setCode: "SHD", collectorNumber: "318" },
      { setCode: "IC27", collectorNumber: "403" },
      { setCode: "SHD", collectorNumber: "42" },
      { setCode: "IC27", collectorNumber: "36" },
      { setCode: "OGN", collectorNumber: "066a" },
      { setCode: "OGN", collectorNumber: "066" },
    ]);
    assert.deepEqual(
      sorted.map((card) => `${card.setCode}-${card.collectorNumber}`),
      ["IC27-36", "IC27-403", "OGN-066", "OGN-066a", "SHD-42", "SHD-318"]
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchesOption } from "./searchable-options.ts";

describe("matchesOption", () => {
  const ash = { value: "ASH", label: "ASH", hint: "Ashes of the Empire" };

  it("retrouve une option par son code ou par son nom complet", () => {
    assert.equal(matchesOption(ash, "as"), true);
    assert.equal(matchesOption(ash, "empire"), true);
    assert.equal(matchesOption(ash, "mandalore"), false);
  });

  it("ignore la casse et les accents", () => {
    assert.equal(matchesOption({ value: "Évènement", label: "Évènement" }, "evene"), true);
  });

  it("garde tout quand la recherche est vide", () => {
    assert.equal(matchesOption(ash, "  "), true);
  });
});

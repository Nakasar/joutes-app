import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeSheet, describeWritable } from "./characters.ts";
import { OFFICIAL_TEMPLATES, officialBody } from "../sheets/templates/index.ts";
import { defaultValues } from "../sheets/compute.ts";

describe("fiches en texte pour le MCP", () => {
  const body = officialBody(OFFICIAL_TEMPLATES.find((template) => template.id === "official:dnd-2024")!, "fr");

  it("lit la fiche avec les valeurs calculées", () => {
    const values = { ...defaultValues(body), nom: "Liraël", for: 8, dex: 16, niveau: 5 };
    const text = describeSheet(body, { values, overrides: {}, extraFields: [] });
    assert.match(text, /Liraël/);
    assert.match(text, /Dextérité \(dex\) : 16 \(\+3\)/);
  });

  it("liste ce qu'on peut écrire, sans les champs calculés", () => {
    const text = describeWritable(body);
    assert.match(text, /- pv \(/);
    assert.doesNotMatch(text, /- maitrise \(/);
    assert.match(text, /Repos :/);
  });
});

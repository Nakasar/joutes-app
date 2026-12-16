import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TE_DEUM_DATA as data } from "./data.ts";
import { JOB_ATTRIBUTES, originCardSvg, portraitSvg, SCENE_KEYS, sceneSvg, vignetteSvg } from "./art.ts";

describe("illustrations de l'assistant Te Deum", () => {
  it("chaque parcours du livre a sa propre scène", () => {
    const paths = new Set(data.origins.flatMap((origin) => origin.paths.flat()));
    for (const path of paths) assert.ok(SCENE_KEYS.includes(path), `scène manquante : ${path}`);
  });

  it("chaque métier a un attribut sur le portrait", () => {
    for (const job of Object.keys(data.jobs)) assert.ok(JOB_ATTRIBUTES[job], `attribut manquant : ${job}`);
  });

  it("rend des SVG complets et décrits", () => {
    for (const key of SCENE_KEYS) {
      const svg = sceneSvg(key);
      assert.match(svg, /^<svg [^>]*role="img" aria-label="[^"]+"/);
      assert.ok(svg.endsWith("</svg>"));
      assert.doesNotMatch(svg, /NaN|undefined/);
    }
    for (const origin of data.origins) assert.match(originCardSvg(origin.id), new RegExp(`aria-label="Illustration de l'origine ${origin.name.replace(/[()]/g, "\\$&")}"`));
    for (const job of Object.keys(data.jobs))
      for (const sex of ["H", "F"] as const) assert.doesNotMatch(portraitSvg({ origin: data.origins[0].id, job, sex, look: { skin: 3, hair: 0, mark: 3 } }), /NaN|undefined/);
    for (let age = 0; age < 4; age++) assert.ok(vignetteSvg(age).startsWith("<svg"));
  });

  it("dessine la même scène à chaque fois", () => {
    assert.equal(sceneSvg("Collège"), sceneSvg("Collège"));
  });
});

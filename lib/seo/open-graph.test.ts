import assert from "node:assert/strict";
import { test } from "node:test";

import { ogImage } from "./open-graph.ts";

test("sans image, on ne touche pas à openGraph (l'image du dossier reste)", () => {
  assert.deepEqual(ogImage(undefined), {});
  assert.deepEqual(ogImage(null), {});
  assert.deepEqual(ogImage(""), {});
  assert.deepEqual(ogImage({ url: "" }), {});
});

test("avec une image, openGraph garde le nom du site et n'a ni titre ni description", () => {
  assert.deepEqual(ogImage("https://example.test/banner.png"), {
    openGraph: { siteName: "Joutes", type: "website", images: ["https://example.test/banner.png"] },
  });
});

test("le type article", () => {
  const openGraph = ogImage("https://example.test/a.png", { type: "article" }).openGraph as { type?: string } | undefined;
  assert.equal(openGraph?.type, "article");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { articleToResource, type LegacyArticle } from "./legacy-articles.ts";

const base: LegacyArticle = {
  _id: new ObjectId(),
  authorId: new ObjectId().toString(),
  kind: "article",
  visibility: "public",
  title: "Bien débuter à Riftbound",
  body: "# Titre\n\nTexte",
  publishedAt: "2026-10-01T10:00:00.000Z",
};

test("un article public devient un Guide public, tous droits réservés", () => {
  const doc = articleToResource(base, new Date())!;
  assert.equal(doc.kind, "guide");
  assert.equal(doc.visibility, "public");
  assert.equal(doc.license, "all-rights-reserved");
  assert.equal(doc.body, base.body);
  assert.deepEqual(doc.publishedAt, new Date(base.publishedAt));
  assert.ok(doc.rightsAttestedAt);
  assert.equal(doc.legacyContentId, base._id);
});

test("un brouillon reste privé, sans attestation", () => {
  const doc = articleToResource({ ...base, visibility: "private" }, new Date())!;
  assert.equal(doc.visibility, "private");
  assert.equal("rightsAttestedAt" in doc, false);
});

test("un auteur ou un jeu illisible n'est pas recopié", () => {
  assert.equal(articleToResource({ ...base, authorId: "abc" }, new Date()), null);
  const doc = articleToResource({ ...base, gameId: "riftbound" }, new Date())!;
  assert.equal("gameId" in doc, false);
});

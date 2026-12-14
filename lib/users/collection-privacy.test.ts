import { test } from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";

import { HIDE_COLLECTION_FIELD, hiddenCollectionFilter, isCollectionHidden, readsCollection } from "./collection-privacy.ts";

test("une collection n'est cachée que si le compte l'a demandé", () => {
  assert.equal(isCollectionHidden(null), false);
  assert.equal(isCollectionHidden({}), false);
  assert.equal(isCollectionHidden({ privacy: {} }), false);
  assert.equal(isCollectionHidden({ privacy: { hideCollection: "true" } }), false);
  assert.equal(isCollectionHidden({ privacy: { hideCollection: true } }), true);
});

test("le filtre ne garde que les identifiants valides et ne vise que les collections cachées", () => {
  const id = new ObjectId().toString();
  const filter = hiddenCollectionFilter([id, "pas-un-id"]);
  assert.deepEqual(
    (filter._id.$in as ObjectId[]).map((value) => value.toString()),
    [id],
  );
  assert.equal(filter[HIDE_COLLECTION_FIELD], true);
});

test("seuls les succès lus dans la collection personnelle sont cachés", () => {
  assert.equal(readsCollection({ metric: "collection.playset" }), true);
  assert.equal(readsCollection({ metric: "rpg.line" }), true);
  assert.equal(readsCollection({ metric: "products.painted" }), true);
  assert.equal(readsCollection({ metric: "rpg.scenarios" }), false);
  assert.equal(readsCollection({ metric: "decks.created" }), false);
  assert.equal(readsCollection({}), false);
});

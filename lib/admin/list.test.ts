import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { isListedAdmin, needsPasskey, parseAdminEmails } from "./list.ts";

describe("isListedAdmin", () => {
  it("lit une liste, sans tenir compte des espaces ni de la casse", () => {
    assert.deepEqual(parseAdminEmails(" A@x.test, b@x.test ,,"), ["a@x.test", "b@x.test"]);
    assert.equal(isListedAdmin("B@X.test", "a@x.test, b@x.test"), true);
  });

  it("ne reconnaît personne sans liste, ni une adresse vide", () => {
    assert.equal(isListedAdmin("a@x.test", undefined), false);
    assert.equal(isListedAdmin("", ""), false);
    assert.equal(isListedAdmin(undefined, "a@x.test"), false);
  });
});

describe("needsPasskey", () => {
  it("ne demande la clé que si elle est exigée et qu'il en existe une", () => {
    const base = { required: true, signedInWithPasskey: false, hasPasskey: true };
    assert.equal(needsPasskey(base), true);
    assert.equal(needsPasskey({ ...base, required: false }), false);
    assert.equal(needsPasskey({ ...base, signedInWithPasskey: true }), false);
    assert.equal(needsPasskey({ ...base, hasPasskey: false }), false);
  });
});

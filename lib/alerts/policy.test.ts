import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { AccessDenied } from "../errors/access-denied.ts";
import { incidentKey, isExpectedError, QUIET_MS, scrub, shouldNotify } from "./policy.ts";

describe("isExpectedError", () => {
  it("laisse passer les interruptions normales", () => {
    assert.equal(isExpectedError(Object.assign(new Error("x"), { digest: "NEXT_REDIRECT;replace;/" })), true);
    assert.equal(isExpectedError(Object.assign(new Error("x"), { name: "AbortError" })), true);
    assert.equal(isExpectedError(new Error("aborted")), true);
    assert.equal(isExpectedError(new AccessDenied()), true);
  });
  it("retient une vraie panne", () => {
    assert.equal(isExpectedError(new TypeError("Cannot read properties of undefined")), false);
    assert.equal(isExpectedError(Object.assign(new Error("x"), { digest: "123456" })), false);
  });
});

describe("scrub", () => {
  it("retire adresses, identifiants, jetons et mots de passe d'URL", () => {
    const text = scrub('dup key { email: "a.b@x.test" } 6b2999ff472d69381d9988d4 https://u:p@h.test/a?token=zz ' + "k".repeat(48));
    for (const secret of ["a.b@x.test", "6b2999ff", "u:p", "zz", "kkkk"]) assert.ok(!text.includes(secret), secret);
    assert.ok(text.includes("https://h.test/a"));
  });
});

describe("incidentKey", () => {
  it("réunit deux messages qui ne diffèrent que par un nombre", () => {
    assert.equal(incidentKey("page", "/a", "tour 1"), incidentKey("page", "/a", "tour 22"));
    assert.notEqual(incidentKey("page", "/a", "tour"), incidentKey("page", "/b", "tour"));
    assert.equal(incidentKey("cron", "prices", "x"), incidentKey("cron", "prices", "y"));
  });
});

describe("shouldNotify", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  it("attend le seuil, puis se tait six heures", () => {
    assert.equal(shouldNotify({ count: 4 }, 5, now), false);
    assert.equal(shouldNotify({ count: 5 }, 5, now), true);
    assert.equal(shouldNotify({ count: 9, notifiedAt: new Date(now.getTime() - QUIET_MS + 1) }, 5, now), false);
    assert.equal(shouldNotify({ count: 9, notifiedAt: new Date(now.getTime() - QUIET_MS) }, 5, now), true);
  });
});

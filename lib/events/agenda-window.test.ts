import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { visitorWindow } from "./agenda-window.ts";

describe("visitorWindow", () => {
  it("complète une borne seule", () => {
    assert.deepEqual(visitorWindow("2026-01-01T00:00:00.000Z"), { afterDate: "2026-01-01T00:00:00.000Z", beforeDate: "2026-03-04T00:00:00.000Z" });
    assert.deepEqual(visitorWindow(undefined, "2026-03-04T00:00:00.000Z"), { afterDate: "2026-01-01T00:00:00.000Z", beforeDate: "2026-03-04T00:00:00.000Z" });
  });
  it("garde une fenêtre courte et ramène une trop longue", () => {
    assert.equal(visitorWindow("2026-01-01T00:00:00.000Z", "2026-01-08T00:00:00.000Z")!.beforeDate, "2026-01-08T00:00:00.000Z");
    assert.equal(visitorWindow("2026-01-01T00:00:00.000Z", "2030-01-01T00:00:00.000Z")!.beforeDate, "2026-03-04T00:00:00.000Z");
  });
  it("sans borne, laisse le mois décider", () => assert.equal(visitorWindow(), null));
});

import { it } from "node:test";
import assert from "node:assert/strict";

import { batchOk } from "./cron-outcome.ts";

it("une tâche n'échoue que si tout a échoué", () => {
  assert.equal(batchOk({ done: 0, failed: 0 }), true);
  assert.equal(batchOk({ done: 3, failed: 2 }), true);
  assert.equal(batchOk({ done: 0, failed: 2 }), false);
});

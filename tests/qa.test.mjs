import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { it } from "node:test";

it("QA: always fails", () => assert.equal("what it gives", "what it should give"));

it("QA: fails once, then passes", () => {
  const seen = "/tmp/qa-flaky";
  if (existsSync(seen)) return;
  writeFileSync(seen, "");
  assert.fail("the first try");
});

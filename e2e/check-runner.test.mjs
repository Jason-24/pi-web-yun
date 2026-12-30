import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCheckRunner, inContext } from "./check-runner.mjs";

test("a failed scenario is reported once, its contexts close, and later failures also fail the suite", async t => {
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", () => {});
  const artifacts = mkdtempSync(join(tmpdir(), "pi-yun-checks-"));
  t.after(() => rmSync(artifacts, { recursive: true, force: true }));
  const summaryFile = join(artifacts, "summary.md");
  const contexts = new Set();
  const browser = { contexts: () => [...contexts], isConnected: () => true };
  const suite = createCheckRunner({ browser, artifacts, summaryFile });
  const results = () => JSON.parse(readFileSync(join(artifacts, "results.json"), "utf8"));
  let attempts = 0;
  await suite.run("setup", () => {
    attempts++;
    contexts.add({ close() { contexts.delete(this); } });
    throw new Error("fixture unavailable");
  });
  assert.equal(attempts, 1);
  assert.equal(contexts.size, 0);
  assert.match(results()[0].error, /fixture unavailable/);
  await suite.run("next", () => {});
  await suite.run("last", () => { throw new Error("assertion"); });
  assert.throws(() => suite.finish(), /Failed E2E scenarios: setup, last/);
  assert.deepEqual(results().map(row => row.status), ["failed", "passed", "failed"]);
  assert.match(readFileSync(summaryFile, "utf8"), /1\/3 E2E scenarios passed/);
});

test("a lost tab or a broken diagnostic cannot mask the failure or prevent tracing the other tabs", async t => {
  t.mock.method(console, "warn", () => {});
  const events = [];
  const context = {
    tracing: {
      start() { events.push("start"); },
      stop({ path }) { events.push(path); },
    },
    pages: () => [1, 2].map(index => ({
      viewportSize: () => ({ width: 390 }),
      screenshot({ path }) {
        if (index === 1) throw new Error("already closed");
        events.push(path);
      },
    })),
    close() { events.push("close"); },
  };
  const failure = new Error("original");
  await assert.rejects(inContext(context, "case", () => { throw failure; },
    () => { throw new Error("diagnostic"); }), error => error === failure);
  assert.deepEqual(events, ["start", join("case", "failure-390-2.png"), join("case", "trace.zip"), "close"]);
});

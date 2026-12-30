import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { mergeSetupModels, readManualModel, setupSelection, probeSelection, suggestProviderId, validProviderAddress } = await jiti.import("./model-setup.ts");

test("generated provider IDs use only the hostname and avoid existing providers", () => {
  const taken = new Set(["custom-relay-example", "custom-relay-example-2"]);
  assert.equal(suggestProviderId("https://api.relay.example:8443/v1?key=example", taken), "custom-relay-example-3");
  assert.equal(suggestProviderId("https://", taken), "");
  assert.equal(validProviderAddress("http://localhost:8080/v1"), true);
  for (const address of ["demo", "file:///tmp/file", "https://user:pass@host.example"]) {
    assert.equal(validProviderAddress(address), false);
  }
});

test("a manual model needs only an ID and keeps optional settings across edits", () => {
  assert.deepEqual(readManualModel({ id: " model ", contextWindow: "", maxTokens: " " }), {
    model: { id: "model" }, invalid: [],
  });
  const common = { id: "my-model", reasoning: true, input: ["text", "image"], compat: { stream: true } };
  const draft = { ...common, name: " Local ", contextWindow: "128000", maxTokens: "8192" };
  const { model, invalid } = readManualModel(draft);
  assert.deepEqual(invalid, []);
  assert.deepEqual(model, { ...common, name: "Local", contextWindow: 128000, maxTokens: 8192 });
  assert.deepEqual(readManualModel(model).model, model);
  assert.equal(draft.name, " Local ");
});

test("invalid token counts never silently truncate or overwrite a valid limit", () => {
  for (const count of ["0", "-1", "1.5", "1e3", "4K", "9007199254740992"]) {
    const result = readManualModel({ id: "m", contextWindow: "123", maxTokens: count });
    assert.deepEqual(result, { model: { id: "m", contextWindow: 123 }, invalid: ["maxTokens"] });
  }
  assert.deepEqual(readManualModel({ id: "m", contextWindow: 0, maxTokens: -1 }).invalid, ["contextWindow", "maxTokens"]);
});

test("manual entries are independently configured and selected catalog models are included once", () => {
  const catalog = [{ id: "a", name: "Catalog", contextWindow: 8000 }, { id: "b" }];
  const rows = [
    { key: 5, draft: { id: " c ", maxTokens: "8192", reasoning: true } },
    { key: 9, draft: { id: "a", name: "Manual" } },
    { key: 10, draft: { id: "" } },
  ];
  const { chosen, invalid } = setupSelection(catalog, new Set(["a", "b"]), rows, new Set());
  assert.equal(invalid, false);
  assert.deepEqual(chosen, [
    { id: "b" }, { id: "c", maxTokens: 8192, reasoning: true },
    { id: "a", name: "Manual", contextWindow: 8000 },
  ]);
  assert.equal(catalog[0].name, "Catalog");
});

test("manual validation associates duplicate IDs, missing IDs and invalid limits with the right row", () => {
  const drafts = [{ id: "one" }, { id: " one " }, { id: "saved" }, { id: "", name: "partial" }, { id: "last", maxTokens: "1K" }];
  const { rows, invalid } = setupSelection([], new Set(), drafts.map((draft, key) => ({ key, draft })), new Set(["saved"]));
  assert.equal(invalid, true);
  assert.deepEqual(rows.filter(row => row.duplicate).map(row => row.key), [1, 2]);
  assert.deepEqual(rows.filter(row => row.missing).map(row => row.key), [3]);
  assert.deepEqual(rows[4].parsed.invalid, ["maxTokens"]);
});

test("refresh keeps explicit edits and manual additions without duplicate model IDs", () => {
  const fetched = [{ id: "a", contextWindow: 64 }, { id: "b", reasoning: true }];
  const edited = new Map([["a", { id: "a", contextWindow: 128 }], ["manual", { id: "manual" }]]);
  assert.deepEqual(mergeSetupModels(fetched, edited), [
    { id: "a", contextWindow: 128 }, { id: "b", reasoning: true }, { id: "manual" },
  ]);
  assert.equal(fetched[0].contextWindow, 64);
});

test("a failed probe still allows subsequent models to be checked, without authorizing a batch save", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, request) => {
    assert.equal(path, "/api/models-config/test");
    const { model } = JSON.parse(request.body);
    calls.push(model.id);
    return Response.json(model.id === "one" ? { ok: false, error: "Unavailable" } : { ok: true, latencyMs: 5 });
  });
  const outcomes = [];
  const ok = await probeSelection("custom", {}, [{ id: "one" }, { id: "two" }], new AbortController().signal,
    (id, result) => outcomes.push([id, result.phase]));
  assert.equal(ok, false);
  assert.deepEqual(calls, ["one", "two"]);
  assert.deepEqual(outcomes, [["one", "error"], ["two", "success"]]);
});

test("abort ignores a late successful reply and prevents remaining probes", async t => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    controller.abort();
    return Response.json({ ok: true });
  });
  const ok = await probeSelection("custom", {}, [{ id: "one" }, { id: "two" }], controller.signal, () => assert.fail("late result"));
  assert.equal(ok, false);
  assert.equal(fetch.mock.callCount(), 1);
});

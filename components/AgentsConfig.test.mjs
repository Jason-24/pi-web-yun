import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { createJiti } from "jiti";

const source = await readFile(new URL("./AgentsConfig.tsx", import.meta.url), "utf8");
const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { editableProfile, profileModelBase } = await jiti.import("./agents-config-helpers.ts");

test("a dirty draft is confirmed before another profile replaces it", () => {
  assert.match(source, /if \(dirty\) setPendingNavigation/);
  assert.match(source, /<ConfigConfirmDialog/);
  assert.match(source, /requestNavigation\(\(\) => selectProfile\(profile\)\)/);
  assert.match(source, /onDirtyChange\?\.\(dirty\)/);
  assert.match(source, /sameSettingsDraft\(withSortedTools\(draft\), withSortedTools\(savedDraft\)\)/);
});

test("editor draft preserves named and empty selections independently of activation", () => {
  for (const skills of [["review", "audit"], []]) {
    const draft = editableProfile({ name: "reviewer", tools: [], loadSkills: false, skills });
    assert.equal(draft.loadSkills, false);
    assert.deepEqual(Array.from(draft.skills ?? ["LOST"]), skills);
    draft.skills.push("new");
    assert.notEqual(draft.skills.length, skills.length);
  }
  for (const extensions of [["codegraph"], []]) {
    const draft = editableProfile({ name: "reviewer", tools: [], loadExtensions: true, extensions });
    assert.deepEqual(Array.from(draft.extensions ?? ["LOST"]), extensions);
  }
});

test("draft backfills MCP as off and keeps an explicit choice", () => {
  assert.equal(editableProfile({ name: "legacy", tools: [], loadSkills: false, loadExtensions: false }).mcp, "off");
  for (const mcp of ["on", "off"]) {
    assert.equal(editableProfile({ name: "reviewer", tools: [], loadSkills: false, loadExtensions: false, mcp }).mcp, mcp);
  }
});

test("draft backfills code mode for legacy profiles and keeps an explicit choice", () => {
  // Profiles written before the setting existed have no value: code mode stays disabled.
  assert.equal(editableProfile({ name: "legacy", tools: [], loadSkills: false, loadExtensions: false }).codemode, "off");
  // An explicit choice survives the draft, so duplicating a profile keeps it too.
  for (const codemode of ["on", "off", "inherit"]) {
    const draft = editableProfile({ name: "reviewer", tools: [], loadSkills: false, loadExtensions: false, codemode });
    assert.equal(draft.codemode, codemode);
  }
});

test("a profile model's pi :level suffix names its base model; a listed colon id matches whole", () => {
  const base = profileModelBase;
  const listed = new Set(["openai/gpt-5", "ollama/qwen3:8b", "local/tuned:high"]);
  const isListed = (reference) => listed.has(reference);
  assert.equal(base("openai/gpt-5:high", isListed), "openai/gpt-5");
  assert.equal(base("openai/gpt-5", isListed), "openai/gpt-5");
  assert.equal(base("ollama/qwen3:8b", isListed), "ollama/qwen3:8b");
  assert.equal(base("local/tuned:high", isListed), "local/tuned:high");
  assert.equal(base("openai/gpt-5:turbo", isListed), "openai/gpt-5:turbo");
  assert.equal(base("openai/gpt-5:", isListed), "openai/gpt-5:");
});

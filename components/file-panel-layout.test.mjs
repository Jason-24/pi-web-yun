import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { restoreFilePanelLayout: restore, serializeFilePanelLayout: save } = await jiti.import("./file-panel-layout.ts");

test("reload keeps ordered local files, active file and reading layout in the same cwd", () => {
  const cwd = "D:\\project";
  const ids = ["tool:changes", "file:D:/project/src/a.ts", "tool:files", "file:D:/project/说明.md"];
  const raw = save(cwd, [...ids, "file:D:/other/b.ts", "agent:side"], ids[1], true, true, "conversation");
  assert.doesNotMatch(raw, /other|agent:side/);
  assert.equal(restore(raw, "D:\\other"), null);
  const layout = restore(raw, cwd);
  assert.deepEqual(layout.tabs.map(tab => tab.id), ids);
  assert.equal(layout.tabs[1].label, "a.ts");
  assert.equal(layout.activeId, ids[1]);
  assert.equal(layout.open, true);
  assert.equal(layout.treeCollapsed, true);
  assert.equal(layout.expandedPane, "conversation");
});

test("closed panels stay closed and background files leave the active terminal alone", () => {
  const id = "file:/project/a.ts";
  const closed = restore(save("/project", [id], id, false, false, null), "/project");
  assert.equal(closed.open, false);
  assert.equal(closed.activeId, id);
  const background = restore(save("/project", [id, "term:1"], "term:1", true, false, null), "/project");
  assert.equal(background.activeId, null);
  assert.equal(background.open, false);
  assert.equal(save("/project", ["term:1"], "term:1", true, false, null), null);
});

test("invalid storage, traversal and stale active ids cannot open a file", () => {
  assert.equal(restore("{", "/p"), null);
  const ids = ["file:/p-more/a", "file:/p/../a", null, "file:/p/b", "file:/p/b", "extension:test"];
  const restored = restore(JSON.stringify({ cwd: "/p", ids, activeId: ids[0], open: true, expandedPane: 1 }), "/p");
  assert.deepEqual(restored.tabs.map(tab => tab.id), ["file:/p/b"]);
  assert.equal(restored.open, false);
  assert.equal(restored.expandedPane, null);
});

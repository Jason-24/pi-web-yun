import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const source = await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8");
const { sessionRowTitle } = await jiti.import("./SessionTree.tsx");

test("the workspace header names the chat even when the sidebar is hidden", async () => {
  const css = await readFile(new URL("../app/workspace-pages.css", import.meta.url), "utf8");
  assert.match(source, /selectedSession && currentView !== "home" && <strong dir="auto" title=\{sessionRowTitle\(selectedSession\)\}>\{sessionRowTitle\(selectedSession\)\}<\/strong>/);
  assert.match(css, /\.workspace-location \{[^}]*flex: 1; min-width: 0;/);
  assert.match(css, /\.workspace-location > strong \{[^}]*overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/);
});

test("a long title is the row's own cut, and an emoji is never left in half", () => {
  const session = (over) => ({
    path: "/s.jsonl", id: "abcdefghijklmnop", cwd: "/w", created: "", modified: "",
    messageCount: 1, firstMessage: "", ...over,
  });
  assert.equal(sessionRowTitle(session({ name: "Named" })), "Named");
  assert.equal(sessionRowTitle(session({ firstMessage: "y".repeat(80) })), "y".repeat(50));
  // The cut is by code points, so the emoji at the boundary stays whole (50 points).
  const emojiTitle = sessionRowTitle(session({ firstMessage: `${"a".repeat(49)}\u{1F680} and the rest` }));
  assert.equal(emojiTitle, `${"a".repeat(49)}\u{1F680}`);
  assert.equal(emojiTitle.isWellFormed(), true);
});

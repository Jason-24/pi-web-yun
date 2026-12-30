import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { countFaviconUnread, faviconBadgeKey, getFaviconBadge } = await jiti.import("./favicon-badge.ts");

test("the favicon and its key reflect the total, with awaiting input taking priority", () => {
  for (const [counts, expected, key] of [
    [{ awaiting: 0, unread: 0 }, null, "none"],
    [{ awaiting: 0, unread: 3 }, { kind: "unread", count: 3 }, "unread:3"],
    [{ awaiting: 1, unread: 2 }, { kind: "awaiting", count: 3 }, "awaiting:3"],
  ]) {
    const badge = getFaviconBadge(counts);
    assert.deepEqual(badge, expected, key);
    assert.equal(faviconBadgeKey(badge), key);
  }
});

test("count caps at 99 and ignores junk input", () => {
  assert.deepEqual(getFaviconBadge({ awaiting: 0, unread: 500 }), { kind: "unread", count: 99 });
  assert.equal(getFaviconBadge({ awaiting: -2, unread: NaN }), null);
});

test("hidden finishes count once and never twice (#1484)", () => {
  assert.equal(countFaviconUnread(new Set(["a"])), 1);
  assert.equal(countFaviconUnread(new Set(["a"]), new Set()), 1);
  assert.equal(countFaviconUnread(new Set(["a"]), new Set(["b"])), 2);
  assert.equal(countFaviconUnread(new Set(["a"]), new Set(["a"])), 1);
  assert.equal(countFaviconUnread(new Set(), new Set(["a", "b"])), 2);
});

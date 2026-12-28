import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { buildQuotedSelection, isQuoteKey, quotePopoverPosition, quoteSeparator } = await createJiti(import.meta.url).import("./quoted-selection.ts");

test("selected message text becomes a markdown quote and a blank line", () => {
  assert.equal(
    buildQuotedSelection(" first line\nsecond line "),
    "> first line\n> second line\n\n",
  );
});

test("text from a file is headed by the file's path", () => {
  assert.equal(buildQuotedSelection("step one", "docs/plan.md"), "docs/plan.md:\n\n> step one\n\n");
  assert.equal(
    buildQuotedSelection("    first()\r\n        second()\r\n", "docs/示例.md"),
    "docs/示例.md:\n\n>     first()\n>         second()\n\n",
  );
});

test("the quote toolbar clears the last line and stays within the visible viewport", () => {
  const viewport = { top: 60, left: 20, width: 360, height: 400 };
  const toolbar = { width: 180, height: 42 };
  const position = (top, bottom, centerX) => quotePopoverPosition({ top, bottom, centerX }, toolbar, viewport);
  assert.deepEqual(position(100, 140, 170), { top: 148, left: 80 });
  assert.deepEqual(position(420, 450, 370), { top: 370, left: 192 });
  assert.deepEqual(position(10, 500, 30), { top: 410, left: 28 });
});

test("a quote inserted into a draft starts a paragraph of its own", () => {
  assert.equal(quoteSeparator(""), "");
  assert.equal(quoteSeparator("  "), "");
  assert.equal(quoteSeparator("> first\n\nreply\n\n"), "");
  assert.equal(quoteSeparator("> first\n\nreply\n"), "\n");
  assert.equal(quoteSeparator("> first\n\nreply"), "\n\n");
});

test("Q alone quotes, outside any field", () => {
  const page = { closest: () => null };
  const field = { closest: (selector) => (selector.includes("textarea") ? {} : null) };
  const key = (overrides) => ({ key: "q", ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: page, ...overrides });
  assert.equal(isQuoteKey(key({})), true);
  assert.equal(isQuoteKey(key({ key: "Q" })), true, "Shift or Caps Lock still quotes");
  assert.equal(isQuoteKey(key({ target: null })), true);
  assert.equal(isQuoteKey(key({ key: "w" })), false);
  assert.equal(isQuoteKey(key({ metaKey: true })), false, "Cmd+Q stays the browser's");
  assert.equal(isQuoteKey(key({ ctrlKey: true })), false);
  assert.equal(isQuoteKey(key({ altKey: true })), false);
  assert.equal(isQuoteKey(key({ repeat: true })), false, "a held key quotes once");
  assert.equal(isQuoteKey(key({ target: field })), false, "typing q in a field stays typing");
});

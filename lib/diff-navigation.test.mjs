import assert from "node:assert/strict";
import test from "node:test";
import { getChangedFileNavigation } from "./diff-navigation.ts";

const FILES = [
  { filePath: "/repo/a.ts" },
  { filePath: "/repo/b.ts" },
  { filePath: "/repo/c.ts" },
];

test("returns prev, next, and 0-based index for a changed file in a multi-file diff set", () => {
  assert.deepEqual(getChangedFileNavigation(FILES, "/repo/a.ts"), {
    index: 0,
    total: 3,
    prev: null,
    next: "/repo/b.ts",
  });
  assert.deepEqual(getChangedFileNavigation(FILES, "/repo/b.ts"), {
    index: 1,
    total: 3,
    prev: "/repo/a.ts",
    next: "/repo/c.ts",
  });
  assert.deepEqual(getChangedFileNavigation(FILES, "/repo/c.ts"), {
    index: 2,
    total: 3,
    prev: "/repo/b.ts",
    next: null,
  });
});

test("matches Windows and POSIX path separators consistently", () => {
  const winFiles = [
    { filePath: "D:\\repo\\src\\a.ts" },
    { filePath: "D:\\repo\\src\\b.ts" },
  ];
  assert.deepEqual(getChangedFileNavigation(winFiles, "D:/repo/src/b.ts"), {
    index: 1,
    total: 2,
    prev: "D:\\repo\\src\\a.ts",
    next: null,
  });
});

test("returns null when fewer than two files changed or the current file is not in the list", () => {
  assert.equal(getChangedFileNavigation([], "/repo/a.ts"), null);
  assert.equal(getChangedFileNavigation([{ filePath: "/repo/a.ts" }], "/repo/a.ts"), null);
  assert.equal(getChangedFileNavigation(FILES, "/repo/other.ts"), null);
});

import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { shouldUseVisualViewportHeight } = await jiti.import("./useViewportHeight.ts");

const focused = { hasFocusedEditable: true, innerHeight: 844, viewportHeight: 510, viewportScale: 1 };

for (const [name, change, expected] of [
  ["uses the visual viewport for a focused editor when the keyboard shrinks it", {}, true],
  ["does not keep the keyboard height after the visual viewport restores", { viewportHeight: 844 }, false],
  ["restores the dynamic height as soon as the editor loses focus", { hasFocusedEditable: false }, false],
  ["does not mistake pinch zoom for an open keyboard", { viewportHeight: 422, viewportScale: 2 }, false],
  // iOS can auto-zoom when a small editable takes focus.
  ["detects the keyboard while the page is zoomed", { viewportHeight: 350, viewportScale: 1.3 }, true],
  ["ignores the Safari toolbar shift while an editor is focused", { viewportHeight: 806 }, false],
  ["falls back to an unscaled comparison for a missing scale", { viewportScale: 0 }, true],
]) {
  test(name, () => {
    assert.equal(shouldUseVisualViewportHeight({ ...focused, ...change }), expected);
  });
}

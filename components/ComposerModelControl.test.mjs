import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { getReasoningSteps, compactReasoningSteps } = await jiti.import("./ComposerModelControl.tsx");

test("reasoning steps keep canonical order and honor sparse model capabilities", () => {
  assert.deepEqual(getReasoningSteps(["high", "off", "low", "max", "unsupported"]), ["off", "low", "high", "max"]);
  assert.deepEqual(getReasoningSteps(["off"]), ["off"]);
  assert.deepEqual(getReasoningSteps([]), []);
  assert.deepEqual(getReasoningSteps(["high"]), ["high"]);
});

test("provider-disabled levels stay out of the choices without discarding renamed levels", () => {
  assert.deepEqual(getReasoningSteps(["low", "medium", "high", "xhigh"], { medium: null, high: "turbo" }), ["low", "high", "xhigh"]);
  assert.deepEqual(getReasoningSteps(null, { minimal: null, max: null }), ["off", "low", "medium", "high", "xhigh"]);
  assert.deepEqual(getReasoningSteps(["off", "high"], { off: null }), ["high"]);
});

test("four quick choices preserve the current level and never invent missing provider levels", () => {
  const all = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
  assert.deepEqual(compactReasoningSteps(all, "high"), ["off", "low", "high", "max"]);
  for (let mask = 0; mask < 1 << all.length; mask++) {
    const steps = all.filter((_, i) => mask & (1 << i));
    for (const current of [null, ...steps]) {
      const compact = compactReasoningSteps(steps, current);
      assert.equal(compact.length, Math.min(steps.length, 4));
      assert.deepEqual(compact, steps.filter(level => compact.includes(level)));
      if (current) assert.ok(compact.includes(current));
      if (steps.includes("off")) assert.ok(compact.includes("off"));
    }
  }
});

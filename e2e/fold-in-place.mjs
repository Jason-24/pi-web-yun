import assert from "node:assert/strict";

/**
 * A long open block folds from the middle of it: its button stays on screen, and
 * folding leaves it where it was clicked (#2248). `button` belongs to an open
 * `block` (its closest ancestor by that selector) taller than the transcript,
 * inside open Process details unless `inDetails` is false; `what` names it in the output.
 */
export async function checkFoldsFromAnywhere(page, button, { block, what, inDetails = true }) {
  const read = () => button.evaluate((element) => {
    const container = element.closest(".scrollbar-subtle");
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return {
      top: Math.round(rect.top - container.getBoundingClientRect().top),
      reachable: element.contains(hit),
    };
  });
  await button.evaluate(async (element, selector) => {
    const container = element.closest(".scrollbar-subtle");
    const box = element.closest(selector);
    // PI-YUN animates both the process group and the tool body. Measure the
    // expanded card once its enclosing disclosures have reached full height.
    const disclosures = [...container.querySelectorAll(".ui-disclosure")];
    await Promise.all(disclosures.filter((el) => el.contains(box) || box.contains(el))
      .flatMap((el) => el.getAnimations().map((animation) => animation.finished.catch(() => {}))));
    if (box.offsetHeight < container.clientHeight + 200) throw new Error("The block must be taller than the transcript");
    container.scrollTop += box.getBoundingClientRect().top - container.getBoundingClientRect().top + 200;
  }, block);
  // A notice (this session's model is gone) covers part of the top for a few seconds, and
  // Playwright would scroll the button from under it before clicking its middle.
  const handle = await button.elementHandle();
  try {
    await page.waitForFunction((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }, handle, { timeout: 15_000 });
  } finally {
    await handle.dispose();
  }
  const open = await read();
  const edge = inDetails ? 24 : 0;
  assert.ok(open.top >= edge && open.top < edge + 16, `The button of ${what} must stick ${inDetails ? "under the Process details header" : "at the top"}, got ${open.top}px`);
  assert.ok(open.reachable, `Nothing may cover the stuck button of ${what}`);
  await button.click();
  assert.equal(await button.getAttribute("aria-expanded"), "false");
  const folded = await read();
  assert.ok(Math.abs(folded.top - open.top) <= 1, `Folding ${what} moved its button from ${open.top}px to ${folded.top}px`);
  console.log(`PASS: ${what} folds from the middle of it, in place`);
}

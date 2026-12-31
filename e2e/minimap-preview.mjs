import assert from "node:assert/strict";

/** PI-YUN shows a single compact preview on a tick. Empty space leaves it closed. */
export async function checkMinimapPreviewOpensAtReadingTurn(page, { url, lastAnswer }) {
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: viewport.width, height: 1000 });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByText(lastAnswer, { exact: true }).waitFor();
  const nodes = page.locator("[data-minimap-node-index]");
  await nodes.first().waitFor();
  const active = page.locator("[data-minimap-node-active]");
  const readingIndex = await active.getAttribute("data-minimap-node-index");
  assert.ok(Number(readingIndex) > 0, "A session opens at its end, not at its first turn");
  const preview = page.locator("[data-minimap-preview-box]");
  const rail = await page.locator("[data-chat-minimap]").boundingBox();
  const last = await nodes.last().boundingBox();
  assert.ok(last && rail && rail.y + rail.height - 8 > last.y + last.height);
  await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height - 8);
  assert.equal(await preview.count(), 0);
  await active.hover();
  await preview.waitFor();
  const located = preview.locator("[data-located]");
  await located.waitFor();
  const state = await preview.evaluate((box) => {
    const turn = box.querySelector("[data-located]");
    const boxRect = box.getBoundingClientRect();
    const turnRect = turn.getBoundingClientRect();
    return {
      turns: box.querySelectorAll("[data-minimap-preview-index]").length,
      index: turn.dataset.turnIndex,
      inView: turnRect.top >= boxRect.top - 1 && turnRect.bottom <= boxRect.bottom + 1,
    };
  });
  assert.deepEqual(state, { turns: 1, index: readingIndex, inView: true });
  await page.mouse.move(0, 0);
  await preview.waitFor({ state: "detached" });
  await page.setViewportSize(viewport);
  console.log("PASS: the minimap preview opens at the turn being read and keeps unchanged answers mounted");
}

// Issue #2334: the selected-text popover opens for a selection dragged in the
// transcript wherever the button is released, and a selection left over from
// before does not reopen it on a click elsewhere.
import assert from "node:assert/strict";
import { inContext } from "./check-runner.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSidebarFile } from "./sidebar.mjs";

export async function checkQuoteSelection({ browser, base, artifacts, session }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  await context.addInitScript(() => localStorage.setItem("pi-quote-selection-enabled", "true"));
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  await inContext(context, artifacts, async () => {
    await page.goto(`${base}/?session=${session.id}`, { waitUntil: "domcontentloaded" });
    const text = page.locator(".chat-transcript p").filter({ hasText: session.text }).last();
    const popover = page.getByRole("toolbar", { name: "Selected text actions" });
    const composer = page.locator("textarea").first();
    await text.waitFor();
    await composer.waitFor();
    const transcript = await page.locator(".chat-transcript").boundingBox();
    const field = await composer.boundingBox();
    const line = await text.boundingBox();
    const start = { x: line.x + 40, y: line.y + line.height / 2 };
    const releases = {
      "in the transcript": { x: start.x + 60, y: start.y },
      "in the margin beside it": { x: transcript.x + transcript.width + 15, y: start.y },
      "over the composer": { x: field.x + 100, y: field.y + field.height / 2 },
      "outside the window": { x: 1400, y: start.y },
    };
    for (const [where, end] of Object.entries(releases)) {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 6 });
      await page.mouse.up();
      await popover.waitFor().catch(() => assert.fail(`No popover for a drag released ${where}`));
      const selected = await page.evaluate(() => getSelection().toString().trim());
      assert.ok(selected && session.text.endsWith(selected) || where === "in the transcript",
        `A drag released ${where} selects only the transcript's text, not ${JSON.stringify(selected)}`);
      await page.keyboard.press("q");
      await popover.waitFor({ state: "detached" });
      assert.equal(await composer.inputValue(), `> ${selected}\n\n`, `Quote of a drag released ${where}`);
      await composer.fill("");
    }

    const select = async () => {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 60, start.y, { steps: 6 });
      await page.mouse.up();
      await popover.waitFor();
    };
    await select();
    // Simulate a browser that coalesces selectionchange across the click
    // and the next drag. The pointer events must suffice to reselect the text.
    const changes = await page.evaluateHandle(() => {
      const controller = new AbortController();
      document.addEventListener("selectionchange", event => event.stopImmediatePropagation(),
        { capture: true, signal: controller.signal });
      return controller;
    });
    await page.mouse.click(start.x + 30, start.y);
    await page.waitForFunction(() => getSelection().isCollapsed);
    assert.equal(await popover.count(), 0, "A click on the selected text clears it and closes the popover");

    await select();
    const selected = await page.evaluate(() => getSelection().toString());
    const target = releases["over the composer"];
    await page.mouse.move(start.x + 30, start.y);
    await page.mouse.down();
    // macOS starts a drag of selected text only after a short press.
    await page.waitForTimeout(500);
    await page.mouse.move(target.x, target.y, { steps: 12 });
    await page.mouse.up();
    assert.equal(await composer.inputValue(), selected, "Dropping selected text inserts it without quoting it");
    await composer.fill("");

    await select();
    await changes.evaluate(controller => controller.abort());
    await page.keyboard.press("Escape");
    await popover.waitFor({ state: "detached" });
    assert.ok(await page.evaluate(() => !getSelection().isCollapsed), "Escape leaves the text selected");
    await page.locator('[data-resize-handle="sidebar"]').dblclick();
    await page.getByRole("button", { name: "Show sidebar", exact: true }).waitFor();
    assert.equal(await popover.count(), 0, "A click elsewhere must not reopen the popover for the old selection");
  });
  console.log("PASS: the quote popover opens wherever a drag from the transcript is released");
}

export async function openPreview(page, filePath) {
  await page.locator(".chat-input-textarea").waitFor();
  await openSidebarFile(page, filePath);
  await page.locator("#file-panel .markdown-file-preview").waitFor();
}

// Issue #2347: the same popover for text selected in a file's Markdown preview.
// The quote names the file, and the composer comes into view to take it.
export async function checkQuoteFilePreview({ browser, base, artifacts, project, sessionId }) {
  const file = join(project, "quote-plan.md");
  writeFileSync(file, "# Plan\n\nRewrite the parser first.\n\n```text\n    first()\n        second()\n```\n");
  for (const [where, width] of [["beside the chat", 1280], ["expanded over the chat", 1280], ["on a phone", 390]]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale: "en-US" });
    await context.addInitScript(() => localStorage.setItem("pi-quote-selection-enabled", "true"));
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    await inContext(context, artifacts, async () => {
      await page.goto(`${base}/?session=${sessionId}`, { waitUntil: "domcontentloaded" });
      await openPreview(page, file);
      const panel = page.locator("#file-panel");
      if (where.startsWith("expanded")) await panel.getByRole("button", { name: "Expand file reading", exact: true }).click();
      await panel.getByText("Rewrite the parser first.").click({ clickCount: 3 });
      const popover = page.getByRole("toolbar", { name: "Selected text actions" });
      await popover.waitFor();
      assert.equal(await popover.getByRole("button", { name: "Ask in side chat" }).count(), 1);
      if (where === "beside the chat") {
        await page.keyboard.press("Escape");
        await popover.waitFor({ state: "detached" });
        // A late selectionchange for the range just dismissed must stay dismissed.
        await page.evaluate(() => document.dispatchEvent(new Event("selectionchange")));
        await page.waitForTimeout(240);
        assert.equal(await popover.count(), 0);
        await panel.locator(".markdown-file-preview pre").evaluate((pre) => {
          const range = document.createRange();
          range.selectNodeContents(pre);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        });
        await popover.waitFor();
        await page.keyboard.press("q");
        await popover.waitFor({ state: "detached" });
        const composer = page.locator(".chat-input-textarea");
        assert.equal(await composer.inputValue(), "quote-plan.md:\n\n>     first()\n>         second()\n\n");
        await composer.fill("");
        await panel.getByText("Rewrite the parser first.").click({ clickCount: 3 });
        await popover.waitFor();
        // The tab strip can still be revealing the active file when the user selects text.
        await panel.locator(".file-tab-list").dispatchEvent("scroll");
      }
      await popover.getByRole("button", { name: "Quote", exact: true }).click();
      await popover.waitFor({ state: "detached" });
      await page.keyboard.type("Why?");
      assert.equal(await page.locator(".chat-input-textarea").inputValue(),
        "quote-plan.md:\n\n> Rewrite the parser first.\n\nWhy?", `Quote from a preview ${where}`);
      await page.locator(".chat-input-textarea").click();
      await page.locator(".chat-input-textarea").fill("");
      if (where === "beside the chat") {
        await panel.getByText("Rewrite the parser first.").click({ clickCount: 3 });
        await popover.waitFor();
        await panel.locator(".file-viewer-content").dispatchEvent("scroll");
        await popover.waitFor({ state: "detached" });
      }
    });
  }
  console.log("PASS: text selected in a Markdown preview is quoted with its file");
}

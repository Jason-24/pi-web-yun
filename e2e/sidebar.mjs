import assert from "node:assert/strict";
import { inContext } from "./check-runner.mjs";

/*
 * Desktop files live in the right dock. Below 1200px the inline explorer uses
 * the below or tab preference; phones show one tab at a time. The explorer
 * keeps the same panel id in every placement.
 */

/** Opens the desktop directory, the Files tab, or the inline files section. */
export async function showRightPanel(page) {
  const panel = page.locator("#file-panel");
  const conversationFocused = await page.locator(".workspace-main.is-conversation-focused").count() > 0;
  if (!conversationFocused && await panel.getAttribute("class").then(value => value.includes("right-panel-open"))) return;
  await page.locator(".panel-tab-switcher").first().click();
  const menu = page.getByRole("menu").filter({ has: page.locator('[role="menuitemradio"]') });
  if (await menu.isVisible()) {
    const selected = menu.getByRole("menuitemradio", { checked: true });
    if (await selected.count()) await selected.click();
    else await menu.getByRole("menuitem").last().click();
  }
  await page.locator("#file-panel.right-panel-open").waitFor();
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation instanceof CSSTransition).map(animation => animation.finished.catch(() => {}))));
}

export async function openSidebarFile(page, filePath) {
  const showSidebar = page.getByRole("button", { name: "Show sidebar", exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  await showSidebarFiles(page);
  // File titles normalize Windows separators to forward slashes.
  await page.getByTitle(filePath.replace(/\\/g, "/"), { exact: true }).click();
}

export async function showSidebarFiles(page) {
  if (page.viewportSize().width >= 1200) {
    await showRightPanel(page);
    const panel = page.locator("#file-panel");
    const restore = panel.locator('.file-tree-toggle[aria-expanded="false"]');
    const inLauncher = await panel.locator(".panel-tool-launcher").isVisible();
    if (inLauncher || (!await panel.locator("#workbench-file-tree").isVisible() && !await restore.isVisible())) {
      if (!inLauncher) await panel.locator(".file-tab-add").click();
      await panel.locator('[data-panel-tool="files"]').click();
    }
    await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation instanceof CSSTransition).map(animation => animation.finished.catch(() => {}))));
    if (await restore.isVisible()) await restore.click();
    await page.waitForFunction(() => document.querySelector("#workbench-file-tree")?.getBoundingClientRect().width > 100);
    await page.locator("#workbench-file-tree #session-sidebar-panel-files").waitFor();
    return;
  }
  const files = page.locator("#session-sidebar-panel-files");
  const tab = page.getByRole("tab", { name: "Files", exact: true });
  const toggle = files.locator(".sidebar-files-section-toggle");
  await tab.or(toggle).first().waitFor();
  if (await tab.count()) {
    if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
  } else if (await toggle.getAttribute("aria-expanded") !== "true") {
    await toggle.click();
  }
  await files.locator(".sidebar-files-body").waitFor({ state: "visible" });
}

/** Shows the session rows: the Sessions tab, or nothing to do below the files. */
export async function showSidebarSessions(page) {
  const tab = page.getByRole("tab", { name: "Sessions", exact: true });
  await tab.or(page.locator(".sidebar-brand")).first().waitFor();
  if (await tab.count() && await tab.getAttribute("aria-selected") !== "true") await tab.click();
  await page.locator("#session-sidebar-panel-sessions").waitFor({ state: "visible" });
}

/** A resize sets the starting size for fresh tabs, not for a reload of another tab (#2111). */
export async function checkPanelSizes({ browser, base, artifacts, project }) {
  // Below the dock breakpoint, opening a file leaves the explorer under
  // Sessions. All three resize handles are then available at once.
  const context = await browser.newContext({ viewport: { width: 1199, height: 800 }, locale: "en-US" });
  const handle = (page, name) => page.locator(`[data-resize-handle="${name}"]`);
  const sizes = (page) => Promise.all(["sidebar-files", "sidebar", "right-panel"].map(
    (name) => handle(page, name).getAttribute("aria-valuenow"),
  ));
  // The session list comes only once the panel is open: its arrival must not close it.
  let listGate;
  await context.route(/\/api\/sessions(\?|$)/, async (route) => {
    await listGate;
    await route.continue();
  });
  const load = async (page) => {
    let opened;
    listGate = new Promise((resolve) => { opened = resolve; });
    if (page) await page.reload({ waitUntil: "domcontentloaded" });
    else {
      page = await context.newPage();
      await page.goto(`${base}/?cwd=${encodeURIComponent(project)}`, { waitUntil: "domcontentloaded" });
    }
    await page.locator(".new-session-hero").waitFor();
    await showSidebarFiles(page);
    // On reload the restored editor tab has the same title as the file row.
    const files = page.locator("#session-sidebar-panel-files");
    await files.getByTitle(`${project.replace(/\\/g, "/")}/preview.css`, { exact: true }).click();
    await page.locator("#file-panel.right-panel-open").waitFor();
    opened();
    await page.locator("a.session-tree-main").first().waitFor();
    return page;
  };
  await inContext(context, artifacts, async () => {
    const a = await load();
    const b = await load();
    const initial = await sizes(b);
    await handle(a, "sidebar-files").press("ArrowUp");
    // The two widths can already fill the available space at this viewport.
    await handle(a, "sidebar").press("ArrowLeft");
    await handle(a, "right-panel").press("ArrowRight");
    const resized = await sizes(a);
    resized.forEach((size, i) => assert.notEqual(size, initial[i]));
    await load(b);
    assert.deepEqual(await sizes(b), initial, "even an untouched tab keeps its sizes on reload");
    const fresh = await load();
    assert.deepEqual(await sizes(fresh), resized, "a fresh tab inherits the last explicit sizes");
    await handle(b, "sidebar-files").press("Enter");
    await load(a);
    assert.deepEqual(await sizes(a), resized, "a reset in another tab does not undo the resize");
  });
}

/**
 * Tab and Shift+Tab go through a row's buttons, which show only on hover or
 * keyboard focus: a project header's "+" and ⋯, a session row's archive and
 * ⋯. A file's are no Tab stops (an open folder has hundreds), though its menu
 * gives focus back to ⋯. A mouse click leaves none of them showing.
 */
export async function checkRowButtonFocus({ browser, base, artifacts, session }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  await inContext(context, artifacts, async () => {
    const page = await context.newPage();
    await page.goto(`${base}/?session=${session}`, { waitUntil: "domcontentloaded" });
    await page.locator(".session-tree-session.is-selected").waitFor();
    await showSidebarFiles(page);
    await page.locator(".file-tree-row .file-tree-more-action").nth(1).waitFor({ state: "attached" });
    await page.mouse.move(900, 300);

    const walk = async (rowSelector, buttonsPerRow) => {
      // The first two rows' controls, in page order.
      const controls = await page.evaluateHandle((selector) =>
        [...document.querySelectorAll(selector)].slice(0, 2).flatMap((row) => [...row.querySelectorAll("a, button")]), rowSelector);
      const count = await controls.evaluate((list) => list.length);
      assert.equal(count, buttonsPerRow.reduce((sum, n) => sum + n, 0), rowSelector);
      // The control with focus, by its place in the list, and whether it shows.
      const focused = () => controls.evaluate((list) => {
        const active = document.activeElement;
        let shown = true;
        for (let element = active; element; element = element.parentElement) shown &&= getComputedStyle(element).clipPath === "none";
        return { index: list.indexOf(active), shown };
      });
      const steps = async (key, expected) => {
        for (const index of expected) {
          await page.keyboard.press(key);
          assert.deepEqual(await focused(), { index, shown: true }, `${key} to control ${index} of ${rowSelector}`);
        }
      };
      await controls.evaluate((list) => list[0].focus());
      const order = Array.from({ length: count }, (_, i) => i);
      await steps("Tab", order.slice(1));
      await steps("Shift+Tab", order.slice(0, -1).reverse());
      await controls.dispose();
    };
    // A header (its toggle, "+", ⋯) and the session row under it (its link, archive, ⋯).
    await walk(".session-tree-group, .session-tree-group ~ .session-tree-session", [3, 3]);

    const file = page.locator(".file-tree-row").first();
    const more = file.locator(".file-tree-more-action");
    assert.equal(await page.locator(".file-tree-row button").evaluateAll((list) => list.filter((button) => button.tabIndex >= 0).length), 0, "file rows add no Tab stops");
    await file.hover();
    await more.click();
    await page.getByRole("menu", { name: "File actions", exact: true }).waitFor();
    await page.mouse.move(900, 300);
    await page.keyboard.press("Escape");
    await page.getByRole("menu", { name: "File actions", exact: true }).waitFor({ state: "detached" });
    assert.equal(await more.evaluate((element) => element === document.activeElement), true, "a file's menu gives focus back to its ⋯");

    // Focus from a click is not keyboard focus: with the pointer gone, so are the buttons.
    const header = page.locator(".session-tree-group").first();
    const toggle = header.locator(".session-tree-group-toggle");
    const shown = () => header.locator(".session-tree-group-actions").evaluate((element) => getComputedStyle(element).clipPath === "none");
    await toggle.click();
    assert.equal(await shown(), true, "hover shows the header's buttons");
    await page.mouse.move(900, 300);
    assert.equal(await toggle.evaluate((element) => element === document.activeElement), true);
    assert.equal(await shown(), false, "a click leaves the header's buttons hidden");
    console.log("PASS: Tab and Shift+Tab reach a row's buttons but not a file's, a click leaves them hidden");
  });
}

/**
 * What the browser saved is in the first frame that shows the sidebar: the
 * list's mode, the folded files, the width (which slides when it changes) and
 * the panel with its terminal. Put back by a plain mount effect they came
 * after it, and the terminal's panel at times not at all.
 */
export async function checkSavedLayout(options) {
  // At 940 the terminal overlays the chat. With the dock open, the frame and
  // rail (62), chat (420) and terminal (520) leave room for all 400px at 1402.
  await checkSavedLayoutAtWidth(options, 940, 400);
  await checkSavedLayoutAtWidth(options, 1400, 398);
  await checkSavedLayoutAtWidth(options, 1402, 400);
}

async function checkSavedLayoutAtWidth({ browser, base, artifacts, project, session }, width, expectedSidebarWidth) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, locale: "en-US" });
  await inContext(context, artifacts, async () => {
    await context.addInitScript((cwd) => {
      const id = "1".repeat(32);
      localStorage.setItem("pi-web:sidebar-list-mode", "recent");
      localStorage.setItem("pi-web:sidebar-files-collapsed", "true");
      localStorage.setItem("pi-sidebar-width", "400");
      sessionStorage.setItem("pi-web:terminal-tabs", JSON.stringify({ tabs: [{ id, cwd, n: 1 }], activeId: id, open: true }));
      window.__firstFrame = null;
      window.__projectRows = false;
      const frame = () => {
        const sidebar = document.getElementById("session-sidebar");
        if (sidebar) {
          window.__firstFrame ??= {
            width: Math.round(sidebar.getBoundingClientRect().width),
            files: sidebar.querySelector(".sidebar-files-section-toggle")?.getAttribute("aria-expanded") ?? null,
            panel: Boolean(document.querySelector(".right-panel-open")),
          };
          if (sidebar.querySelector("[data-row-key^='group:']")) window.__projectRows = true;
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }, project);
    const page = await context.newPage();
    await page.goto(`${base}/?session=${session.id}`, { waitUntil: "domcontentloaded" });
    await page.getByText(session.text, { exact: true }).waitFor();
    await page.locator("[data-row-key^='recent:']").first().waitFor();
    assert.deepEqual(await page.evaluate(() => window.__firstFrame), {
      width: expectedSidebarWidth, files: width < 1200 ? "false" : null, panel: true,
    }, `first layout at ${width}px`);
    assert.equal(await page.locator("#session-sidebar").evaluate(el => Math.round(el.getBoundingClientRect().width)),
      expectedSidebarWidth, `sidebar stays at its first-frame width at ${width}px`);
    assert.equal(await page.evaluate(() => localStorage.getItem("pi-sidebar-width")), "400", "fitting the tab preserves the browser preference");
    assert.equal(await page.evaluate(() => window.__projectRows), false, "the list by date never shows as projects first");
    assert.equal(await page.locator(".right-panel-open").count(), 1, "the terminal's panel stays");
    console.log(`PASS: the saved layout is there from the first frame at ${width}px`);
  });
}

/**
 * On an undocked desktop both regions show by default; the legacy preference
 * can still bring the tabs back, with the file tree mounted throughout: its
 * own root stays on the page and its file search keeps its query, which a
 * remount would lose (open folders would come back from the per-folder
 * memory, so they prove nothing).
 */
export async function checkFilesPlacement(page) {
  const showSidebar = page.getByRole("button", { name: "Show sidebar", exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  const sessions = page.getByRole("region", { name: "Sessions", exact: true });
  const files = page.getByRole("region", { name: "Files", exact: true });
  const tablist = page.getByRole("tablist", { name: "Sidebar view", exact: true });
  await sessions.waitFor();
  await files.waitFor();
  assert.equal(await tablist.count(), 0, "No tabs while the files sit below the sessions");
  await showSidebarFiles(page);
  await page.getByRole("separator", { name: "Resize file browser", exact: true }).waitFor();
  const fileSearch = files.getByRole("button", { name: "Search files", exact: true });
  const fileQuery = page.locator("#file-search-input");
  if (await fileSearch.getAttribute("aria-expanded") !== "true") await fileSearch.click();
  await fileQuery.fill("e2e-placement");
  // FileExplorer's root, not the scroll box the sidebar always renders around it.
  const tree = await page.locator("#session-sidebar-panel-files .sidebar-files-scroll > *").first().elementHandle();
  // The setting was retired from General. Exercise the compatibility store as
  // another browser tab would, without depending on the removed controls.
  const choose = async (placement) => {
    await page.evaluate((value) => {
      const key = "pi-web:sidebar-files-placement";
      const oldValue = localStorage.getItem(key);
      localStorage.setItem(key, value);
      window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue: value, storageArea: localStorage }));
    }, placement);
  };

  await choose("tab");
  await tablist.waitFor();
  assert.equal(await tablist.getByRole("tab").count(), 2);
  assert.equal(await tablist.getByRole("tab", { name: "Files", exact: true }).count(), 1);
  assert.equal(await sessions.count() + await files.count(), 0, "The panels are the tabs' again");
  assert.equal(await page.locator(".sidebar-files-section").count(), 0);
  await showSidebarFiles(page);
  await page.getByRole("tabpanel", { name: "Files", exact: true }).waitFor();

  await choose("below");
  await sessions.waitFor();
  await files.waitFor();
  assert.equal(await tablist.count(), 0);
  assert.equal(await tree.evaluate((element) => element.isConnected), true, "Switching layouts keeps the file tree mounted");
  assert.equal(await fileQuery.inputValue(), "e2e-placement", "and its file search");
  await tree.dispose();
  await fileQuery.fill("");
  await fileSearch.click();
  await fileQuery.waitFor({ state: "detached" });
}

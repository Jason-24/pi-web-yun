// The locale gate mounts the shell on the client. Observe its first frame and reloads.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { showSidebarFiles } from "./sidebar.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const cwd = "C:/Users/test/project";
const browser = await chromium.launch({ headless: true,
  channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
try {
  for (const placement of ["below", "tab"]) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await context.addInitScript(placement => {
      localStorage.setItem("pi-locale", "zh-CN");
      localStorage.setItem("pi-web:sidebar-files-placement", placement);
      window.inlineFileFlashes = 0;
      const check = () => {
        if (innerWidth >= 1200 && window.firstSessionInset === undefined) {
          const sidebar = document.querySelector(".session-sidebar")?.getBoundingClientRect();
          const sessions = document.querySelector("#session-sidebar-panel-sessions")?.getBoundingClientRect();
          if (sidebar?.height && sessions?.height) window.firstSessionInset = sidebar.bottom - sessions.bottom;
        }
        const files = document.querySelector(".session-sidebar > .sidebar-files-panel");
        if (innerWidth >= 1200 && files?.getBoundingClientRect().height > 0 && getComputedStyle(files).display !== "none") window.inlineFileFlashes++;
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }, placement);
    await page.route("**/api/**", async route => {
      const path = new URL(route.request().url()).pathname;
      let json = {};
      if (path === "/api/sessions") json = { sessions: [], runningSessionIds: [], awaitingInputSessionIds: [] };
      if (path === "/api/sessions/ui-state") json = { state: { version: 1, revision: 1, sessions: {}, projects: {} } };
      if (path === "/api/agent/running") json = { runningSessionIds: [], awaitingInputSessionIds: [] };
      if (path === "/api/models") json = { models: {}, modelList: [], defaultModel: null };
      if (path === "/api/home") json = { home: "C:/Users/test" };
      if (path === "/api/cwd/validate") json = { valid: true, cwd, projectRoot: cwd, projectKey: cwd };
      if (path === "/api/worktrees") json = { projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] };
      if (path === "/api/project-trust") json = { cwd, trusted: true, requiresTrust: false, mcpServers: [] };
      return route.fulfill({ json });
    });
    for (let reload = 0; reload < 3; reload++) {
      if (reload) await page.reload({ waitUntil: "domcontentloaded" });
      else await page.goto(`${base}/?cwd=${encodeURIComponent(cwd)}`, { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.locator("#workbench-file-tree #session-sidebar-panel-files").waitFor({ state: "attached" });
      await page.waitForFunction(() => window.firstSessionInset !== undefined);
      assert.ok(Math.abs(await page.evaluate(() => window.firstSessionInset)) < 2, "Sessions reach the sidebar bottom on first paint");
      assert.equal(await page.locator(".session-sidebar [data-archive-entry]").count(), 0);
      assert.equal(await page.evaluate(() => window.inlineFileFlashes), 0, "No frame shows the inline fallback during reload");
    }
    await showSidebarFiles(page);
    await page.locator("#workbench-file-tree #session-sidebar-panel-files").waitFor();
    assert.equal(await page.locator("#session-sidebar-panel-files").count(), 1, "The right dock retains the single explorer");
    await page.setViewportSize({ width: 1200, height: 1000 });
    assert.equal(await page.locator(".session-sidebar > .sidebar-files-panel").isVisible(), false);
    assert.equal(await page.locator(".sidebar-files-resize-handle").isVisible(), false);
    await page.setViewportSize({ width: 1199, height: 1000 });
    await page.locator("#file-panel .file-panel-close-button").click();
    await page.locator(".session-sidebar > #session-sidebar-panel-files").waitFor({ state: "attached" });
    if (placement === "below") {
      await page.locator(".session-sidebar > #session-sidebar-panel-files").waitFor();
      await page.locator(".sidebar-files-resize-handle").waitFor();
    } else await page.getByRole("tab", { name: "文件", exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS: first paint, breakpoint boundary, full-height sessions, repeated reloads with both preferences, dock visibility and narrow layouts");
} finally {
  await browser.close();
}

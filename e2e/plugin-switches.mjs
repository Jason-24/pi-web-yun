// Hold the write open so a jump that reverses on save cannot escape the check.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { settingsWorkspace, replyToWorkspace } from "./settings-workspace-fixture.mjs";
import { openSettings } from "./settings.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const counts = { extensions: 1, skills: 0, prompts: 0, themes: 0 };
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || undefined });
try {
  for (const [width, height] of [[1440, 960], [390, 844], [320, 640]]) {
    const { context, page, session, errors } = await settingsWorkspace(browser, width);
    await page.setViewportSize({ width, height });
    const packages = [1, 2, 3].map(id => ({
      source: "npm:sample-" + id, scope: "global", description: "Example package " + id,
      disabled: false, filtered: false, status: "loaded", resources: [], counts, canCheckForUpdates: true,
    }));
    const standaloneExtensions = [1, 2, 3].map(id => ({
      kind: "extension", scope: "global", path: "/extensions/sample-" + id + ".ts",
      name: "extension-" + id, enabled: true,
    }));
    await page.addInitScript(() => {
      localStorage.setItem("pi-theme", "dark");
      localStorage.setItem("pi-glass", "1");
    });
    let pending;
    await context.route("**/api/**", async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      if (path !== "/api/plugins") return replyToWorkspace(path, request, reply);
      let results;
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        if (await pending) return route.fulfill({ status: 409, json: { error: "Could not save" } });
        if (body.path) {
          standaloneExtensions.find(item => item.path === body.path).enabled = body.action === "enable-extension";
        } else {
          results = body.packages;
          for (const { source } of results ?? [body]) {
            const pkg = packages.find(item => item.source === source);
            pkg.disabled = body.action === "disable";
            pkg.status = pkg.disabled ? "disabled" : "loaded";
          }
        }
      }
      return reply({ packages, standaloneExtensions, results, totals: counts, diagnostics: [], projectResourcesLoaded: true });
    });
    try {
      await page.goto(base + "/?session=" + session.id, { waitUntil: "domcontentloaded" });
      await page.locator(".chat-input-textarea").waitFor();
      const settings = await openSettings(page, "Plugins");
      const sidebar = settings.locator('.config-split-view[data-pane="list"] > .config-sidebar:visible');
      const pkg = sidebar.getByRole("switch", { name: /npm:sample-3/ });
      const extension = sidebar.getByRole("switch", { name: /extension-2/ });
      const group = sidebar.locator(".config-sidebar-group-switch [role=switch]");
      const bounds = control => control.evaluate(el => {
        const { x, y } = el.getBoundingClientRect();
        const list = el.closest(".config-sidebar");
        return { x, y, top: list.scrollTop, height: list.scrollHeight };
      });
      await pkg.waitFor();
      await sidebar.evaluate(el => { el.scrollTop = el.scrollHeight; });
      if (width === 320) assert.ok((await bounds(pkg)).top > 0);
      for (const control of [pkg, extension, group]) {
        await control.scrollIntoViewIfNeeded();
        for (const outcome of control === pkg ? ["error", "off", "on"] : ["off", "on"]) {
          const before = await bounds(control);
          const write = Promise.withResolvers();
          pending = write.promise;
          await control.click();
          const saving = await bounds(control);
          assert.equal(await control.isDisabled(), true);
          write.resolve(outcome === "error");
          const role = outcome === "error" ? "alert" : "status";
          await sidebar.getByRole(role).filter({ hasText: /\S/ }).waitFor();
          const after = await bounds(control);
          assert.equal(await control.getAttribute("aria-checked"), String(outcome !== "off"));
          assert.deepEqual({ saving, after }, { saving: before, after: before }, "switch position at " + width);
        }
      }
      assert.deepEqual(errors, []);
      console.log("Plugin, extension and group switches stayed in place at", width);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

// Measure the actual switch during a paused write as well as after the reply.
// All settings (including changes to models and sub-agents) are browser fixtures.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openSettings } from "./settings.mjs";
import { replyToWorkspace, settingsWorkspace } from "./settings-workspace-fixture.mjs";
import { toolSettingsFixture } from "./tool-settings-fixture.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || undefined });

try {
  for (const [width, height] of [[1440, 960], [320, 650]]) {
    const { context, page, session, errors } = await settingsWorkspace(browser, width);
    await page.setViewportSize({ width, height });
    const agents = { enabled: true, maxConcurrent: 5 };
    const tools = { ...toolSettingsFixture, isWindows: true };
    const notices = {};
    const providers = ["fixture", "relay"].map(id => ({
      id, name: id, models: [{ id: "base", ref: id + "/base", name: "Base", enabled: true }],
    }));
    let pending;
    await context.route("**/api/**", async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      const edit = request.method() === "PUT" ? request.postDataJSON() : null;
      if (edit && await pending) return route.fulfill({ status: 409, json: { error: "Could not save." } });
      if (path === "/api/notices") {
        if (edit) notices[edit.key] = edit.shown;
        return reply({ notices });
      }
      if (path === "/api/tools/settings") {
        if (edit) tools.powerShellEnabled = edit.enabled;
        return reply(tools);
      }
      if (path === "/api/http-proxy") return reply({ enabled: false });
      if (path === "/api/subagents/settings") return reply(Object.assign(agents, edit));
      if (path === "/api/subagents/profiles") return reply({ profiles: [] });
      if (path === "/api/models-config") return reply({ providers: {} });
      if (path === "/api/auth/providers") return reply({
        oauthProviders: [], apiKeyProviders: providers.map(p => ({ id: p.id, displayName: p.name, configured: true, modelCount: 1 })),
      });
      if (path === "/api/models/enabled") {
        for (const { id, models: [model] } of providers) {
          if (edit?.provider === id || edit?.refs?.includes(model.ref)) model.enabled = edit.enabled;
        }
        const enabled = providers.flatMap(p => p.models).filter(model => model.enabled);
        return reply({
          providers: providers.map(p => ({ ...p, enabledCount: Number(p.models[0].enabled) })),
          enabledTotal: enabled.length, availableTotal: 2, allEnabled: enabled.length === 2,
          patterns: enabled.length === 2 ? null : enabled.map(m => m.ref),
          stalePatterns: [], scope: "global", settingsPath: "~/.pi/agent/settings.json", editable: true,
        });
      }
      return replyToWorkspace(path, request, reply);
    });
    try {
      await page.goto(base + "/?session=" + session.id, { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.locator(".chat-input-textarea").waitFor();
      const settings = await openSettings(page);
      const section = async name => {
        if (width <= 640) await settings.locator(".settings-phone-back").click();
        await settings.getByRole("button", { name, exact: true }).filter({ visible: true }).click();
      };
      async function toggle(control, outcome = "saved", anchor = control) {
        await control.scrollIntoViewIfNeeded();
        await control.click({ trial: true });
        const label = await control.getAttribute("aria-label");
        const before = await anchor.boundingBox();
        const next = await control.isChecked() ? "false" : "true";
        const write = Promise.withResolvers();
        pending = write.promise;
        await control.click();
        if (outcome !== "local") {
          assert.equal(await control.isDisabled(), true, label);
          assert.deepEqual(await anchor.boundingBox(), before, label + " while saving");
        }
        write.resolve(outcome === "error");
        if (outcome === "error") {
          await settings.getByRole("alert").filter({ hasText: "Could not save." }).waitFor();
        } else {
          await control.and(page.locator('[aria-checked="' + next + '"]')).waitFor();
        }
        assert.deepEqual(await anchor.boundingBox(), before, label + " after " + outcome);
      }
      await toggle(settings.getByRole("switch", { name: "Glass effect" }), "local");
      await section("Notices & notifications");
      const noticesSwitch = settings.locator('[aria-describedby="settings-notices-description"]:visible').first();
      const notification = settings.getByRole("switch", { name: "Browser notifications" });
      await toggle(noticesSwitch, "error", notification);
      await toggle(noticesSwitch, "saved", notification);
      await section("Tools & network");
      const proxy = settings.getByRole("switch", { name: "Network proxy" });
      const shell = settings.locator(".settings-shell-option [role=switch]:visible");
      await toggle(shell, "error", proxy);
      await toggle(shell, "saved", proxy);
      await proxy.evaluate(el => { const box = el.closest(".settings-general"); box.scrollTop = box.scrollHeight; });
      await toggle(proxy, "local");
      await toggle(proxy, "local");
      await section("Sub-agents");
      await toggle(settings.locator(".agents-feature-setting [role=switch]"));
      await settings.getByRole("button", { name: "Reload session", exact: true }).waitFor();
      await section("Models");
      const group = settings.locator(".models-sidebar-group").last();
      const provider = group.getByRole("switch");
      await toggle(provider);
      const blocked = settings.locator(".models-sidebar-group").first().getByRole("switch");
      assert.equal(await blocked.isDisabled(), true);
      assert.match(await blocked.evaluate(el => document.getElementById(el.getAttribute("aria-describedby"))?.textContent), /stay enabled/);
      await toggle(provider);
      await group.locator(".config-sidebar-item").click();
      const model = settings.locator(".enabled-models-row").getByRole("switch");
      await toggle(model, "error");
      await toggle(model);
      assert.deepEqual(errors, []);
      console.log("Settings switches stayed in place at", width);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

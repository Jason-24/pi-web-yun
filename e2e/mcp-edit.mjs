// Reuse an existing dev server. Every API is isolated; no real prompts or settings writes.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { settingsWorkspace, replyToWorkspace } from "./settings-workspace-fixture.mjs";
import { openSettings } from "./settings.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/mcp-edit");
mkdirSync(artifacts, { recursive: true });
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });

try {
  for (const width of [1440, 390, 320]) {
    const { context, page, session, errors, writes } = await settingsWorkspace(browser, width);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async text => { window.lastCopied = text; } },
      });
    });
    let command = "npx", args = ["-y", "@scope/server"];
    const env = { KIBANA_URL: "https://kibana.example.com/sit", TOKEN_REFERENCE: "${MY_TOKEN}", EMPTY: "", LABEL: "env\u200Blabel" };
    // Refresh must work both after a transient failure and a changed configuration.
    let refuseEnv = width !== 320;
    let configKey = "key";
    const serverInfo = () => ({ name: "mysql-loans-dev", scope: "global", sourcePath: "C:/Users/test/.pi/agent/mcp.json", configKey, enabled: true, validated: true, transport: "stdio", command, args, envNames: [...Object.keys(env), "API_TOKEN"], headerNames: [], usesOAuth: false, commandFields: [], variableReferences: [], masked: false, exposure: "codemode" });
    await context.route("**/api/**", async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      if (path === "/api/mcp/test") {
        const { name, scope, configKey } = serverInfo();
        assert.deepEqual(request.postDataJSON(), { scope, name });
        return reply({ name, scope, configKey, result: {
          state: "connected", toolCount: 1, tools: [{ name: "lookup_example" }], testedAt: Date.now(), durationMs: 45,
        } });
      }
      if (path === "/api/mcp") {
        if (request.method() === "GET") return reply({ mcp: { available: true }, codemode: { sandbox: { state: "available" }, preference: "automatic", builtinDisabled: false }, files: [{ scope: "global", path: serverInfo().sourcePath, exists: true, problems: [] }], servers: [serverInfo(), { ...serverInfo(), name: "http-docs", transport: "http", command: undefined, args: undefined, url: "https://example.com/mcp?token=•••", envNames: [], headerNames: ["Authorization"], masked: true }] });
        const body = request.postDataJSON();
        if (body.action === "read-env") {
          assert.deepEqual(body, { action: "read-env", scope: "global", name: "mysql-loans-dev", configKey });
          if (refuseEnv) return width === 1440
            ? route.fulfill({ status: 503, json: { reason: "internal" } })
            : route.fulfill({ status: 409, json: { reason: "config-changed" } });
          return reply({ values: { ...env, API_TOKEN: "example-token-for-layout-only" } });
        }
        if (body.action === "read-edit" && body.name === "http-docs") return reply({ version: "http-version", transport: "http", fields: { url: { hidden: true, value: "" } }, names: ["Authorization"], values: { Authorization: { hidden: true, value: "" } } });
        if (body.action === "update" && body.name === "http-docs") return reply({ success: true });
        if (body.action === "read-edit") return reply({ version: "version", transport: "stdio", fields: { command: { hidden: false, value: command }, args: { hidden: false, value: JSON.stringify(args, null, 2) }, cwd: { hidden: false, value: "" } }, names: ["API_TOKEN", "KIBANA_URL", "TOKEN_REFERENCE"], values: { API_TOKEN: { hidden: true, value: "" }, KIBANA_URL: { hidden: false, value: "https://kibana.example.com/sit" }, TOKEN_REFERENCE: { hidden: false, value: "${MY_TOKEN}" } } });
        if (body.action === "update") {
          if (body.patch.fields.command === "conflict") return route.fulfill({ status: 409, json: { reason: "config-changed" } });
          command = body.patch.fields.command ?? command;
          if (body.patch.fields.args) args = JSON.parse(body.patch.fields.args);
          return reply({ success: true });
        }
        throw new Error("Unexpected MCP action: " + body.action);
      }
      return replyToWorkspace(path, request, reply);
    });
    try {
      await page.goto(`${base}/?session=${session.id}`, { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.locator(".chat-input-textarea").fill("layout preview");
      await page.locator(".workspace-chat-header").getByText(session.name, { exact: true }).waitFor({ state: "attached" });
      const settings = await openSettings(page, "MCP");
      const envReads = () => writes.filter(item => item.path === "/api/mcp" && JSON.parse(item.body).action === "read-env");
      assert.equal(envReads().length, 0, "the list does not request environment values");
      await settings.getByRole("button", { name: /mysql-loans-dev/ }).click();
      const detail = settings.locator(".mcp-env-detail");
      if (refuseEnv) {
        await detail.getByText(/Could not load variable values/).waitFor();
        assert.ok((await detail.innerText()).includes("KIBANA_URL"));
        assert.equal(envReads().length, 1);
        refuseEnv = false;
        if (width === 390) configKey = "updated-key";
        await settings.getByRole("button", { name: "Refresh", exact: true }).filter({ visible: true }).click();
      }
      await detail.getByText(env.KIBANA_URL, { exact: true }).waitFor();
      const expectedReads = width === 320 ? 1 : 2;
      assert.equal(envReads().length, expectedReads, "one read per overview while visible");
      assert.deepEqual(await detail.locator("dt").allTextContents(), serverInfo().envNames);
      assert.deepEqual(await detail.locator("dd").allTextContents(),
        [env.KIBANA_URL, env.TOKEN_REFERENCE, '""', "env\\u{200B}label", "example-token-for-layout-only"]);
      const sheet = settings.locator(".mcp-server-detail");
      assert.equal(await detail.getByRole("button").count(), serverInfo().envNames.length + 1);
      for (const el of [sheet, detail]) assert.ok(await el.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      await page.screenshot({ path: `${artifacts}/environment-${width}.png`, fullPage: true });
      const copy = async (name, expected) => {
        await sheet.getByRole("button", { name, exact: true }).click();
        assert.equal(await page.evaluate(() => window.lastCopied), expected);
      };
      await copy("Copy Command", "npx -y @scope/server");
      await copy("Copy API_TOKEN", "example-token-for-layout-only");
      await copy("Copy all", [
        "KIBANA_URL=" + env.KIBANA_URL, "TOKEN_REFERENCE=" + env.TOKEN_REFERENCE, "EMPTY=",
        "LABEL=env\\u{200B}label", "API_TOKEN=example-token-for-layout-only",
      ].join("\n"));
      await copy("Copy File", serverInfo().sourcePath);
      const more = sheet.getByRole("button", { name: "More actions", exact: true });
      const remove = sheet.getByRole("button", { name: "Remove", exact: true });
      assert.equal(await remove.isVisible(), false);
      await more.click();
      await remove.waitFor();
      await page.keyboard.press("Escape");
      await remove.waitFor({ state: "hidden" });
      assert.ok(await more.evaluate(node => document.activeElement === node));
      await sheet.getByRole("button", { name: "Test connection", exact: true }).click();
      await sheet.getByText("lookup_example", { exact: true }).waitFor();
      assert.equal(envReads().length, expectedReads, "testing a connection does not re-read its environment");
      if (width === 1440) {
        const tabs = settings.locator(".settings-section-tabs");
        await tabs.getByRole("button", { name: "General", exact: true }).click();
        await detail.locator("dl").waitFor({ state: "detached" });
        await tabs.getByRole("button", { name: "MCP", exact: true }).click();
        await detail.getByText("example-token-for-layout-only", { exact: true }).waitFor();
      }
      await settings.getByRole("button", { name: "Edit", exact: true }).click();
      const editor = settings.getByRole("region", { name: "Edit connection", exact: true });
      await editor.locator("#mcp-edit-command").waitFor();
      assert.equal(await editor.getByRole("button", { name: "Save", exact: true }).isDisabled(), true);
      assert.equal(await editor.getByLabel("Configured value for KIBANA_URL", { exact: true }).inputValue(), "https://kibana.example.com/sit");
      assert.equal(await editor.getByLabel("Configured value for TOKEN_REFERENCE", { exact: true }).inputValue(), "${MY_TOKEN}");
      assert.equal(await editor.getByLabel("Configured value for API_TOKEN", { exact: true }).getAttribute("placeholder"), "Configured (sensitive value hidden)");
      assert.equal(await editor.getByLabel("Configured value for API_TOKEN", { exact: true }).inputValue(), "");
      await editor.locator("#mcp-edit-command").fill("conflict");
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await editor.getByRole("alert").filter({ hasText: "configuration changed" }).waitFor();
      await editor.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("button", { name: "Discard changes", exact: true }).click();
      await settings.getByRole("button", { name: "Edit", exact: true }).click();
      await editor.locator("#mcp-edit-command").fill("node");
      await editor.locator("#mcp-edit-args").fill('["a b", "server.js"]');
      if (width === 1440) {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await settings.getByRole("button", { name: "Back to chat", exact: true }).click();
        await page.getByRole("button", { name: "Keep editing", exact: true }).click();
        const tabs = settings.locator(".settings-section-tabs");
        await tabs.getByRole("button", { name: "General", exact: true }).click();
        await tabs.locator('[aria-current="page"]').filter({ hasText: /^General$/ }).waitFor();
        await tabs.getByRole("button", { name: "MCP", exact: true }).click();
        const active = tabs.locator('.settings-section-tab[aria-current="page"]');
        await active.filter({ hasText: /^MCP$/ }).waitFor();
        assert.equal(await active.innerText(), "MCP");
        assert.equal(await tabs.evaluate(el => getComputedStyle(el).flexDirection), "column");
        await page.setViewportSize({ width: 780, height: 960 });
        await page.waitForFunction(() => {
          const nav = document.querySelector(".settings-section-tabs");
          const tab = nav.querySelector('[aria-current="page"]').getBoundingClientRect();
          const bounds = nav.getBoundingClientRect();
          return getComputedStyle(nav).flexDirection === "row" && tab.right <= bounds.right + 1 && tab.left >= bounds.left - 1;
        });
        await page.setViewportSize({ width, height: 960 });
        assert.equal(await editor.locator("#mcp-edit-command").inputValue(), "node", "category transitions preserve the mounted editor draft");
        assert.equal(await editor.locator("#mcp-edit-args").inputValue(), '["a b", "server.js"]');
        await page.emulateMedia({ reducedMotion: "reduce" });
        assert.equal(await active.evaluate(el => getComputedStyle(el).transitionDuration), "0s");
      }
      await editor.getByRole("combobox", { name: "Action for API_TOKEN", exact: true }).selectOption("literal");
      await editor.getByLabel("New value for API_TOKEN", { exact: true }).fill("replacement-secret");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await editor.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
      assert.equal(await editor.getByRole("alert").count(), 0);
      await page.screenshot({ path: `${artifacts}/editor-${width}.png`, fullPage: true });
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await settings.getByRole("status").filter({ hasText: "Configuration saved" }).waitFor();
      const updates = writes.filter(item => item.path === "/api/mcp" && JSON.parse(item.body).action === "update");
      assert.equal(updates.length, 2);
      const patch = JSON.parse(updates[1].body).patch;
      assert.deepEqual(JSON.parse(patch.fields.args), ["a b", "server.js"]);
      assert.deepEqual(patch.values, [{ name: "API_TOKEN", action: "literal", value: "replacement-secret" }]);
      await settings.locator(width <= 640 ? ".settings-phone-back" : ".config-back").click();
      await detail.locator("dl").waitFor({ state: "detached" });
      await settings.getByRole("button", { name: /http-docs/ }).click();
      assert.equal(await detail.count(), 0);
      await copy("Copy URL", "https://example.com/mcp?token=•••");
      assert.equal(await settings.getByText(env.KIBANA_URL, { exact: true }).count(), 0);
      await settings.getByRole("button", { name: "Edit", exact: true }).click();
      await editor.getByLabel("Replace the hidden value (otherwise keep it)").waitFor();
      assert.equal(await editor.locator("#mcp-edit-url").count(), 0);
      await editor.getByLabel("Replace the hidden value (otherwise keep it)").check();
      await editor.locator("#mcp-edit-url").fill("https://new.example.com/mcp");
      await editor.getByRole("combobox", { name: "Action for Authorization", exact: true }).selectOption("remove");
      await editor.getByRole("button", { name: "Save", exact: true }).click();
      await settings.getByRole("status").filter({ hasText: "Configuration saved" }).waitFor();
      const httpPatch = JSON.parse(writes.filter(item => item.path === "/api/mcp" && JSON.parse(item.body).action === "update").at(-1).body).patch;
      assert.deepEqual(httpPatch, { fields: { url: "https://new.example.com/mcp" }, values: [{ name: "Authorization", action: "remove" }] });
      assert.deepEqual(errors, []);
      console.log(`MCP editor ${width}px: conflict, cancel, save and layout passed`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

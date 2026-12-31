// All requests stay on fixtures, including changes to switches.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openSettings } from "./settings.mjs";
import { toolSettingsFixture } from "./tool-settings-fixture.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const cwd = "D:/workspace/long-lists";
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });

function fixture(section, count) {
  return Array.from({ length: count }, (_, index) => {
    const name = `item-${String(index).padStart(5, "0")}`;
    const description = index === count - 1 ? "Needle in the final row" : "A description ".repeat(12);
    if (section === "Skills") {
      const baseDir = `${cwd}/skills/${name}`;
      return { name, description, filePath: baseDir + "/SKILL.md", baseDir, disableModelInvocation: false,
        sourceInfo: index < 2 ? { source: "project", scope: "project" } : { source: "user", scope: "user" } };
    }
    const restricted = index > 0 && index < count - 1 && index % 37 === 0;
    return { name, description, scope: "global", sourcePath: "fixture/mcp.json", configKey: name, enabled: !restricted,
      webPasswordField: restricted ? { kind: "header", name: "Authorization" } : undefined,
      validated: true, transport: "stdio", command: "fixture", args: [], envNames: [], headerNames: [],
      usesOAuth: false, commandFields: [], variableReferences: [], masked: false, exposure: "codemode" };
  });
}

try {
  for (const [width, height] of [[1440, 960], [320, 568]]) {
    for (const [section, count] of [["Skills", 2000], ["MCP", 1000]]) {
      const rows = fixture(section, count);
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
      await context.addInitScript(() => localStorage.setItem("pi-locale", "en"));
      const page = await context.newPage();
      const errors = [], writes = [];
      let failSwitch = true;
      page.on("pageerror", (error) => errors.push(error.message));
      page.setDefaultTimeout(15000);
      await context.route("**/api/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const reply = json => route.fulfill({ json });
        if (failSwitch && ((path === "/api/skills" && request.method() === "PATCH") ||
          (path === "/api/mcp" && request.method() === "POST" && request.postDataJSON().action === "disable"))) {
          failSwitch = false;
          return route.fulfill({ status: 409, json: { error: "Could not save." } });
        }
        if (path === "/api/skills/content") return reply({ content: "Fixture instructions" });
        if (path === "/api/skills") {
          if (request.method() === "PATCH") {
            const body = request.postDataJSON();
            writes.push(body.filePath);
            rows.find(item => item.filePath === body.filePath).disableModelInvocation = body.disableModelInvocation;
            return reply({ success: true });
          }
          return reply({ skills: rows, diagnostics: [], projectResourcesLoaded: true });
        }
        if (path === "/api/mcp") {
          if (request.method() === "POST") {
            const body = request.postDataJSON();
            writes.push(body.name);
            rows.find(item => item.name === body.name).enabled = body.action === "enable";
          }
          return reply({ mcp: { available: true }, servers: rows,
            files: [{ scope: "global", path: rows[0].sourcePath, exists: true, problems: [] }],
            codemode: { sandbox: { state: "available" }, preference: "automatic", builtinDisabled: false } });
        }
        if (path === "/api/sessions") return reply({ sessions: [], sessionListVersion: 1, runningSessionIds: [], awaitingInputSessionIds: [] });
        if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: [cwd] } });
        if (path === "/api/agent/running") return reply({ runningSessionIds: [], awaitingInputSessionIds: [] });
        if (path === "/api/worktrees") return reply({ projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] });
        if (path === "/api/project-trust") return reply({ cwd, trusted: true, requiresTrust: false, mcpServers: [] });
        if (path === "/api/models") return reply({ models: {}, modelList: [{ provider: "fixture", id: "base", name: "Fixture model" }], defaultModel: null });
        if (path === "/api/home") return reply({ home: "C:/Users/test" });
        if (path === "/api/cwd/validate") return reply({ valid: true, cwd, projectRoot: cwd, projectKey: cwd });
        if (path === "/api/web-auth") return reply({ enabled: false });
        if (path === "/api/tools/settings") return reply(toolSettingsFixture);
        return reply({});
      });
      try {
        await page.goto(`${base}/?cwd=${encodeURIComponent(cwd)}`, { waitUntil: "domcontentloaded", timeout: 120000 });
        await page.locator(".chat-input-textarea").waitFor();
        await page.waitForLoadState("networkidle");
        const settings = await openSettings(page, section);
        const list = settings.locator(".config-sidebar-list:visible");
        const search = settings.locator(".config-sidebar-filter input:visible");
        const footer = settings.locator(".config-footer");
        const cards = list.locator(".config-card");
        await list.getByText(rows[0].name, { exact: true }).waitFor();
        const header = await search.boundingBox();
        const bar = await footer.boundingBox();
        const size = await list.evaluate(el => ({ height: el.clientHeight, total: el.scrollHeight }));
        assert.ok(size.height > 80 && size.total >= count * 70, JSON.stringify(size));
        // Scrub the scrollbar over several screens before settling. The center
        // must be populated even after leaving a block and coming back.
        const jump = async (fraction) => {
          await list.evaluate((el, fraction) => { el.scrollTop = el.scrollHeight * fraction; }, fraction);
          await page.waitForFunction(() => {
            const list = document.querySelector(".config-sidebar-list[data-scroll-list]");
            const { top, height } = list.getBoundingClientRect();
            return [...list.querySelectorAll(".config-card")].some(card => {
              const rect = card.getBoundingClientRect();
              return rect.top <= top + height / 2 + 6 && rect.bottom >= top + height / 2 - 6;
            });
          });
          assert.ok(await cards.count() < 80);
        };
        for (const fraction of [.08, .82, .32, .95, .08]) await jump(fraction);
        if (section === "MCP" && width === 320) {
          await search.fill(rows[37].name);
          await cards.locator('[role="switch"]:disabled').waitFor();
          assert.ok((await cards.boundingBox()).height > 70, "a wrapped disabled reason grows the card");
          await search.press("Escape");
        }
        const middle = rows[Math.floor(count / 2)].name;
        await jump(.5);
        const item = cards.filter({ hasText: middle });
        await item.waitFor();
        const mounted = await cards.count();
        assert.ok(mounted < 80, `too many mounted rows: ${mounted}`);
        assert.ok(await cards.evaluateAll(nodes => nodes.every(el => el.getBoundingClientRect().height >= 70)));
        assert.deepEqual(await search.boundingBox(), header);
        assert.deepEqual(await footer.boundingBox(), bar);
        assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await item.locator(".config-sidebar-item").click();
        await settings.locator('.config-split-view[data-pane="detail"]').waitFor();
        await settings.locator(width <= 640 ? ".settings-phone-back" : ".config-back").click();
        await item.waitFor();
        assert.ok(await list.evaluate(el => el.scrollTop > el.scrollHeight * .4));
        const control = item.getByRole("switch");
        await control.click({ trial: true });
        const before = await control.boundingBox();
        await control.click();
        await settings.getByRole("alert").filter({ hasText: "Could not save." }).waitFor();
        await item.locator('[role="switch"]:enabled').waitFor();
        assert.deepEqual(await control.boundingBox(), before, "an error does not shift the scrolled list");
        await item.locator(".config-sidebar-item").focus();
        await jump(.82);
        assert.ok(await item.evaluate(el => el.contains(document.activeElement)), "the focused block was recycled");
        await item.locator(".config-sidebar-item").press("End");
        const last = rows.at(-1);
        await page.waitForFunction(name => document.activeElement.textContent.includes(name), last.name);
        await search.fill("needle");
        await list.getByText(last.name, { exact: true }).waitFor();
        assert.equal(await cards.count(), 1);
        assert.equal(await list.locator(".config-sidebar-group").count(), 1);
        assert.equal(await list.evaluate(el => el.scrollTop), 0);
        assert.ok(await list.locator(".config-sidebar-group-switch button").isDisabled());
        const filtered = cards.getByRole("switch");
        await filtered.click({ trial: true });
        const position = await filtered.boundingBox();
        await filtered.click();
        await cards.locator('[role="switch"][aria-checked="false"]:enabled').waitFor();
        assert.deepEqual(await filtered.boundingBox(), position, "a successful retry keeps the filtered row in place");
        assert.deepEqual(writes, [section === "Skills" ? last.filePath : last.name]);
        await search.press("Escape");
        await list.getByText(rows[0].name, { exact: true }).waitFor();
        assert.equal(await search.inputValue(), "");
        assert.deepEqual(errors, []);
        console.log(`PASS ${section} ${width}px: ${count} total, ${mounted} cards mounted mid-scroll, ${size.height}px viewport`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}

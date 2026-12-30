// Existing dev server, isolated APIs and browser storage. Never runs a real agent or terminal.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { installIdleAgentStream } from "./idle-agent-stream.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/session-overview");
mkdirSync(artifacts, { recursive: true });
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
const cwd = "D:/workspace/overview";
const id = "ab100000-0000-4000-8000-000000000001";
const otherId = "ab100000-0000-4000-8000-000000000002";
const terminalId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const unrelatedId = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const session = { id, cwd, projectRoot: cwd, projectKey: cwd, name: "概览测试", firstMessage: "Overview fixture", messageCount: 1,
  created: "2026-11-04T00:00:00Z", modified: "2026-11-04T00:00:00Z" };
const second = { ...session, id: otherId, cwd: `${cwd}/subfolder`, name: "另一条对话" };
const files = Array.from({ length: 7 }, (_, index) => ({ filePath: `${cwd}/change-${index}.ts`, code: "M", status: "modified", indexStatus: " ", worktreeStatus: "M" }));
const sourceFiles = Array.from({ length: 7 }, (_, index) => ({ kind: "file", id: `file-${index}`, path: `${cwd}/source-${index}.txt`, name: `source-${index}.txt` }));
const state = { model: { provider: "fixture", id: "base" }, thinkingLevel: "off", isStreaming: false, isPromptRunning: false };

try {
  for (const [width, theme] of [[1440, "breeze"], [1440, "dark"], [390, "breeze"], [320, "light"]]) {
    const context = await browser.newContext({ viewport: { width, height: 940 }, reducedMotion: "reduce", hasTouch: width < 640, isMobile: width < 640 });
    await installIdleAgentStream(context);
    await context.addInitScript(({ theme, cwd, terminalId, unrelatedId }) => {
      localStorage.setItem("pi-theme", theme); localStorage.setItem("pi-locale", "en");
      sessionStorage.setItem("pi-web:terminal-tabs", JSON.stringify({ tabs: [{ id: terminalId, cwd }, { id: unrelatedId, cwd: "D:/workspace/other" }], activeId: terminalId, open: false }));
    }, { theme, cwd, terminalId, unrelatedId });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [], commands = [], requests = [];
    let failGit = false, failSources = false, notGit = false, clean = false;
    let refreshGate = null;
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/api/**", async route => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname;
      requests.push({ path, method: request.method(), image: url.searchParams.has("image") });
      const reply = json => route.fulfill({ json });
      if (refreshGate && (path === "/api/git/status" || path.endsWith("/sources"))) await refreshGate;
      if (path === "/api/models") return reply({ models: { "fixture/base": "Fixture" }, modelList: [{ provider: "fixture", id: "base", name: "Fixture" }], defaultModel: { provider: "fixture", modelId: "base" }, thinkingLevels: { "fixture:base": ["off"] } });
      if (path === "/api/sessions") return reply({ sessions: [session, second], sessionListVersion: 1, runningSessionIds: [], awaitingInputSessionIds: [] });
      if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: [cwd] } });
      if (path === "/api/agent/running") return reply({ runningSessionIds: [], awaitingInputSessionIds: [], sessionUiStateRevision: 1, sessionListVersion: 1 });
      if (path.endsWith("/sources")) {
        if (url.searchParams.has("image")) return route.fulfill({ contentType: "image/png", body: PNG });
        if (failSources) return route.fulfill({ status: 500, json: { error: "fixture" } });
        return reply(path.includes(otherId) ? { sources: [], total: 0 } : { sources: [{ kind: "image", id: "user:0", entryId: "user", blockIndex: 0, number: 1 }, ...sourceFiles], total: 8 });
      }
      if (path === `/api/sessions/${id}` || path === `/api/sessions/${otherId}`) return reply({ sessionId: path.split("/").at(-1), info: path.includes(otherId) ? second : session, tree: [], leafId: "user", filePath: "", context: {
        messages: [{ role: "user", content: "Keep this conversation and draft", timestamp: 1793750400000 }], entryIds: ["user"], hasMore: false, model: { provider: "fixture", modelId: "base" }, thinkingLevel: "off" } });
      if (path.endsWith("/state")) return reply({ state });
      if (path.startsWith("/api/terminal/")) {
        if (path.endsWith("/events")) return route.fulfill({ contentType: "text/event-stream", body: 'data: {"type":"output","data":"fixture terminal","offset":16}\n\n' });
        return reply({ id: path.split("/").at(-1), cwd: path.includes(terminalId) ? cwd : "D:/workspace/other" });
      }
      if (path.endsWith("/lease")) return reply({ running: false, awaitingInput: false, subagentsActive: false });
      if (path.startsWith("/api/agent/")) {
        if (request.method() === "POST") { const command = request.postDataJSON(); commands.push(command); return reply({ success: true, data: state }); }
        return reply({ state });
      }
      if (path === "/api/git/status") {
        if (failGit) return route.fulfill({ status: 500, json: { error: "fixture" } });
        return reply({ isGitRepository: !notGit, repositoryRoot: notGit ? null : cwd, files: notGit || clean ? [] : files, additions: 407, deletions: 29 });
      }
      if (path === "/api/git/diff") return reply({ supported: true, status: "modified", patch: "diff --git a/change-0.ts b/change-0.ts\n--- a/change-0.ts\n+++ b/change-0.ts\n@@ -1 +1 @@\n-const value = 1;\n+const value = 2;\n" });
      if (path.startsWith("/api/files/")) {
        const type = url.searchParams.get("type");
        if (type === "watch") return route.fulfill({ contentType: "text/event-stream", body: "" });
        if (type === "list") return reply({ entries: [] });
        if (type === "meta") return reply({ size: 17, mtimeMs: 1 });
        if (type === "read") return reply({ content: "fixture file body", language: "text", size: 17, nextOffset: 17, truncated: false });
      }
      if (path === "/api/cwd/validate") return reply({ valid: true, cwd, projectRoot: cwd, projectKey: cwd });
      if (path === "/api/home") return reply({ home: "C:/Users/test" });
      if (path === "/api/web-auth") return reply({ enabled: false });
      if (path === "/api/app-update") return reply({ latestVersion: "0.2.7" });
      if (path === "/api/worktrees") return reply({ projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] });
      if (path === "/api/project-trust") return reply({ cwd, trusted: true, requiresTrust: false, mcpServers: [] });
      return reply({});
    });
    const input = page.locator(".chat-input-textarea");
    const trigger = page.getByRole("button", { name: "Conversation overview", exact: true });
    const panel = page.getByRole("dialog", { name: "Conversation overview", exact: true });
    const open = async () => { await trigger.click(); await panel.waitFor(); };
    // The list can grow before ResizeObserver moves the sheet back to the
    // bottom of the visual viewport. Measure only after that layout is applied.
    const waitForSheet = async () => {
      if (width > 640) return;
      await page.waitForFunction(() => {
        const sheet = document.querySelector("dialog[open][data-sheet]");
        const bottom = visualViewport.offsetTop + visualViewport.height;
        return sheet && Math.abs(sheet.getBoundingClientRect().bottom - bottom) <= 1;
      });
    };
    const changes = panel.getByRole("button", { name: /^Project changes / });
    const terminals = panel.getByRole("button", { name: /^Open terminals / });
    const sources = panel.getByRole("button", { name: /^Conversation sources / });
    const reveal = async button => {
      if (await button.getAttribute("aria-expanded") !== "true") await button.click();
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      assert.equal(await panel.getByRole("region").count(), 1);
    };
    try {
      await page.goto(`${base}/?session=${id}`, { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.getByText("Keep this conversation and draft", { exact: true }).waitFor();
      await trigger.waitFor();
      await input.click();
      await input.fill("Preserve this draft");
      await page.getByRole("button", { name: "Send", exact: true, disabled: false }).waitFor();
      const sourceRequests = () => requests.filter(r => r.path.endsWith("/sources") && r.method === "GET").length;
      assert.equal(sourceRequests(), 0, "closed overview fetches no source history");
      const commandsBefore = commands.length;
      await open();
      await panel.getByText("+407", { exact: true }).waitFor();
      await sources.getByText("8", { exact: true }).waitFor();
      assert.equal(await changes.getAttribute("aria-expanded"), "true");
      assert.equal(await sources.getAttribute("aria-expanded"), "false");
      assert.equal(requests.some(request => request.image), false, "collapsed sources do not fetch thumbnails");
      const shortcuts = panel.locator("button[data-view]");
      const colors = await shortcuts.evaluateAll(nodes => nodes.map(button => getComputedStyle(button).color));
      assert.equal(new Set(colors).size, 1, "overview shortcut labels use the same tint");
      const iconTops = await shortcuts.locator("svg").evaluateAll(nodes => nodes.map(icon => icon.getBoundingClientRect().top));
      assert.equal(iconTops.length, 3);
      assert.equal(new Set(iconTops).size, 1, "wrapped shortcut labels keep the icons aligned");
      assert.equal(await panel.evaluate(el => getComputedStyle(el).animationName), "none", "reduced motion disables the panel entrance");
      assert.equal(await panel.evaluate(el => getComputedStyle(el, "::backdrop").animationName), "none");
      // A delayed refresh preserves loaded rows and their DOM instead of flashing empty.
      const firstChange = panel.getByRole("button", { name: /change-0\.ts/ });
      await firstChange.evaluate(el => { el.dataset.refreshIdentity = "retained"; });
      let releaseRefresh;
      refreshGate = new Promise(resolve => { releaseRefresh = resolve; });
      const refresh = panel.getByRole("button", { name: "Refresh overview", exact: true });
      await refresh.click();
      await page.waitForFunction(() => document.querySelector('dialog[open] button[aria-busy="true"]'));
      assert.equal(await firstChange.getAttribute("data-refresh-identity"), "retained");
      assert.equal(await sources.getByText("8", { exact: true }).isVisible(), true);
      refreshGate = null;
      releaseRefresh();
      await page.waitForFunction(() => document.querySelector('dialog[open] button[aria-busy="false"]'));
      assert.equal(await firstChange.getAttribute("data-refresh-identity"), "retained");
      assert.equal(await terminals.getByText("1", { exact: true }).count(), 1);
      assert.equal(commands.length, commandsBefore, "opening never sends an agent command");
      await page.screenshot({ path: resolve(artifacts, `overview-${theme}-${width}.png`) });
      await panel.screenshot({ path: resolve(artifacts, `panel-${theme}-${width}.png`) });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      assert.notEqual(await panel.evaluate(el => getComputedStyle(el).animationName), "none", "ordinary motion has a panel entrance");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await changes.click();
      assert.equal(await panel.getByRole("region").count(), 0, "the selected group collapses");
      const updated = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/sources"));
      await refresh.click();
      await updated;
      await page.waitForFunction(() => document.querySelector('dialog[open] button[aria-busy="false"]'));
      assert.equal(await panel.getByRole("region").count(), 0, "refresh respects a manual collapse");
      await reveal(terminals);
      assert.equal(await panel.getByRole("button", { name: /^Terminal 1/ }).count(), 1);
      assert.equal(await panel.getByText("D:/workspace/other", { exact: true }).count(), 0);
      for (const [section, button] of [["Project changes", changes], ["Conversation sources", sources]]) {
        await reveal(button);
        const region = panel.getByRole("region", { name: section, exact: true });
        await region.getByRole("button", { name: /^Show all/ }).click();
        await region.getByRole("button", { name: "Show less", exact: true }).waitFor();
      }
      await waitForSheet();
      const bounds = await panel.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y >= 0 && bounds.y + bounds.height <= 941, JSON.stringify(bounds));
      assert.equal(await panel.getAttribute("data-sheet"), width <= 640 ? "true" : null);
      await panel.getByRole("button", { name: "Preview image: Image 1", exact: true }).click();
      const image = page.getByRole("dialog", { name: "Preview image", exact: true });
      await image.waitFor();
      await page.keyboard.press("Escape");
      await image.waitFor({ state: "hidden" });
      assert.equal(await panel.isVisible(), true, "first Escape closes only the image viewer");
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
      assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
      assert.equal(await input.inputValue(), "Preserve this draft");

      for (const [view, name] of [["agents", "Session collaboration"], ["branches", "Branches"], ["history", "Full history"]]) {
        await open();
        await panel.getByRole("button", { name, exact: true }).press("Enter");
        await panel.waitFor({ state: "hidden" });
        const destination = page.locator(`[data-workspace-page="${view}"]`);
        await destination.waitFor();
        await page.waitForFunction(view => document.activeElement?.getAttribute("data-workspace-page") === view, view);
        await page.keyboard.press("Escape");
        await destination.waitFor({ state: "hidden" });
        assert.equal(await input.inputValue(), "Preserve this draft");
      }

      await open();
      const diffLoaded = page.waitForResponse(response => new URL(response.url()).pathname === "/api/git/diff");
      await panel.getByRole("button", { name: /change-0\.ts/ }).click();
      await page.locator("#file-panel").getByRole("tab", { name: "change-0.ts", exact: true }).waitFor();
      assert.equal(await panel.count(), 0);
      assert.ok((await diffLoaded).ok(), "change links reuse the existing diff viewer");
      if (width <= 640) await page.locator(".file-panel-close-button").click();
      await open();
      await reveal(sources);
      await panel.getByRole("button", { name: /source-0\.txt/ }).click();
      await page.locator("#file-panel").getByText("fixture file body", { exact: true }).waitFor();
      if (width <= 640) await page.locator(".file-panel-close-button").click();
      await open();
      await reveal(terminals);
      await panel.getByRole("button", { name: /Terminal 1/ }).click();
      await page.locator("#file-panel").getByRole("tab", { selected: true }).filter({ hasText: /overview/ }).waitFor();
      if (width <= 640) await page.locator(".file-panel-close-button").click();

      failGit = true; failSources = true;
      await open();
      await panel.getByRole("alert").first().waitFor();
      assert.equal(await panel.getByRole("button", { name: /change-0\.ts/ }).count(), 1, "failed refresh retains loaded changes");
      await reveal(sources);
      assert.equal(await panel.getByText("Image 1", { exact: true }).count(), 1, "failed refresh retains loaded sources");
      failGit = false; failSources = false; notGit = true;
      await panel.getByRole("button", { name: "Refresh overview", exact: true }).click();
      await changes.getByText("No Git repo", { exact: true }).waitFor();
      assert.equal(await changes.isDisabled(), true);
      await panel.getByText("Image 1", { exact: true }).waitFor();
      await page.mouse.click(width - 2, 2);
      await panel.waitFor({ state: "hidden" });
      assert.equal(await input.inputValue(), "Preserve this draft");
      const showSidebar = page.getByRole("button", { name: "Show sidebar", exact: true });
      if (await showSidebar.isVisible()) await showSidebar.click();
      await page.locator(`a[href*="session=${otherId}"]`).filter({ visible: true }).first().click();
      await page.waitForURL(url => url.searchParams.get("session") === otherId);
      await open();
      await changes.getByText("No Git repo", { exact: true }).waitFor();
      for (const button of [terminals, sources]) {
        await button.getByText("0", { exact: true }).waitFor();
        assert.equal(await button.isDisabled(), true);
      }
      await waitForSheet();
      for (const button of [terminals, sources]) {
        assert.equal((await button.boundingBox()).y, (await changes.boundingBox()).y, "empty groups share a single row");
      }
      assert.equal(await panel.getByRole("region").count(), 0);
      assert.ok((await panel.boundingBox()).height < 285, "the empty overview stays compact");
      assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      assert.equal(await panel.getByText("Image 1", { exact: true }).count(), 0, "another conversation never inherits previous sources");
      await panel.screenshot({ path: resolve(artifacts, `panel-${theme}-${width}-empty.png`) });

      notGit = false; clean = true;
      await refresh.click();
      await changes.getByText("0", { exact: true }).waitFor();
      assert.equal(await changes.isDisabled(), true, "a clean repository has a zero count");
      assert.equal(await panel.getByRole("region").count(), 0);
      clean = false;
      failSources = true;
      await refresh.click();
      await panel.getByText("+407", { exact: true }).waitFor();
      await panel.getByRole("alert").filter({ hasText: "Conversation sources" }).waitFor();
      failSources = false;
      await panel.getByRole("button", { name: "Retry", exact: true }).click();
      await panel.getByRole("alert").waitFor({ state: "hidden" });
      await sources.getByText("0", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      assert.equal(commands.some(c => ["prompt", "abort", "set_model", "get_commands"].includes(c.type)), false);
      assert.deepEqual(errors, []);
      console.log(`PASS overview ${theme} ${width}px: sources, diff, terminal, nested Escape, retry, focus and draft`);
    } catch (error) {
      await page.screenshot({ path: resolve(artifacts, `failure-${theme}-${width}.png`) });
      throw error;
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

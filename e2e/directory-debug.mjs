// Existing dev server. All sessions, files, terminals and debug polls use local fixtures.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { showSidebarFiles } from "./sidebar.mjs";
import { installIdleAgentStream } from "./idle-agent-stream.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/directory-debug");
mkdirSync(artifacts, { recursive: true });
const cwd = "D:/orca-test";
const id = "de900000-0000-4000-8000-000000000001";
const session = { id, path: "", cwd, projectRoot: cwd, projectKey: cwd, name: "进行测试一下", firstMessage: "进行测试一下",
  messageCount: 1, created: "2026-11-04T00:00:00Z", modified: "2026-11-04T00:00:00Z" };
const names = ["pi-vps-分流.yaml", "pi-vps-零泄露.yaml", "plan-panel.ts", "PRD-plan-panel.md"];
const state = { model: { provider: "fixture", id: "base" }, thinkingLevel: "off", isStreaming: false, isPromptRunning: false };
function snapshot(holder) {
  const now = Date.now(), next = now + 500000;
  return {
    now, server: {
      startedAt: now - 7500000, idleTimeoutMs: 600000, heartbeatMs: 15000, wrappers: { alive: 1, closing: 0, starting: 0 },
      eventStreams: { total: 1 }, sseTotal: 1, pages: [{ holder, client: "Edge · Windows", address: "127.0.0.1", agent: 1, terminal: 0, fileWatch: 0, notifications: 0 }],
      fileWatches: 0, terminals: { count: 0, listeners: 0, detached: 0, exited: 0, nextCleanupAt: null },
    },
    sessions: [{ sessionId: id, state: "alive", running: false, awaitingInput: false, subagent: false, eventStreams: 1, providers: 0, nextIdleCheckAt: next, forcedByStop: false, starts: 1 }],
    session: {
      sessionId: id, providers: [], lifecycle: null, starting: false, mcp: null,
      subagents: { active: false, runs: [], notifications: [] },
      eventStreams: [{ holder, address: "127.0.0.1", client: "Edge · Windows", openedAt: now - 120000, connectedAt: now - 120000,
        lastWriteAt: now - 3000, droppedEvents: 0, queuedBytes: 0 }],
      wrapper: {
        sessionId: id, state: "alive", createdAt: now - 120000, startedAt: now - 120000, extensions: "bound", closingAt: null,
        run: { running: false, streaming: false, pendingPrompts: 0, queuedMessages: 0, runningTools: 0, mutatingCommands: 0, replacement: null },
        idle: { timeoutMs: 600000, nextCheckAt: next, lastResetAt: now - 100000, forcedByStop: false },
        eventListeners: 1, pendingUiRequests: 0, customUis: 0, lastEvent: { type: "agent_end", at: now - 3000 }, lastCommand: null,
      },
    },
  };
}

const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
try {
  for (const [width, theme] of [[1700, "looseleaf"], [1440, "dark"], [390, "slate"], [320, "light"]]) {
    const context = await browser.newContext({ viewport: { width, height: 940 }, reducedMotion: "reduce",
      hasTouch: width <= 640, isMobile: width <= 640 });
    await installIdleAgentStream(context);
    await context.addInitScript(theme => {
      localStorage.setItem("pi-locale", "zh-CN");
      localStorage.setItem("pi-theme", theme);
    }, theme);
    const page = await context.newPage();
    page.setDefaultTimeout(14000);
    const errors = [], writes = [];
    let release, failPoll = width === 390;
    const gate = new Promise(done => { release = done; });
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/api/**", async route => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname;
      const reply = json => route.fulfill({ json });
      if (request.method() !== "GET") writes.push(path);
      if (path === "/api/agent/debug") {
        await gate;
        if (failPoll) return route.fulfill({ status: 503, json: { error: "fixture" } });
        return reply(snapshot(await page.evaluate(() => window.idleAgentHolder)));
      }
      if (path === "/api/models") return reply({ models: {}, modelList: [], defaultModel: null });
      if (path === "/api/sessions") return reply({ sessions: [session], sessionListVersion: 1, runningSessionIds: [], awaitingInputSessionIds: [] });
      if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: [cwd] } });
      if (path === "/api/agent/running") return reply({ runningSessionIds: [], awaitingInputSessionIds: [], sessionUiStateRevision: 1, sessionListVersion: 1 });
      if (path === "/api/sessions/" + id) return reply({ sessionId: id, info: session, tree: [], leafId: "user", filePath: "", context: {
        messages: [{ role: "user", content: session.name, timestamp: 1793750400000 }], entryIds: ["user"], hasMore: false, ...state } });
      if (path.endsWith("/events")) return route.fulfill({ contentType: "text/event-stream", body: "" });
      if (path.endsWith("/lease")) return reply({ running: false, awaitingInput: false, subagentsActive: false });
      if (path.startsWith("/api/agent/")) return reply(request.method() === "POST" ? { success: true, data: state } : { state });
      if (path === "/api/git/status") return reply({ isGitRepository: true, repositoryRoot: cwd, additions: 4, deletions: 1,
        files: [{ filePath: cwd + "/plan-panel.ts", code: "M", status: "modified", indexStatus: " ", worktreeStatus: "M" }] });
      if (path.startsWith("/api/files/")) {
        if (url.searchParams.get("type") === "watch") return route.fulfill({ contentType: "text/event-stream", body: "" });
        return reply({ entries: [{ name: ".test", isDir: true }, ...names.map(name => ({ name, isDir: false, size: 17 }))] });
      }
      if (path === "/api/terminal" && request.method() === "POST") return reply({ id: request.postDataJSON().id, cwd });
      if (path === "/api/worktrees") return reply({ projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] });
      if (path === "/api/project-trust") return reply({ requiresTrust: false, trusted: true, mcpServers: [] });
      if (path === "/api/home") return reply({ home: "C:/Users/test" });
      return reply({});
    });
    const debug = page.locator(".debug-panel");
    const shot = async (name, locator, height) => {
      await page.mouse.move(1, 1);
      const box = await locator.boundingBox();
      await page.screenshot({ path: resolve(artifacts, theme + "-" + name + ".png"), animations: "disabled",
        clip: { ...box, height: Math.min(box.height, height || box.height) } });
    };
    try {
      await page.goto(base + "/?session=" + id, { waitUntil: "domcontentloaded", timeout: 120000 });
      const composer = page.locator(".workspace-chat-view .chat-input-textarea").first();
      await composer.fill("保留这份草稿");
      await page.waitForFunction(() => !!window.idleAgentHolder);
      const more = page.locator("[data-mobile-toolbar-more]:visible");
      if (await more.count()) await more.click();
      await page.locator('[data-top-panel-button="debug"]:visible').first().click();
      await debug.locator(".debug-placeholder").first().waitFor();
      assert.equal(await debug.getByText("正在等待服务器…", { exact: true }).count(), 1);
      assert.equal(await page.locator('[data-workspace-page="debug"] h1').count(), 1);
      assert.equal(await debug.locator("h2").count(), 3);
      await shot("waiting", debug, width > 640 ? 450 : 900);
      release();
      if (width === 390) {
        await debug.locator(".debug-issue").filter({ hasText: "503" }).waitFor();
        assert.equal(await debug.locator(".debug-placeholder").count(), 0);
        failPoll = false;
      }
      await debug.locator(".debug-pages").waitFor();
      assert.equal(await debug.locator(".debug-page-row.is-current .debug-page-count").innerText(), "1");
      await debug.locator(".debug-row.is-current").waitFor();
      await debug.locator(".debug-panel-status.is-ok").waitFor();
      assert.equal(await debug.locator(".debug-placeholder").count(), 0);
      assert.equal(await debug.locator(".debug-panel-scroll").evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      await shot("debug", debug, width > 640 ? 460 : 900);
      assert.ok(!writes.includes("/api/agent/debug"));
      await debug.getByRole("button", { name: "返回对话" }).click();
      assert.equal(await composer.inputValue(), "保留这份草稿");
      if (width >= 1200) await showSidebarFiles(page);
      else await page.keyboard.press("Control+p");
      const tree = page.locator("#workbench-file-tree");
      await tree.getByTitle(cwd + "/plan-panel.ts", { exact: true }).waitFor();
      const actions = tree.locator(".sidebar-files-actions");
      const trigger = actions.getByRole("button", { name: "文件操作" });
      const menu = page.getByRole("menu", { name: "文件操作", exact: true });
      assert.equal(await actions.locator("button").count(), 3);
      const path = await tree.locator(".project-picker-button.is-project").boundingBox();
      const controls = await actions.boundingBox();
      assert.ok(Math.abs(path.y - controls.y) < 3 && path.x + path.width <= controls.x + 1);
      await shot("directory", tree, 345);
      await actions.getByRole("button", { name: "刷新文件列表" }).click();
      await actions.locator(".is-done").waitFor();
      await actions.getByRole("button", { name: "新建文件夹" }).click();
      await tree.locator('input:visible:not([id="file-search-input"])').first().waitFor();
      await page.keyboard.press("Escape");
      await trigger.click();
      await menu.waitFor();
      if (width >= 1200) await shot("actions", tree, 345);
      assert.equal(await menu.getByRole("menuitem").count(), 3);
      const ignored = menu.getByRole("menuitemcheckbox", { name: "显示被忽略的文件" });
      const previous = await ignored.isChecked();
      await ignored.click();
      await trigger.click();
      assert.equal(await ignored.isChecked(), !previous);
      await menu.getByRole("menuitemcheckbox", { name: "仅显示变更文件" }).click();
      await tree.getByRole("button", { name: "全部文件" }).click();
      await tree.getByTitle(cwd + "/" + names[0], { exact: true }).waitFor();
      await trigger.click();
      const picker = page.waitForEvent("filechooser");
      await menu.getByRole("menuitem", { name: "上传文件", exact: true }).click();
      await (await picker).setFiles([]);
      assert.ok(!writes.some(path => path.startsWith("/api/files/")));
      await trigger.click();
      const terminal = page.waitForRequest(req => new URL(req.url()).pathname === "/api/terminal" && req.method() === "POST");
      await menu.getByRole("menuitem", { name: "打开工作区终端" }).click();
      assert.equal((await terminal).postDataJSON().cwd, cwd);
      assert.deepEqual(errors, []);
      console.log("PASS", theme, width, "directory menu, views, upload, terminal, debug poll and draft");
    } catch (error) {
      console.error(theme, errors);
      await page.screenshot({ path: resolve(artifacts, theme + "-failure.png") });
      throw error;
    } finally { release(); await context.close(); }
  }
} finally { await browser.close(); }

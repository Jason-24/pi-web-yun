// Reuse the dev server; all APIs are mocked, with no real trust writes or prompts.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { toolSettingsFixture } from "./tool-settings-fixture.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/project-trust-race");
mkdirSync(artifacts, { recursive: true });
const sessions = ["a", "b"].map((key) => ({
  id: `trust-${key}`, cwd: `D:/fixture/trust-${key}`, projectRoot: "D:/fixture", projectKey: "D:/fixture",
  path: `D:/fixture-sessions/trust-${key}.jsonl`, firstMessage: `Trust test ${key}`,
  name: `Trust project ${key.toUpperCase()}`, messageCount: 1,
  created: "2026-12-01T00:00:00Z", modified: "2026-12-01T00:00:00Z",
}));
const state = { isStreaming: false, isPromptRunning: false };
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 960 }, reducedMotion: "reduce" });
    await context.addInitScript(() => localStorage.setItem("pi-locale", "en"));
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    const requests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let trusted = false, posts = 0, readsA = 0, releasePost;
    const gate = new Promise((done) => { releasePost = done; });
    await context.route("**/api/**", async (route) => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname;
      requests.push(`${request.method()} ${url.pathname}${url.search}`);
      const reply = (data) => route.fulfill({ json: data });
      if (path === "/api/project-trust") {
        const cwd = request.method() === "POST" ? request.postDataJSON().cwd : url.searchParams.get("cwd");
        if (request.method() === "POST") {
          posts++;
          await gate; // The save reaches the server after the user has returned to A.
          trusted = true;
        } else if (cwd === sessions[0].cwd) readsA++;
        const isTrusted = cwd === sessions[0].cwd && trusted;
        return reply({ requiresTrust: true, trusted: isTrusted, decision: isTrusted ? true : null,
          inherited: false, mcpServers: [] });
      }
      if (path === "/api/sessions") return reply({ sessions, sessionListVersion: 1, runningSessionIds: [], awaitingInputSessionIds: [] });
      if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: ["D:/fixture"] } });
      if (path === "/api/agent/running") return reply({ runningSessionIds: [], awaitingInputSessionIds: [], sessionUiStateRevision: 1, sessionListVersion: 1 });
      const session = sessions.find((item) => path === `/api/sessions/${item.id}`);
      if (session) return reply({ sessionId: session.id, info: session, tree: [], leafId: "message", filePath: "", context: {
        messages: [{ role: "assistant", content: [{ type: "text", text: `Ready ${session.id}` }], timestamp: 1 }],
        entryIds: ["message"], hasMore: false, thinkingLevel: "off", model: null,
      } });
      if (path.endsWith("/events")) return route.fulfill({ contentType: "text/event-stream", body: 'data: {"type":"connected","isStreaming":false}\n\n' });
      if (path.endsWith("/lease")) return reply({ running: false, awaitingInput: false, subagentsActive: false });
      if (path.endsWith("/state")) return reply({ state });
      if (path.startsWith("/api/agent/")) return reply(request.method() === "GET" ? { state } : { success: true, data: state });
      if (path === "/api/models") return reply({ models: {}, modelList: [], defaultModel: null });
      if (path === "/api/cwd/validate") return reply({ cwd: request.postDataJSON().cwd, projectRoot: "D:/fixture", projectKey: "D:/fixture" });
      if (path === "/api/worktrees") return reply({ projectRoot: "D:/fixture", projectKey: "D:/fixture", isGit: false, worktrees: [] });
      if (path === "/api/home") return reply({ home: "D:/fixture-home" });
      if (path === "/api/tools/settings") return reply(toolSettingsFixture);
      return reply({});
    });
    try {
      await page.goto(`${base}/?session=${sessions[0].id}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.getByText("Ready trust-a", { exact: true }).waitFor();
      const banner = page.getByRole("button", { name: "Restricted mode", exact: true });
      await banner.click();
      const dialog = page.getByRole("dialog", { name: "Trust this project?", exact: true });
      await dialog.getByRole("button", { name: "Trust project", exact: true }).click();
      await page.waitForFunction(() => document.querySelector('.project-trust-dialog button[disabled]') !== null);
      // Dispatch navigation through the real sidebar handlers while confirmation is pending.
      // This also exercises navigation arriving from outside the modal's pointer surface.
      const select = async (key) => {
        await page.locator(".session-tree-session").filter({ hasText: `Trust project ${key.toUpperCase()}` }).dispatchEvent("click");
        await page.getByText(`Ready trust-${key}`, { exact: true }).waitFor();
      };
      await select("b");
      await dialog.waitFor({ state: "hidden" });
      await banner.waitFor();
      await select("a");
      await banner.waitFor();
      assert.ok(readsA >= 3, "A was read before save, by the dialog, and after returning");
      const readsBeforeSave = readsA;
      const refreshed = page.waitForResponse((response) => response.url().includes("/api/project-trust?cwd=") && trusted && response.request().method() === "GET");
      releasePost();
      await refreshed;
      await banner.waitFor({ state: "hidden" });
      assert.ok(readsA > readsBeforeSave, "the successful delayed save starts a fresh read");
      await page.getByText("Ready trust-a", { exact: true }).waitFor();
      assert.equal(posts, 1);
      await select("b");
      await banner.waitFor(); // A's success must not trust B.
      await select("a");
      await banner.waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
      await page.screenshot({ path: resolve(artifacts, `trusted-${width}.png`) });
      console.log(`PASS ${width}px: delayed trust save, A → B → A, fresh status and project isolation`);
    } catch (error) {
      await page.screenshot({ path: resolve(artifacts, `failure-${width}.png`) }).catch(() => {});
      writeFileSync(resolve(artifacts, `failure-${width}.txt`), JSON.stringify({ errors, requests, body: await page.locator("body").innerText() }, null, 2));
      throw error;
    } finally {
      releasePost();
      await context.close();
    }
  }
} finally {
  await browser.close();
}

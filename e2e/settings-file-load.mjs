// Real files, isolated from the user's PI-YUN settings. Run with node e2e/settings-file-load.mjs.
// Set BENCH_SKILLS, BENCH_MCP and BENCH_RUNS to vary the load. Add --browser
// with the PI-YUN dev server running for first-card and full-list timing.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createJiti } from "jiti";
import { openSettings } from "./settings.mjs";
import { toolSettingsFixture } from "./tool-settings-fixture.mjs";

const browserEnv = { ...process.env };

const parent = realpathSync(tmpdir());
const root = mkdtempSync(join(parent, "pi-yun-load-"));
const home = join(root, "home");
const agent = join(home, ".pi", "agent");
const cwd = join(root, "project");
const skills = Number(process.env.BENCH_SKILLS ?? 2000);
const servers = Number(process.env.BENCH_MCP ?? 1000);
const browserMode = process.argv.includes("--browser");
const repeats = Number(process.env.BENCH_RUNS ?? (browserMode ? 1 : 5));
const name = index => "sample-" + String(index).padStart(5, "0");
const summarize = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return { first: values[0], median: sorted[Math.floor(values.length / 2)], ms: values };
};

try {
  for (const value of [skills, servers, repeats]) assert.ok(Number.isSafeInteger(value) && value > 0);
  mkdirSync(join(agent, "skills"), { recursive: true });
  mkdirSync(join(home, ".agents"));
  mkdirSync(cwd);
  mkdirSync(join(cwd, ".git"));
  Object.assign(process.env, { HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: agent, XDG_STATE_HOME: "", PI_OFFLINE: "1" });
  assert.equal(resolve(homedir()), resolve(home));
  const locks = {};
  for (let i = 0; i < skills; i++) {
    const id = name(i);
    const dir = join(agent, "skills", id);
    mkdirSync(dir);
    writeFileSync(join(dir, "SKILL.md"), `---\nname: ${id}\ndescription: Local skill ${i} with instructions for reviewing a project.\n---\n\n# ${id}\n\n${"Review the project and explain the result.\n".repeat(48)}`);
    if (i % 2 === 0) locks[id] = { source: "example/skills", sourceType: "github", skillPath: id, skillFolderHash: "fixture"};
  }
  writeFileSync(join(home, ".agents", ".skill-lock.json"), JSON.stringify({ skills: locks }));
  const mcpServers = {};
  for (let i = 0; i < servers; i++) {
    mcpServers[name(i)] = i % 2
      ? { url: `https://example.invalid/${i}/mcp`, headers: {Authorization: "Bearer fixture-token"} }
      : { command: "fixture-never-executed", args: ["--stdio", String(i)], description: `Local server ${i}` };
  }
  writeFileSync(join(agent, "mcp.json"), JSON.stringify({ mcpServers }));
  console.log(`Created ${skills} SKILL.md files and ${servers} global entries in mcp.json`);
  const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
  const { allowFileRoot } = await jiti.import("../lib/file-access.ts");
  allowFileRoot(cwd);
  const routes = {
    skills: (await jiti.import("../app/api/skills/route.ts")).GET,
    mcp: (await jiti.import("../app/api/mcp/route.ts")).GET,
  };
  if (browserMode) {
    await measureUI({ ...routes, "skills/content": (await jiti.import("../app/api/skills/content/route.ts")).GET });
  } else {
    await measureHandlers(routes);
  }
} finally {
  const target = realpathSync(root);
  assert.equal(dirname(target), parent);
  assert.ok(basename(target).startsWith("pi-yun-load-"));
  rmSync(target, { recursive: true, force: true });
}

async function measureHandlers(routes) {
  for (const [key, get] of Object.entries(routes)) {
    const times = [], parsing = [];
    let bytes;
    for (let n = 0; n < repeats; n++) {
      const req = new Request(`http://localhost/api/${key}?cwd=${encodeURIComponent(cwd)}&management=1`);
      const start = performance.now();
      const response = await get(req);
      const body = await response.text();
      const loaded = performance.now();
      const result = JSON.parse(body);
      parsing.push(+(performance.now() - loaded).toFixed(1));
      times.push(+(loaded - start).toFixed(1));
      bytes = Buffer.byteLength(body);
      assert.equal(response.status, 200, body.slice(0, 200));
      if (key === "skills") {
        assert.equal(result.skills.length, skills);
        assert.equal(result.skills.filter(s => s.install).length, Math.ceil(skills / 2));
      } else {
        assert.equal(result.servers.length, servers);
        assert.ok(!body.includes("fixture-token"));
      }
    }
    console.log(JSON.stringify({ key, handler: summarize(times), parse: summarize(parsing), bytes }));
  }
}

// With PI-YUN running, --browser times a fresh visit. Serve real GETs in this
// isolated process, stubbing unrelated session data so no user files are touched.
async function measureUI(routes) {
  const { chromium } = await import("playwright");
  const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
  const browser = await chromium.launch({
    env: browserEnv,
    channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
  });
  // Forward only reads of this project's files. Playwright's fulfill() would
  // buffer the entire response and hide the first streamed batch.
  const calls = [];
  const api = createServer(async (req, res) => {
    const url = new URL(req.url, base);
    const key = url.pathname.slice(5);
    if (req.method !== "GET" || !Object.hasOwn(routes, key) || url.searchParams.get("cwd") !== cwd) {
      res.writeHead(403).end();
      return;
    }
    const call = { key };
    calls.push(call);
    const start = performance.now();
    try {
      const response = await routes[key](new Request(url, { headers: { accept: req.headers.accept } }));
      res.writeHead(response.status, {
        "Access-Control-Allow-Origin": new URL(base).origin,
        "Content-Type": response.headers.get("content-type"),
      });
      for await (const chunk of response.body) res.write(chunk);
      call.ms = Math.round(performance.now() - start);
      res.end();
    } catch (error) {
      res.destroy(error);
    }
  });
  try {
    await new Promise(resolve => api.listen(0, "127.0.0.1", resolve));
    const endpoint = "http://127.0.0.1:" + api.address().port;
    for (const section of Array.from({ length: repeats }, () => ["Skills", "MCP"]).flat()) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      await context.addInitScript(() => localStorage.setItem("pi-locale", "en"));
      const page = await context.newPage();
      page.setDefaultTimeout(90000);
      calls.length = 0;
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await context.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const key = path.slice(5);
        if (Object.hasOwn(routes, key)) {
          const url = new URL(request.url());
          return route.continue({ url: endpoint + url.pathname + url.search });
        }
        const reply = json => route.fulfill({ json });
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
      await page.goto(`${base}/?cwd=${encodeURIComponent(cwd)}`, { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.locator(".chat-input-textarea").waitFor();
      await page.waitForLoadState("networkidle");
      const settings = await openSettings(page);
      const button = settings.getByRole("button", { name: section, exact: true }).filter({ visible: true });
      await button.evaluate(el => el.addEventListener("click", () => {
        const start = performance.now();
        const check = () => {
          const card = [...document.querySelectorAll(".config-sidebar-list .config-card")].find(item => item.textContent.includes("sample-"));
          if (card?.getBoundingClientRect().height) {
            window.firstCardMs ??= Math.round(performance.now() - start);
            if (document.querySelector(".config-sidebar-list .config-sidebar-group-count")) {
              window.listReadyMs = Math.round(performance.now() - start);
              return;
            }
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }, { once: true }));
      await button.click();
      await page.waitForFunction(() => window.listReadyMs > 0);
      await page.waitForLoadState("networkidle");
      const cards = settings.locator(".config-sidebar-list:visible .config-card");
      const times = await page.evaluate(() => ({ firstCardMs: window.firstCardMs, listReadyMs: window.listReadyMs }));
      console.log(JSON.stringify({ section, ...times, calls, rendered: await cards.count() }));
      assert.deepEqual(calls.map(call => call.key), [section.toLowerCase()]);
      assert.ok(await cards.count() < 80);
      const last = name((section === "Skills" ? skills : servers) - 1);
      await settings.locator(".config-sidebar-filter input:visible").fill(last);
      await cards.getByText(last, { exact: true }).waitFor();
      if (section === "Skills") {
        await cards.getByText(last, { exact: true }).click();
        await settings.locator(".skill-instructions").getByText(/Review the project/).first().waitFor();
        assert.deepEqual(calls.map(call => call.key), ["skills", "skills/content"]);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally {
    api.close();
    await browser.close();
  }
}

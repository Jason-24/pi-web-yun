// Existing dev server; API fixtures keep the real session catalog untouched.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { installIdleAgentStream } from "./idle-agent-stream.mjs";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/home-recents");
mkdirSync(artifacts, { recursive: true });
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await installIdleAgentStream(context);
await context.addInitScript(() => localStorage.setItem("pi-locale", "zh-CN"));
const page = await context.newPage();
const cwd = "D:/workspace/recent-tasks";
const sessions = Array.from({ length: 17 }, (_, i) => ({
  id: `home-recent-${i}`, path: "", cwd, projectRoot: cwd, projectKey: cwd,
  name: `最近任务 ${String(i + 1).padStart(2, "0")}`, firstMessage: "测试最近任务", messageCount: 1,
  created: "2026-10-29T00:00:00Z", modified: new Date(Date.UTC(2026, 9, 29, 12, 0, 0) - i * 60000).toISOString(),
}));
let catalog = [...sessions, { ...sessions[0], id: "side-chat", name: "隐藏的侧边对话", relation: { kind: "side", parentSessionId: sessions[0].id }, modified: "2026-10-30T00:00:00Z" }];
const errors = [];
const commands = [];
page.on("pageerror", error => errors.push(error.message));
await context.route("**/api/**", async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const reply = json => route.fulfill({ json });
  if (path === "/api/sessions") return reply({ sessions: catalog, sessionListVersion: 1, runningSessionIds: [], awaitingInputSessionIds: [] });
  if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: [cwd] } });
  if (path === "/api/agent/running") return reply({ runningSessionIds: [], awaitingInputSessionIds: [], sessionUiStateRevision: 1, sessionListVersion: 1 });
  if (path === "/api/models") return reply({ models: [], modelList: [], defaultModel: null });
  if (path === "/api/home") return reply({ home: "C:/Users/test" });
  if (path === "/api/web-auth") return reply({ enabled: false });
  if (path === "/api/worktrees") return reply({ projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] });
  if (path === "/api/project-trust") return reply({ cwd, requiresTrust: false, trusted: true, mcpServers: [] });
  if (path === "/api/app-update") return reply({ latestVersion: "0.2.3" });
  if (path.startsWith("/api/sessions/")) {
    const session = sessions.find(item => path === `/api/sessions/${item.id}`);
    if (session) return reply({ sessionId: session.id, info: session, tree: [], leafId: null,
      context: { messages: [], entryIds: [], hasMore: false, model: null, thinkingLevel: "off" } });
  }
  if (path.startsWith("/api/agent/") && request.method() === "POST") {
    commands.push(request.postDataJSON()?.type);
    return reply({ success: true, data: {} });
  }
  return reply({});
});

try {
  await page.goto(`${base}/?home=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  const home = page.locator(".home-view");
  await home.locator(".home-session").first().waitFor();
  assert.equal(await home.locator(".home-session").count(), 8);
  assert.deepEqual(await home.locator(".home-session-title").allTextContents(), sessions.slice(0, 8).map(item => item.name));
  await page.waitForFunction(() => document.querySelector(".home-project-context")?.title === "D:/workspace/recent-tasks");
  assert.equal(await home.locator(".home-session-project").count(), 0);
  const open = await home.locator(".home-open-project").boundingBox();
  const project = await home.locator(".home-project-context").boundingBox();
  assert.ok(Math.abs(project.x - open.x - open.width - 12) < 1);

  const focused = locator => locator.evaluate(el => el === document.activeElement);
  await page.keyboard.press("Tab");
  assert.ok(await focused(page.getByRole("link", { name: "跳到正文" })));
  await page.keyboard.press("Enter");
  assert.ok(await focused(page.getByRole("main")));
  assert.equal(new URL(page.url()).hash, "");
  await page.keyboard.press("Tab");
  assert.ok(await focused(home.locator(".home-new-task")));

  const brand = page.locator(".sidebar-brand");
  await page.locator('[data-row-key="section-projects"]').waitFor();
  assert.equal(await page.locator(".session-tree-recents-toggle, .sidebar-list-mode-toggle").count(), 0);
  await brand.press("ArrowDown");
  await page.getByRole("menuitemradio", { name: "按时间排序" }).click();
  await page.locator('[data-row-key^="session:recent:"]').first().waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("pi-web:sidebar-list-mode")), "recent");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-row-key^="session:recent:"]').first().waitFor();
  await brand.click();
  assert.equal(await page.getByRole("menuitemradio", { name: "按时间排序" }).getAttribute("aria-checked"), "true");
  await page.getByRole("menuitemradio", { name: "按项目分组" }).click();
  const projectToggle = page.locator(".session-tree-group > .session-tree-group-toggle").first();
  const projectRow = page.locator(`[data-row-key="session:group:${sessions[0].id}"]`);
  const secondRow = page.locator(`[data-row-key="session:group:${sessions[1].id}"]`);
  if (await projectToggle.getAttribute("aria-expanded") === "false") await projectToggle.click();
  const createProject = page.locator(".session-tree-section-action");
  const firstLink = projectRow.locator(".session-tree-main");
  const nextLink = page.locator(`[data-row-key="session:group:${sessions[1].id}"] .session-tree-main`);
  await firstLink.press("ArrowDown");
  assert.ok(await focused(nextLink));
  await page.keyboard.press("Tab");
  assert.ok(await focused(page.locator(".session-tree-quick-action").nth(1)));
  await page.keyboard.press("ArrowUp");
  assert.ok(await focused(firstLink));
  assert.equal(new URL(page.url()).searchParams.get("home"), "1", "moving focus leaves Home open");
  const sessionColumns = row => row.evaluate(el => {
    const box = el.getBoundingClientRect();
    const link = el.querySelector(".session-tree-main");
    const actionWidth = el.querySelector(".session-tree-actions")?.getBoundingClientRect().width ?? 0;
    return {
      left: box.left,
      width: box.width,
      height: box.height,
      title: el.querySelector(".session-tree-title").getBoundingClientRect().left,
      trailingEdge: link.getBoundingClientRect().right + actionWidth,
    };
  });
  const checkSessionColumns = async () => {
    if (await projectToggle.getAttribute("aria-expanded") === "false") await projectToggle.click();
    await page.mouse.move(0, 0);
    const project = await sessionColumns(projectRow);
    assert.deepEqual(await sessionColumns(secondRow), project, "adjacent session rows share the title column");
    for (const row of [projectRow, secondRow]) {
      assert.equal(await row.locator(".session-tree-meta").count(), 0, "an idle row leaves the trailing space to its title");
      assert.match(await row.locator(".session-tree-main").getAttribute("title"), / · .+(前|后)$/);
    }
    const projectLabel = await projectToggle.locator(".session-tree-group-name").boundingBox();
    assert.ok(project.title > projectLabel.x, "session titles are indented under their project");
    const sessionsPanel = await page.locator("#session-sidebar-panel-sessions").boundingBox();
    const list = await page.locator(".sidebar-sessions-view .session-tree-scroll").boundingBox();
    assert.ok(Math.abs(list.y + list.height - sessionsPanel.y - sessionsPanel.height) < 2, "no archive footer below the list");
  };
  const columns = async button => button.evaluate(el => {
    const icon = el.firstElementChild.getBoundingClientRect();
    const label = el.querySelector(".session-tree-group-name").getBoundingClientRect();
    const arrow = el.querySelector(".session-tree-disclosure-chevron")?.getBoundingClientRect();
    return { icon: Math.round(icon.x), label: Math.round(label.x), arrow: arrow && Math.round(arrow.x + arrow.width / 2) };
  });
  const checkCreateProjectColumn = async () => {
    const create = await createProject.boundingBox();
    assert.equal(Math.round(create.x + create.width / 2), (await columns(projectToggle)).arrow, "create button and disclosure chevrons share a column");
  };
  await checkCreateProjectColumn();
  const projectArrow = (await columns(projectToggle)).arrow;
  await projectToggle.hover();
  assert.equal((await columns(projectToggle)).arrow, projectArrow, "project actions do not move its arrow");
  const groupActions = page.locator(".session-tree-group").first().locator(".session-tree-group-action");
  await groupActions.first().click({ trial: true });
  await groupActions.last().click({ trial: true });
  const initialProjectExpanded = await projectToggle.getAttribute("aria-expanded");
  await projectToggle.press("Enter");
  assert.equal(await projectToggle.getAttribute("aria-expanded"), initialProjectExpanded === "true" ? "false" : "true");
  await projectToggle.press("Space");
  assert.equal(await projectToggle.getAttribute("aria-expanded"), initialProjectExpanded);
  await checkSessionColumns();
  await page.screenshot({ path: resolve(artifacts, "desktop.png") });

  const more = home.getByRole("button", { name: "查看更多", exact: true });
  await more.press("Enter");
  assert.equal(await home.locator(".home-session").count(), 16);
  await more.press("Space");
  assert.equal(await home.locator(".home-session").count(), 17);
  const less = home.getByRole("button", { name: "收起", exact: true });
  assert.equal(await less.evaluate(el => el === document.activeElement), true);
  await less.press("Enter");
  assert.equal(await home.locator(".home-session").count(), 8);
  assert.equal(await more.evaluate(el => el === document.activeElement), true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.locator(".workspace-sidebar-toggle").click();
  await projectToggle.waitFor({ state: "visible" });
  assert.ok(await page.locator(".workbench-settings-label").evaluateAll(labels =>
    labels.length === 5 && labels.every(label => parseFloat(getComputedStyle(label).fontSize) >= 12)));
  assert.equal(await home.locator(".home-session-time").first().evaluate(el => getComputedStyle(el).fontSize), "12px");
  await page.screenshot({ path: resolve(artifacts, "mobile-sidebar-dark.png"), animations: "disabled" });
  await checkCreateProjectColumn();
  assert.ok((await projectToggle.boundingBox()).x >= 0, "mobile disclosure stays inside the viewport");
  await checkSessionColumns();
  const search = page.locator(".sidebar-header .sidebar-search-toggle");
  await search.click();
  const sort = page.locator(".sidebar-search-sort");
  const sortLayout = () => sort.evaluate(button => {
    const label = document.createRange();
    label.selectNodeContents([...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()));
    return [button, label].map(item => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return [x, y, width, height];
    });
  });
  const originalSortLayout = await sortLayout();
  await sort.click();
  await page.locator('[data-row-key^="session:recent:"]').first().waitFor();
  assert.deepEqual(await sortLayout(), originalSortLayout, "showing the check keeps the sort label and button in place");
  await sort.click();
  await projectToggle.waitFor();
  assert.deepEqual(await sortLayout(), originalSortLayout, "hiding the check keeps the sort label and button in place");
  await search.click();
  await page.locator(".sidebar-overlay-backdrop").click({ position: { x: 380, y: 450 } });
  await more.click();
  assert.equal(await home.locator(".home-session").count(), 16);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: resolve(artifacts, "mobile-dark.png") });
  await home.locator(".home-session").nth(15).click();
  await page.waitForURL(`**/?session=${sessions[15].id}`);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => { document.documentElement.dataset.theme = "breeze"; });
  const selectedRow = page.locator(`[data-row-key="session:group:${sessions[15].id}"].is-selected`);
  const selectedLink = selectedRow.locator(".session-tree-main");
  const selectedMenu = selectedRow.locator(".session-tree-more-action");
  const quickArchive = selectedRow.locator(".session-tree-quick-action");
  await selectedLink.waitFor();
  await page.mouse.move(400, 60);
  // Clipped buttons stay focusable. Only the selected row keeps its menu at rest.
  const isClipped = button => button.evaluate(el => getComputedStyle(el).clipPath !== "none");
  assert.equal(await isClipped(projectRow.locator(".session-tree-more-action")), true);
  assert.equal(await isClipped(selectedMenu), false);
  assert.equal(await isClipped(quickArchive), true);
  const selectedAppearance = await selectedRow.evaluate(el => ({
    background: getComputedStyle(el).backgroundColor,
    weight: getComputedStyle(el.querySelector(".session-tree-title")).fontWeight,
  }));
  assert.notEqual(selectedAppearance.background, "rgba(0, 0, 0, 0)");
  assert.equal(selectedAppearance.weight, "600");
  await page.locator(".session-tree-inner").screenshot({ path: resolve(artifacts, "sidebar-breeze.png"), animations: "disabled" });
  await selectedRow.hover();
  assert.equal(await isClipped(quickArchive), false);
  assert.equal(await isClipped(selectedMenu), false);
  await page.mouse.move(400, 60);
  await selectedLink.press("ArrowRight");
  assert.equal(await isClipped(quickArchive), false);
  assert.equal(await isClipped(selectedMenu), false);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.equal(await selectedMenu.evaluate(el => el === document.activeElement), true, "Tab reaches the revealed menu");

  const another = "D:/other/recent-tasks";
  catalog = [...sessions.slice(0, 8), { ...sessions[8], cwd: another, projectRoot: another, projectKey: another }];
  await page.goto(`${base}/?home=1`, { waitUntil: "domcontentloaded" });
  await home.locator(".home-session-project").first().waitFor();
  assert.equal(await home.locator(".home-session-project").count(), 8, "a second project past the first page keeps project labels");
  catalog = sessions.slice(0, 2);
  await page.reload({ waitUntil: "domcontentloaded" });
  await home.locator(".home-session").first().waitFor();
  assert.equal(await home.locator(".home-session").count(), 2);
  assert.equal(await home.locator(".home-recent-more").count(), 0);
  catalog = [];
  await page.reload({ waitUntil: "domcontentloaded" });
  await home.locator(".home-empty").waitFor();
  assert.equal(await home.locator(".home-recent-more").count(), 0);
  assert.equal(await page.locator('[data-row-key="section-recents"]').count(), 0);
  assert.equal(commands.some(type => type === "prompt" || type === "abort"), false);
  assert.deepEqual(errors, []);
  console.log("PASS: project disclosure, keyboard and persisted sort; 8/16/17 recent tasks, stable focus, session links, short/empty lists and mobile/dark; no prompts/aborts or browser errors.");
} catch (error) {
  await page.screenshot({ path: resolve(artifacts, "failure.png") }).catch(() => {});
  console.error({ errors });
  throw error;
} finally {
  await context.close();
  await browser.close();
}

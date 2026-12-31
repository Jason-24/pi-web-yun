// Existing dev server, isolated APIs; never sends a real prompt or changes settings.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:30141";
const artifacts = resolve("test-results/composer-model");
mkdirSync(artifacts, { recursive: true });
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addInitScript(() => {
  localStorage.setItem("pi-locale", "zh-CN");
  // Keep both the idle and streaming sessions on the intercepted events route.
  Object.defineProperty(window, "SharedWorker", { value: undefined, configurable: true });
});
const page = await context.newPage();
const cwd = "D:/workspace/model-control";
const session = { id: "composer-model", path: "", cwd, projectRoot: cwd, projectKey: cwd, name: "模型与推理控件", firstMessage: "测试", messageCount: 1,
  created: "2026-10-29T00:00:00Z", modified: "2026-10-29T00:00:00Z" };
const models = [
  { provider: "fixture", id: "base", name: "DeepSeek V4.1 Flash" },
  { provider: "fixture", id: "mapped", name: "自定义推理模型" },
  { provider: "fixture", id: "plain", name: "无推理模型" },
  { provider: "fixture", id: "single", name: "单档推理模型" },
  { provider: "fixture", id: "three", name: "Jfclaw-1.0" },
  { provider: "fixture", id: "full", name: "完整推理模型" },
  ...Array.from({ length: 6 }, (_, i) => ({ provider: "fixture", id: `extra-${i}`, name: `Extra ${i}` })),
];
const capabilities = { "fixture:full": ["off", "minimal", "low", "medium", "high", "xhigh", "max"], "fixture:base": ["off", "low", "medium", "high"], "fixture:mapped": ["off", "low", "high", "max"], "fixture:plain": ["off"], "fixture:single": ["off", "high"], "fixture:three": ["off", "low", "high", "max"] };
let model = models[0];
let level = "low";
let defaultLevel = "medium";
let streaming = false;
const commands = [], writes = [], errors = [];
const state = () => ({ model: { provider: model.provider, id: model.id }, thinkingLevel: level, isStreaming: streaming, isPromptRunning: streaming });
page.on("pageerror", error => errors.push(error.message));
await context.route("**/api/**", async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const reply = json => route.fulfill({ json });
  if (path === "/api/models") return reply({ models: Object.fromEntries(models.map(item => [`${item.provider}/${item.id}`, item.name])), modelList: models,
    defaultModel: { provider: "fixture", modelId: "base" }, defaultThinkingLevel: defaultLevel, savedDefaultThinkingLevel: defaultLevel,
    thinkingLevels: capabilities, thinkingLevelMaps: { "fixture:mapped": { low: "quick", high: "turbo", max: null } }, thinkingLevelPins: {} });
  if (path === "/api/models/default") {
    const edit = request.postDataJSON();
    writes.push(edit);
    if ("thinkingLevel" in edit) defaultLevel = edit.thinkingLevel;
    return reply({ ok: true, defaultThinkingLevel: defaultLevel });
  }
  if (path === "/api/sessions") return reply({ sessions: [session], sessionListVersion: 1, runningSessionIds: streaming ? [session.id] : [], awaitingInputSessionIds: [] });
  if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: [cwd] } });
  if (path === "/api/agent/running") return reply({ runningSessionIds: streaming ? [session.id] : [], awaitingInputSessionIds: [], sessionUiStateRevision: 1, sessionListVersion: 1 });
  if (path === `/api/sessions/${session.id}`) return reply({ sessionId: session.id, info: session, tree: [], leafId: "user", filePath: "",
    context: { messages: [{ role: "user", content: "测试", timestamp: 1793232000000 }], entryIds: ["user"], hasMore: false,
      model: { provider: model.provider, modelId: model.id }, thinkingLevel: level } });
  if (path === `/api/sessions/${session.id}/state`) return reply({ state: state() });
  if (path.endsWith("/events")) return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "connected", isStreaming: streaming })}\n\n` });
  if (path.endsWith("/lease")) return reply({ running: streaming, awaitingInput: false, subagentsActive: false });
  if (path.startsWith("/api/agent/") && request.method() === "POST") {
    const command = request.postDataJSON(); commands.push(command);
    if (command.type === "set_thinking_level") level = command.level;
    if (command.type === "set_model") { model = models.find(item => item.id === command.modelId); level = capabilities[`fixture:${model.id}`]?.includes(level) ? level : capabilities[`fixture:${model.id}`]?.at(-1) ?? "medium"; }
    return reply({ success: true, data: command.type === "set_model" ? { provider: model.provider, id: model.id } : command.type === "get_state" ? state() : {} });
  }
  if (path.startsWith("/api/agent/")) return reply({ state: state() });
  if (path === "/api/cwd/validate") return reply({ valid: true, cwd, projectRoot: cwd, projectKey: cwd });
  if (path === "/api/home") return reply({ home: "C:/Users/test" });
  if (path === "/api/web-auth") return reply({ enabled: false });
  if (path === "/api/app-update") return reply({ latestVersion: "0.2.3" });
  if (path === "/api/worktrees") return reply({ projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] });
  if (path === "/api/project-trust") return reply({ cwd, trusted: true, requiresTrust: false, mcpServers: [] });
  return reply({});
});

const trigger = page.locator(".composer-model-trigger");
const card = page.getByRole("dialog", { name: "模型与推理强度", exact: true });
const choices = card.locator(".model-reasoning-choice");
const choice = level => card.locator(`.model-reasoning-choice[data-level="${level}"]`);
const preset = card.getByRole("switch", { name: "设为新会话默认值" });
const expectLevel = async expected => {
  await card.locator(`.model-reasoning-choice[data-level="${expected}"][aria-pressed="true"]`).waitFor();
  assert.equal(level, expected, "the session matches the highlighted level");
};
const barsInMotion = () => choices.evaluateAll(buttons => buttons.map(button =>
  [...button.querySelectorAll(".model-reasoning-wave i")].filter(bar => bar.getAnimations().some(effect => effect.playState === "running")).length));
// Let the tiles settle without stopping the infinite animation on their bars.
const settleTiles = () => choices.evaluateAll(buttons => Promise.all(
  buttons.flatMap(button => button.getAnimations().map(animation => animation.finished.catch(() => {}))),
));
const modelPicker = card.getByRole("button", { name: "选择模型", exact: true });
const chooseModel = async name => {
  await modelPicker.click();
  await page.getByRole("option", { name, exact: true }).click();
  await page.waitForFunction(name => document.querySelector(".composer-model-trigger")?.textContent.includes(name), name);
  await page.waitForFunction(() => !document.querySelector(".composer-model-trigger")?.hasAttribute("aria-busy"));
  assert.equal(await modelPicker.evaluate(el => el === document.activeElement), true);
};
try {
  await page.goto(`${base}/?session=${session.id}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await trigger.filter({ hasText: models[0].name }).waitFor();
  await page.locator(".chat-input-textarea").fill("保留这条草稿");
  const tools = page.getByRole("button", { name: "更改工具预设", exact: true });
  assert.equal(await tools.innerText(), "工具");
  assert.match(await tools.getAttribute("title"), /默认工具/);
  assert.deepEqual(await tools.evaluate(el => [getComputedStyle(el).borderWidth, getComputedStyle(el).backgroundColor]), ["0px", "rgba(0, 0, 0, 0)"]);
  await page.locator(".chat-composer-card").screenshot({ path: resolve(artifacts, "composer-footer.png") });
  await trigger.click();
  await card.waitFor();
  assert.equal(await card.getByRole("slider").count(), 0);
  assert.equal(await card.getByRole("button", { name: "自动", exact: true }).count(), 0);
  assert.deepEqual(await choices.allTextContents(), ["关闭", "低", "中", "高"]);
  await expectLevel("low");
  assert.deepEqual(await barsInMotion(), [0, 11, 0, 0]);
  const requestsBefore = commands.filter(c => c.type === "set_thinking_level").length;
  await choice("high").hover();
  assert.equal(commands.filter(c => c.type === "set_thinking_level").length, requestsBefore);
  await choice("low").press("ArrowRight");
  await expectLevel("medium");
  assert.equal(commands.filter(c => c.type === "set_thinking_level").length, requestsBefore + 1);
  assert.equal(await preset.isChecked(), true);
  await choice("medium").press("Home");
  await expectLevel("off");
  assert.deepEqual(await barsInMotion(), [0, 0, 0, 0]);
  await choice("off").press("End");
  await expectLevel("high");
  await card.getByRole("button", { name: "恢复默认推理强度", exact: true }).click();
  await expectLevel("medium");
  assert.equal(writes.length, 0);
  await choice("high").click();
  await expectLevel("high");
  await preset.click();
  await card.locator('[role="switch"][aria-checked="true"]').waitFor();
  assert.equal(writes.at(-1).thinkingLevel, "high");
  await page.screenshot({ path: resolve(artifacts, "desktop.png") });
  await card.screenshot({ path: resolve(artifacts, "card.png") });
  await preset.click();
  await card.locator('[role="switch"][aria-checked="false"]').waitFor();
  assert.equal(writes.at(-1).thinkingLevel, null);
  await expectLevel("high");
  await chooseModel("自定义推理模型");
  assert.deepEqual(await choices.allTextContents(), ["关闭", "quick", "turbo"]);
  await choice("low").click();
  await expectLevel("low");
  assert.match(await trigger.textContent(), /quick/);
  const reasoningLayout = () => page.evaluate(() => {
    const selectors = [".model-reasoning-card", ".model-reasoning-choices", ".composer-model-trigger",
      ".chat-composer-options", ".chat-composer-card", ".user-message-bubble"];
    return selectors.map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return [selector, x, y, width, height];
    });
  });
  const mappedLayout = await reasoningLayout();
  await choice("off").click();
  await expectLevel("off");
  assert.deepEqual(await reasoningLayout(), mappedLayout, "removing the mapping hint keeps the menu and chat in place");
  await choice("high").click();
  await expectLevel("high");
  assert.match(await trigger.textContent(), /turbo/);
  assert.deepEqual(await reasoningLayout(), mappedLayout, "renamed levels share one stable slot in the composer");
  await chooseModel("Jfclaw-1.0");
  assert.deepEqual(await choices.allTextContents(), ["关闭", "低", "高", "最高"]);
  await choice("low").click();
  await expectLevel("low");
  await page.mouse.move(0, 0);
  await settleTiles();
  await card.screenshot({ path: resolve(artifacts, "four-levels.png") });
  const heights = await choice("low").locator("i").evaluateAll(bars => bars.map(bar => bar.getBoundingClientRect().height));
  await page.waitForFunction(previous => [...document.querySelectorAll('[data-level="low"] .model-reasoning-wave i')]
    .some((bar, i) => Math.abs(bar.getBoundingClientRect().height - previous[i]) > 0.5), heights);
  await choice("max").click();
  await expectLevel("max");
  assert.deepEqual(await barsInMotion(), [0, 0, 0, 11]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => [...document.querySelectorAll(".model-reasoning-wave i")].every(bar => !bar.getAnimations().length));
  assert.deepEqual(await barsInMotion(), [0, 0, 0, 0]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await chooseModel("完整推理模型");
  assert.deepEqual(await choices.allTextContents(), ["关闭", "低", "高", "最高"]);
  await card.getByRole("button", { name: "更多档位" }).click();
  assert.deepEqual(await choices.allTextContents(), ["关闭", "最低", "低", "中", "高", "超高", "最高"]);
  await choice("minimal").click();
  await expectLevel("minimal");
  await card.getByRole("button", { name: "收起" }).click();
  assert.equal(await choices.count(), 4);
  await expectLevel("minimal");
  await chooseModel("单档推理模型");
  assert.deepEqual(await choices.allTextContents(), ["关闭", "高"]);
  await chooseModel("无推理模型");
  assert.equal(await choices.count(), 0);
  assert.equal(await trigger.locator(".model-reasoning-level").textContent(), "关闭");
  await card.getByText("此模型不支持调节推理强度。", { exact: true }).waitFor();
  await chooseModel("DeepSeek V4.1 Flash");
  await modelPicker.click();
  await page.getByRole("textbox", { name: "筛选模型…", exact: true }).fill("自定义");
  await page.keyboard.press("Escape");
  assert.equal(await card.isVisible(), true, "first Escape closes the nested picker");
  await page.keyboard.press("Escape");
  assert.equal(await card.count(), 0);
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator(".chat-input-textarea").inputValue(), "保留这条草稿");

  streaming = true;
  await page.reload({ waitUntil: "domcontentloaded" });
  await trigger.click();
  assert.equal(await modelPicker.isEnabled(), true, "models remain editable mid-run");
  await chooseModel("DeepSeek V4.1 Flash");
  assert.equal(commands.at(-1).type, "set_model");
  assert.equal(await choice("high").isEnabled(), true, "reasoning remains editable mid-run");
  await choice("low").click();
  await expectLevel("low");
  assert.equal(commands.at(-1).type, "set_thinking_level");
  await page.keyboard.press("Escape");
  assert.equal(commands.some(command => command.type === "abort"), false);

  streaming = false;
  await page.evaluate(() => localStorage.setItem("pi-theme", "dark"));
  model = models.find(item => item.id === "three");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await trigger.click();
  const bounds = await card.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y >= 0 && bounds.y + bounds.height <= 844);
  await choice("max").click();
  await expectLevel("max");
  await page.mouse.move(0, 0);
  await settleTiles();
  await page.screenshot({ path: resolve(artifacts, "mobile-dark.png") });
  await card.screenshot({ path: resolve(artifacts, "four-levels-dark.png") });
  await page.setViewportSize({ width: 320, height: 660 });
  await page.waitForFunction(() => document.querySelector(".composer-model-card")?.getBoundingClientRect().right <= 312);
  assert.equal(await choices.evaluateAll(items => items.every(el => el.offsetWidth >= 44 && el.scrollWidth <= el.clientWidth)), true);
  await page.setViewportSize({ width: 390, height: 844 });
  await modelPicker.click();
  const filter = page.getByRole("textbox", { name: "筛选模型…", exact: true });
  await filter.fill("DeepSeek");
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    Object.defineProperty(viewport, "height", { configurable: true, get: () => 350 });
    Object.defineProperty(viewport, "offsetTop", { configurable: true, get: () => 70 });
    viewport.dispatchEvent(new Event("resize"));
  });
  await page.waitForFunction(() => {
    const filter = document.querySelector('.model-selector input');
    const list = document.querySelector('.model-selector [role="listbox"]');
    if (!filter || !list || document.activeElement !== filter) return false;
    const rect = list.getBoundingClientRect(), viewport = window.visualViewport;
    return rect.top >= viewport.offsetTop && rect.bottom <= viewport.offsetTop + viewport.height;
  });
  assert.equal(await filter.inputValue(), "DeepSeek");
  await page.screenshot({ path: resolve(artifacts, "mobile-keyboard.png") });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    delete window.visualViewport.height; delete window.visualViewport.offsetTop;
    window.visualViewport.dispatchEvent(new Event("resize"));
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(commands.some(command => command.type === "prompt" || command.type === "abort"), false);
  assert.deepEqual(errors, []);
  console.log("PASS: animated four-level picker, reduced motion, sparse/mapped/extra levels, live reset and default save/clear, model changes, draft and Escape focus, mid-run reasoning, mobile/dark/keyboard; no prompts/aborts or browser errors.");
} catch (error) {
  await page.screenshot({ path: resolve(artifacts, "failure.png") }).catch(() => {});
  console.error({ model, level, commands: commands.slice(-5), errors });
  throw error;
} finally { await context.close(); await browser.close(); }

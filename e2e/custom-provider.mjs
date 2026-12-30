// A real Settings page with in-memory API fixtures. Never sends credentials or probes to a provider.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
const out = "test-results/model-setup";
await mkdir(out, { recursive: true });
const catalog = [
  { id: "deepseek-v3.2", name: "DeepSeek V3.2", reasoning: true, contextWindow: 128000 },
  { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", reasoning: true, input: ["text", "image"], contextWindow: 200000 },
  { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", input: ["text", "image"], contextWindow: 1000000 },
  { id: "qwen3-coder", name: "Qwen3 Coder", contextWindow: 256000 },
  { id: "gpt-4.1", name: "GPT-4.1", input: ["text", "image"], contextWindow: 1000000 },
];
try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 960 : 844 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
    await context.addInitScript(() => {
      localStorage.setItem("pi-locale", "zh-CN");
      localStorage.setItem("pi-theme", "dark");
    });
    let config = { providers: { studio: { models: [{ id: "base" }], baseUrl: "https://old.example.com/v1" } } };
    let selected = { provider: "studio", modelId: "base" };
    const discoveries = [], probes = [], probedModels = [], saves = [], errors = [], scopeChanges = [];
    let pauseProbe = false;
    let resume;
    const paused = new Promise(resolve => { resume = resolve; });
    const fail = width === 390;
    await context.route("**/api/**", async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      const providers = Object.entries(config.providers).map(([id, entry]) => ({
        id, name: id, kind: "custom", enabledCount: entry.models.length,
        models: entry.models.map(m => ({ ...m, name: m.name || m.id, enabled: true, ref: id + "/" + m.id })),
      }));
      const modelList = providers.flatMap(p => p.models.map(m => ({ ...m, provider: p.id })));
      if (path === "/api/models/default") {
        const body = request.postDataJSON();
        selected = { provider: body.provider, modelId: body.modelId };
        return reply({ ok: true });
      }
      if (path === "/api/models") return reply({ models: {}, modelList, defaultModel: selected, savedDefaultThinkingLevel: "high" });
      if (path === "/api/models-config") {
        if (request.method() === "GET") return reply(config);
        config = request.postDataJSON();
        saves.push(config);
        return reply({ success: true });
      }
      if (path === "/api/models-config/discover") {
        const { provider, providerName } = request.postDataJSON();
        discoveries.push(providerName);
        assert.equal(provider.models, undefined);
        if (providerName === "custom-api-localhost") {
          assert.equal(provider.baseUrl, "https://api-localhost/v1");
          assert.equal(provider.apiKey, undefined);
          return reply({ models: catalog });
        }
        assert.equal(providerName, "custom-relay-example-com");
        assert.equal(provider.api, "openai-completions");
        assert.equal(provider.apiKey, "layout-only-demo-key");
        return reply({ models: catalog, endpoint: provider.baseUrl + "/models" });
      }
      if (path === "/api/models-config/test") {
        const body = request.postDataJSON();
        probes.push(body.model.id);
        probedModels.push(body.model);
        if (pauseProbe) await paused;
        if (fail && body.model.id === catalog[0].id) return reply({ ok: false, error: "此模型不可用" });
        return reply({ ok: true, latencyMs: 240 });
      }
      if (path === "/api/models/enabled") {
        if (request.method() === "PUT") scopeChanges.push(request.postDataJSON());
        return reply({ providers, allEnabled: width === 1440, patterns: width === 1440 ? null : ["studio/*"], stalePatterns: [],
          enabledTotal: modelList.length, availableTotal: modelList.length, scope: width === 390 ? "project" : "global", editable: width !== 390 });
      }
      if (path === "/api/auth/providers") return reply({ oauthProviders: [], apiKeyProviders: [] });
      if (path === "/api/sessions") return reply({ sessions: [], runningSessionIds: [], awaitingInputSessionIds: [] });
      if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {} } });
      if (path === "/api/home") return reply({ home: "C:/Users/test" });
      return reply({});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.goto(process.env.E2E_URL || "http://127.0.0.1:30141/", { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.waitForTimeout(900);
      const button = (root, name) => root.getByRole("button", { name, exact: true }).filter({ visible: true });
      const side = button(page, "显示侧边栏");
      if (await side.isVisible()) await side.click();
      await button(page, "设置").click();
      const settings = page.getByRole("region", { name: "设置", exact: true });
      await button(settings, "模型").click();
      await button(settings, "studio").waitFor();
      if (width === 1440) {
        await button(settings, "studio").click();
        await settings.getByLabel("Base URL", { exact: true }).fill("https://unsaved.example.com/v1");
        await settings.locator(".config-back").click();
      }
      const add = async () => {
        await button(settings, "添加服务商").first().click();
        await page.getByText("OpenAI / Anthropic 兼容端点", { exact: true }).click();
      };
      assert.equal(discoveries.length, 0);
      const form = page.locator("dialog.provider-setup");
      const click = label => button(form, label).click();
      const quick = settings.locator(".model-connect");
      await button(quick, "获取模型").click();
      await quick.getByRole("alert").waitFor();
      assert.equal(discoveries.length, 0);
      await quick.getByLabel("API 地址").fill("https://relay.example.com/v1");
      await quick.getByLabel("API Key", { exact: true }).fill("layout-only-demo-key");
      await button(quick, "获取模型").click();
      await form.getByLabel(catalog[0].id, { exact: true }).check();
      await form.getByLabel(catalog[1].id, { exact: true }).check();
      await page.mouse.move(1, 1);
      await page.waitForTimeout(220);
      const checkFit = () => form.evaluate(root => [root, root.querySelector(".setup-content"), root.querySelector(".setup-foot")]
        .every(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
      await form.screenshot({ path: `${out}/live-${width}.png` });
      assert.ok(await checkFit());
      assert.equal(discoveries.length, 1);
      assert.equal(saves.length, 0);
      assert.equal(probes.length, 0);
      await form.getByRole("searchbox").fill("gemini");
      assert.equal(await form.locator(".setup-row").count(), 1);
      await form.getByRole("searchbox").fill("");
      await click("只看已选 · 2");
      assert.equal(await form.locator(".setup-row").count(), 2);
      await form.locator(".setup-row button").first().click();
      await form.locator(".model-field-pair input").nth(1).fill("DeepSeek V3.2 · 开发");
      await click("应用并选中");
      await click("测试并保存");
      if (fail) {
        await form.getByText("此模型不可用").waitFor();
        assert.equal(saves.length, 0);
        await click("仅保存通过的 1 个模型");
      }
      const saved = form.locator(".setup-saved");
      await saved.waitFor();
      assert.deepEqual(probes, catalog.slice(0, 2).map(m => m.id));
      const added = config.providers["custom-relay-example-com"];
      assert.equal(added.models.length, fail ? 1 : 2);
      assert.equal(added.models[0].name, fail ? catalog[1].name : "DeepSeek V3.2 · 开发");
      assert.deepEqual(added.models.at(-1).input, ["text", "image"]);
      assert.equal(saves.length, 1);
      assert.equal(config.providers.studio.baseUrl, "https://old.example.com/v1", "other edits must remain drafts");
      await form.locator(".setup-row button").first().click();
      assert.equal(scopeChanges.length, width === 320 ? 1 : 0);
      if (width === 320) assert.equal(scopeChanges[0].provider, "custom-relay-example-com");
      await form.locator('.setup-row button[aria-pressed="true"]').waitFor();
      await page.mouse.move(1, 1);
      assert.equal(selected.modelId, added.models[0].id);
      await form.screenshot({ path: `${out}/saved-live-${width}.png` });
      await click("完成");
      await button(settings, "custom-relay-example-com").waitFor();
      assert.equal(await settings.locator("#settings-default-model").inputValue(), JSON.stringify([selected.provider, selected.modelId]));
      if (width === 1440) {
        await button(settings, "studio").click();
        assert.equal(await settings.getByLabel("Base URL", { exact: true }).inputValue(), "https://unsaved.example.com/v1");
        await settings.locator(".config-back").click();
        await add();
        await form.getByLabel("Base URL", { exact: true }).fill("https://manual.example.com/v1");
        await click("手动添加");
        const manual = form.locator(".setup-manual").first();
        const draft = { id: "my-vision-model", name: "视觉模型", contextWindow: 128000, maxTokens: 8192, reasoning: true, input: ["text", "image"] };
        await manual.getByLabel("Model ID", { exact: true }).fill(draft.id);
        await manual.getByLabel("显示名称").fill(draft.name);
        const contextSize = manual.getByLabel("上下文窗口（tokens）");
        await contextSize.fill("0");
        await manual.getByRole("alert").waitFor();
        assert.equal(await button(form, "添加模型").isDisabled(), true);
        assert.equal(await button(form, "测试并保存").isDisabled(), true);
        await contextSize.fill(String(draft.contextWindow));
        await manual.getByLabel("最大输出 tokens").fill(String(draft.maxTokens));
        await manual.getByLabel("推理 / 思考").check();
        await manual.getByLabel("图片输入").check();
        await click("模型参数");
        assert.equal(await contextSize.isVisible(), false);
        await click("模型参数");
        assert.equal(await contextSize.inputValue(), String(draft.contextWindow));
        await page.evaluate(() => {
          document.documentElement.classList.remove("dark");
          document.documentElement.dataset.theme = "light";
        });
        await page.mouse.move(1, 1);
        await form.locator(".setup-head h2").click();
        await page.waitForTimeout(280);
        await form.screenshot({ path: out + "/manual-light.png", scale: "css" });
        assert.ok(await checkFit());
        const full = manual.locator(".setup-full-settings");
        const originalInput = await manual.getByLabel("Model ID", { exact: true }).elementHandle();
        assert.equal(await full.isVisible(), false);
        await click("完整设置");
        await full.waitFor();
        assert.equal(await originalInput.evaluate(el => el.isConnected), true, "the basic fields stay mounted");
        assert.equal(await form.getByLabel("Base URL", { exact: true }).inputValue(), "https://manual.example.com/v1");
        assert.equal(await button(form, "完成").count(), 0);
        assert.equal(await button(form, "添加模型").isVisible(), true);
        assert.equal(await button(form, "完整设置").getAttribute("aria-expanded"), "true");
        const api = full.getByLabel("API 覆盖");
        await api.selectOption("openai-responses");
        draft.api = "openai-responses";
        await contextSize.fill("12x");
        await api.selectOption("openai-completions");
        assert.equal(await contextSize.inputValue(), "12x", "advanced edits must not clear unfinished token fields");
        await contextSize.fill(String(draft.contextWindow));
        await api.selectOption(draft.api);
        await page.mouse.move(1, 1);
        await form.locator(".setup-content").evaluate(node => { node.scrollTop = 0; });
        await form.screenshot({ path: out + "/manual-inline-light.png", scale: "css" });
        assert.ok(await checkFit());
        await full.getByRole("button", { name: /添加请求头/ }).click();
        const header = full.getByPlaceholder("Header-Name");
        await header.fill("X-Demo");
        await click("完整设置");
        assert.equal(await full.isVisible(), false);
        await click("完整设置");
        assert.equal(await api.inputValue(), draft.api);
        assert.equal(await header.inputValue(), "X-Demo", "incomplete header rows survive collapse");
        await full.getByPlaceholder("value", { exact: true }).fill("sample");
        draft.headers = { "X-Demo": "sample" };
        const sampling = full.locator("textarea").first();
        await sampling.fill("{");
        await click("测试并保存");
        await form.getByRole("alert").waitFor();
        assert.equal(probes.length, 2, "invalid settings must not reach a probe");
        await click("完整设置");
        await click("再加一个模型");
        const activeFields = form.locator(".setup-manual:visible");
        const rows = form.locator(".setup-draft-toggle");
        assert.equal(await rows.count(), 2);
        const newId = activeFields.getByLabel("Model ID", { exact: true });
        await newId.fill(draft.id + " ");
        await activeFields.getByRole("alert").waitFor();
        assert.equal(await button(form, "测试并保存").isDisabled(), true);
        assert.equal(await activeFields.getByLabel("最大输出 tokens").inputValue(), "");
        await newId.fill("deepseek-chat");
        await activeFields.getByLabel("显示名称").fill("DeepSeek Chat");
        await activeFields.getByLabel("上下文窗口（tokens）").fill("64000");
        await click("测试并保存");
        await sampling.waitFor();
        assert.equal(await rows.first().getAttribute("aria-expanded"), "true", "open the row with invalid advanced settings");
        assert.equal(await sampling.inputValue(), "{");
        assert.equal(probes.length, 2);
        await sampling.fill('{ "temperature": 0.2 }');
        draft.samplingParams = { temperature: 0.2 };
        await click("完整设置");
        assert.equal(await contextSize.inputValue(), String(draft.contextWindow));
        await click("再加一个模型");
        await newId.fill("will-remove");
        await click("再加一个模型");
        await newId.fill("gemini-pro");
        await activeFields.getByLabel("显示名称").fill("Gemini Pro");
        await activeFields.getByLabel("上下文窗口（tokens）").fill("1000000");
        await activeFields.getByLabel("最大输出 tokens").fill("32768");
        await activeFields.getByLabel("图片输入").check();
        await click("移除 · will-remove");
        assert.equal(await rows.count(), 3);
        assert.equal(await newId.inputValue(), "gemini-pro");
        await rows.nth(1).click();
        assert.equal(await newId.inputValue(), "deepseek-chat");
        await rows.last().click();
        await page.mouse.move(1, 1);
        await form.locator(".setup-content").evaluate(el => { el.scrollTop = 0; });
        await form.screenshot({ path: out + "/manual-batch-light.png", scale: "css" });
        assert.ok(await checkFit());
        await page.evaluate(() => {
          document.documentElement.classList.add("dark");
          document.documentElement.dataset.theme = "dark";
        });
        pauseProbe = true;
        const probeStarted = page.waitForRequest("**/api/models-config/test");
        await click("测试并保存");
        await probeStarted;
        assert.deepEqual(probedModels.at(-1), draft);
        await click("取消");
        resume();
        await page.keyboard.press("Escape");
        await button(page, "继续编辑").click();
        assert.equal(saves.length, 1, "a cancelled probe cannot save its draft");
        await click("添加所选模型（3）");
        await form.waitFor({ state: "detached" });
        await settings.locator('.models-quick-row[data-added]').getByText(draft.name).waitFor();
        assert.deepEqual(saves[1].providers["custom-manual-example-com"].models, [
          draft,
          { id: "deepseek-chat", name: "DeepSeek Chat", contextWindow: 64000 },
          { id: "gemini-pro", name: "Gemini Pro", contextWindow: 1000000, maxTokens: 32768, input: ["text", "image"] },
        ]);
        assert.equal(probes.length, 3, "Save only sends no test");
      }
      const group = settings.locator(".models-sidebar-group").filter({ hasText: "custom-relay-example-com" });
      const initial = added.models;
      await button(group, "获取模型").click();
      await form.getByLabel(catalog[2].id, { exact: true }).check();
      assert.equal(await form.locator(".setup-row").count(), catalog.length - initial.length);
      assert.equal(await form.getByLabel("Base URL", { exact: true }).count(), 0);
      assert.equal(discoveries.length, 2);
      const before = probes.length;
      await click("添加所选模型（1）");
      await form.waitFor({ state: "detached" });
      await group.locator(".models-quick-row[data-added]").waitFor();
      if (width === 390) assert.equal(scopeChanges.length, 0, "project scope stays read-only");
      assert.equal(probes.length, before);
      assert.deepEqual(config.providers["custom-relay-example-com"], { ...added, models: [...initial, catalog[2]] });
      assert.equal(config.providers.studio.baseUrl, "https://old.example.com/v1");
      const star = group.locator(".models-quick-row").last().locator(".models-default-star");
      await star.click();
      await group.locator('.models-quick-row').last().locator('[aria-pressed="true"]').waitFor();
      assert.equal(selected.modelId, catalog[2].id);
      assert.equal(await settings.locator("#settings-default-model").inputValue(), JSON.stringify([selected.provider, selected.modelId]));
      if (width === 1440) {
        await button(settings, "放弃更改").click();
      }
      await page.mouse.move(1, 1);
      const sidebar = settings.locator(".config-sidebar:visible");
      await sidebar.evaluate(el => { el.scrollTop = 0; });
      await group.locator("[data-added]").waitFor({ state: "detached" });
      await page.waitForTimeout(300);
      assert.ok(await sidebar.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await sidebar.screenshot({ path: `${out}/home-${width}.png`, scale: "css" });
      await button(group, "+ 手动添加").click();
      const manualId = form.getByLabel("Model ID", { exact: true });
      await manualId.fill(catalog[2].id);
      await manualId.press("Enter");
      await form.getByRole("alert").waitFor();
      assert.equal(discoveries.length, 2);
      await manualId.fill("manual-second");
      const extra = width === 320 ? {} : { maxTokens: 4096, reasoning: true };
      if (extra.maxTokens) {
        await form.getByLabel("最大输出 tokens").fill(String(extra.maxTokens));
        await form.getByLabel("推理 / 思考").check();
      }
      await page.mouse.move(1, 1);
      await form.screenshot({ path: out + "/manual-" + width + ".png", scale: "css" });
      assert.ok(await checkFit());
      await click("完整设置");
      await form.locator(".setup-full-settings").waitFor();
      assert.ok(await checkFit(), "the expanded settings fit on a narrow screen");
      await form.screenshot({ path: out + "/manual-inline-" + width + ".png", scale: "css" });
      await click("完整设置");
      await click("再加一个模型");
      const nextRow = form.locator(".setup-manual:visible");
      await nextRow.getByLabel("Model ID", { exact: true }).fill("manual-third");
      await nextRow.getByLabel("最大输出 tokens").fill("8192");
      assert.ok(await checkFit());
      await page.mouse.move(1, 1);
      await form.screenshot({ path: out + "/manual-batch-" + width + ".png", scale: "css" });
      await click("添加所选模型（2）");
      await form.waitFor({ state: "detached" });
      assert.deepEqual(config.providers["custom-relay-example-com"].models, [
        ...initial, catalog[2], { id: "manual-second", ...extra }, { id: "manual-third", maxTokens: 8192 },
      ]);
      assert.equal(probes.length, before);
      await quick.getByLabel("API 地址").fill("https://api-localhost/v1");
      await quick.getByLabel("API Key", { exact: true }).press("Enter");
      await form.getByLabel(catalog[3].id, { exact: true }).check();
      await click("手动添加");
      await nextRow.getByLabel("Model ID", { exact: true }).fill("extra-a");
      await click("再加一个模型");
      await nextRow.getByLabel("Model ID", { exact: true }).fill("extra-b");
      await click("添加所选模型（3）");
      await form.waitFor({ state: "detached" });
      await settings.locator('.models-quick-row[data-added]').getByText(catalog[3].name).waitFor();
      assert.equal(probes.length, before, "quick add never probes a model implicitly");
      assert.deepEqual(config.providers["custom-api-localhost"].models, [catalog[3], { id: "extra-a" }, { id: "extra-b" }]);
      assert.equal(await quick.getByLabel("API Key", { exact: true }).inputValue(), "");
      if (fail) {
        const priorModels = config.providers["custom-relay-example-com"].models;
        const priorWrites = saves.length;
        await button(group, "+ 手动添加").click();
        await nextRow.getByLabel("Model ID", { exact: true }).fill(catalog[0].id);
        await click("再加一个模型");
        await nextRow.getByLabel("Model ID", { exact: true }).fill("manual-fourth");
        await click("测试并保存");
        await form.locator(".setup-draft-toggle").first().getByText("此模型不可用").waitFor();
        assert.deepEqual(probes.slice(before), [catalog[0].id, "manual-fourth"]);
        assert.equal(saves.length, priorWrites);
        await click("仅保存通过的 1 个模型");
        await saved.waitFor();
        assert.deepEqual(config.providers["custom-relay-example-com"].models, [...priorModels, { id: "manual-fourth" }]);
        assert.equal(saves.length, priorWrites + 1);
        await click("完成");
      }
      assert.deepEqual(errors, []);
      console.log(`PI-YUN model setup passed at ${width}px`);
    } catch (err) {
      await page.screenshot({ path: `${out}/failure-${width}.png` });
      console.log(errors);
      throw err;
    } finally { await context.close(); }
  }
} finally { await browser.close(); }

import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openProviderSettings, openSettings } from "./settings.mjs";
import { replyToWorkspace } from "./settings-workspace-fixture.mjs";

const browser = await chromium.launch({ headless: true, channel: process.env.E2E_BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : undefined) });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: "en-US", reducedMotion: "reduce" });
const page = await context.newPage();
let authFailure = true;
let emptyModels = false;
const configs = [];
const resyncs = [];
let holdSave;
await context.addInitScript(() => localStorage.setItem("pi-locale", "en"));
await context.route("**/api/**", async (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/api/models") return route.fulfill({ json: { modelList: emptyModels ? [] : [{ provider: "relay", id: "first", name: "First" }, { provider: "relay", id: "second", name: "Second" }], defaultModel: { provider: "relay", modelId: "first" }, savedDefaultThinkingLevel: "medium", models: {} } });
  if (path === "/api/models-config" && route.request().method() === "PUT") {
    configs.push(route.request().postDataJSON());
    if (holdSave) await holdSave;
    return route.fulfill({json:{success:true}});
  }
  if (path === "/api/models-config") return route.fulfill({ json: { providers: { relay: { models: [{ id: "first" }, { id: "second" }] } } } });
  if (path === "/api/auth/providers") return authFailure
    ? route.fulfill({status:500,json:{error:"Provider read failure"}})
    : route.fulfill({json:{oauthProviders:[],apiKeyProviders:[{id:"deepseek",displayName:"DeepSeek",configured:true,modelCount:2}]}});
  if (path === "/api/models/enabled" && route.request().method() === "PUT") resyncs.push(route.request().postDataJSON());
  if (path === "/api/models/enabled") return route.fulfill({ json: { allEnabled: true, patterns: null, stalePatterns: [], enabledTotal: 2, availableTotal: 2, scope: "global", editable: true, providers: [] } });
  return replyToWorkspace(path, route.request(), json => route.fulfill({ json }));
});
try {
 await page.goto(`${process.env.E2E_URL || "http://127.0.0.1:30141"}/?home=1`,{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole('button',{name:'Open project',exact:true}).waitFor();
 const settings=await openSettings(page,'Models');
 const notice=settings.locator('.models-load-notice');
 await notice.waitFor();
 authFailure=false;
 await notice.getByRole('button',{name:'Refresh',exact:true}).click();
 await notice.waitFor({state:'detached'});
 const deepseek=settings.locator('.config-sidebar-item[aria-label="DeepSeek"]');
 await deepseek.click();
 authFailure=true;
 await settings.locator('.config-detail .config-secret-input').fill('fixture-only-key');
 await settings.locator('.config-detail').getByRole('button',{name:'Save',exact:true}).click();
 await notice.waitFor();
 assert.equal(await deepseek.count(),1,'A failed refresh preserves the loaded provider');
 authFailure=false;
 await notice.getByRole('button',{name:'Refresh',exact:true}).click();
 await notice.waitFor({state:'detached'});
 await settings.locator('.config-back').click();
 await openProviderSettings(page,settings,'relay');
 const baseUrl=settings.locator(".config-field-label").filter({hasText:/^Base URL$/}).locator("..").locator("input");
 await baseUrl.fill('https://fixture.invalid/v1');
 const footer=settings.locator('.config-footer');
 emptyModels=true;
 // An edit saves itself: Saving, then Saved, and the next edit saves again.
 await footer.getByText(/^Saving/).waitFor();
 await footer.getByText(/^Saved/).waitFor();
 assert.equal(await footer.getByRole('button',{name:'Save',exact:true}).count(),0,'There is no Save button');
 const pending = page.waitForRequest(r => r.url().endsWith('/api/models-config') && r.method() === 'PUT');
 let release;
 holdSave = new Promise(resolve => { release = resolve; });
 await baseUrl.fill('https://fixture.invalid/v2');
 await pending;
 const providerId = settings.getByLabel('Provider ID', { exact: true });
 const rename = settings.getByRole('button', { name: 'Rename', exact: true });
 await providerId.fill('relay-new');
 assert.equal(await rename.isDisabled(), true);
 await providerId.press('Enter');
 await baseUrl.fill('https://fixture.invalid/v3');
 release();
 const synced = page.waitForResponse(r => r.url().endsWith('/api/models/enabled') && r.request().method() === 'PUT' && r.request().postDataJSON().renames?.length > 0);
 await rename.click();
 await synced;
 await footer.getByText(/^Saved/).waitFor();
 assert.equal(configs[1].providers.relay.baseUrl, 'https://fixture.invalid/v2');
 assert.equal(configs[2].providers['relay-new'].baseUrl, 'https://fixture.invalid/v3');
 assert.deepEqual(resyncs.map(body => body.renames), [[], [], [{ from: 'relay', to: 'relay-new' }]]);

 // Reverting during a PUT looks clean against the old snapshot. Closing must
 // wait for that write, then compare the draft with what was actually saved.
 const nextWrite = page.waitForRequest(r => r.url().endsWith('/api/models-config') && r.method() === 'PUT');
 holdSave = new Promise(resolve => { release = resolve; });
 await baseUrl.fill('https://fixture.invalid/v4');
 await nextWrite;
 await baseUrl.fill('https://fixture.invalid/v3');
 await settings.locator('.settings-workspace-back').click();
 assert.ok(await settings.isVisible(), 'An in-flight write cannot silently lose a reverted edit');
 release();
 const discard = page.getByRole('dialog', { name: 'Discard unsaved settings?' });
 await discard.waitFor();
 await page.waitForTimeout(900); // Past the autosave delay while the decision is pending.
 assert.equal(configs.length, 4, 'Confirming discard pauses autosave');
 await discard.getByRole('button', { name: 'Keep editing' }).click();
 await footer.getByText(/^Saved/).waitFor();
 assert.equal(configs[4].providers['relay-new'].baseUrl, 'https://fixture.invalid/v3');

 await page.locator('.workbench-home-button').hover();
 const session = page.locator('[data-sidebar-peek] .session-tree-session a').first();
 await session.waitFor({timeout:5000});
 await baseUrl.fill('https://fixture.invalid/sidebar');
 await session.click();
 await discard.waitFor({timeout:5000});
 await discard.getByRole('button', { name: 'Keep editing' }).click();
 assert.equal(await baseUrl.inputValue(), 'https://fixture.invalid/sidebar');
 assert.equal(new URL(page.url()).searchParams.get('session'), null);

 await baseUrl.fill('https://fixture.invalid/discard');
 await page.locator('.workbench-home-button').click();
 await discard.waitFor();
 await page.waitForTimeout(900);
 await discard.getByRole('button', { name: 'Discard and close' }).click();
 await settings.waitFor({state:'hidden'});
 assert.equal(configs.length, 5, 'Leaving through the rail discards the pending edit without a PUT');
 await openSettings(page, 'Models');
 await settings.getByText('No models are available. Configure a provider first, then try again.',{exact:true}).waitFor();
 await settings.locator('.model-defaults-empty').getByRole('button',{name:'Add provider',exact:true}).click();
 await page.getByRole('dialog').waitFor();
 console.log('PASS: initial error recovery, preserved provider list, autosaved edits, and actionable empty defaults.');
} finally {await browser.close();}

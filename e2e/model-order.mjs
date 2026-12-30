import assert from "node:assert/strict";
import { closeSettings, openSettings } from "./settings.mjs";

export async function checkModelOrder(page) {
  const initial = { providers: {
    "order-relay": { baseUrl: "https://example.invalid/v1", models: [
      { id: "z-id", name: "Zulu", contextWindow: 123456 },
      { id: "a-id", name: "alpha" },
      { id: "ten-id", name: "Model 10" },
      { id: "two-id", name: "Model 2" },
    ] },
    "order-other": { baseUrl: "https://example.invalid/v1", models: [{ id: "keep-last" }] },
  } };
  const enabledView = {
    allEnabled: true, patterns: null, stalePatterns: [], enabledTotal: 5, availableTotal: 5,
    scope: "global", settingsPath: "models-fixture/settings.json", editable: true, providers: [],
  };
  let saved;
  let writes = 0;
  const resyncs = [];
  const routes = ["**/api/models-config", "**/api/auth/providers", "**/api/models/enabled*"];
  await page.route(routes[0], (route) => {
    if (route.request().method() === "PUT") {
      writes++;
      saved = route.request().postDataJSON();
      return route.fulfill({ json: { success: true } });
    }
    return route.fulfill({ json: saved ?? initial });
  });
  await page.route(routes[1], (route) => route.fulfill({ json: {
    oauthProviders: [], apiKeyProviders: [], providerNames: {},
  } }));
  await page.route(routes[2], (route) => {
    if (route.request().method() === "PUT") resyncs.push(route.request().postDataJSON());
    return route.fulfill({ json: enabledView });
  });
  const settings = page.getByRole("region", { name: "Settings", exact: true });
  const modelRows = settings.locator(".models-sidebar-indented-item:not(.models-sidebar-add-item)");
  const row = (label) => modelRows.filter({ hasText: label });
  // Edits save themselves; wait for the write before the next order change.
  const settled = () => page.waitForFunction(() => !document.querySelector(".config-footer")?.textContent?.match(/Saving|Unsaved/));
  const drag = async (label, target, after) => {
    const box = await row(target).boundingBox();
    await row(label).dragTo(row(target), { targetPosition: { x: 20, y: after ? box.height - 4 : 4 } });
    await settled();
  };
  const labels = () => modelRows.locator(".config-sidebar-text").allTextContents();
  const field = (label) => settings.locator(".config-field-label").filter({ hasText: label }).locator("..").locator("input");
  const backToList = async () => {
    await settings.getByRole("button", { name: "Back to Models", exact: true }).click();
    await settings.locator(".config-split-view[data-pane='list']").waitFor({ state: "visible" });
  };
  const menu = async (provider, item) => {
    await settings.getByRole("button", { name: `More actions · ${provider}`, exact: true }).click();
    return page.getByRole("menuitem", { name: item, exact: true });
  };
  const sortName = "Sort models by shown name (A–Z)";
  const checkSelectedModel = async () => {
    assert.equal(await row("Model 10").getAttribute("aria-current"), "page");
    await row("Model 10").click();
    assert.equal(await field(/^ID \*$/).inputValue(), "ten-id");
    await backToList();
  };
  try {
    await openSettings(page, "Models");
    await modelRows.first().waitFor();
    const filter = settings.locator(".config-sidebar-filter input");
    await filter.fill("TEN-id");
    assert.deepEqual(await labels(), ["Model 10"]);
    assert.equal(await (await menu("order-relay", sortName)).isDisabled(), true, "a filtered list cannot be sorted");
    await page.keyboard.press("Escape");
    await filter.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.equal(await row("Model 10").evaluate((el) => el === document.activeElement), true);
    await page.keyboard.press("Enter");
    assert.equal(await field(/^ID \*$/).inputValue(), "ten-id", "a filtered row opens its original slot");
    await backToList();
    assert.equal(await filter.inputValue(), "TEN-id");
    await filter.press("Escape");
    assert.equal(await filter.inputValue(), "");
    // The provider row itself shows and hides its models.
    const expand = settings.locator(".models-sidebar-group").first().locator("button.config-sidebar-item").first();
    await expand.click();
    assert.deepEqual(await labels(), ["keep-last"]);
    await expand.click();
    assert.deepEqual(await labels(), ["Zulu", "alpha", "Model 10", "Model 2", "keep-last"]);
    assert.equal(await (await menu("order-other", sortName)).isDisabled(), true);
    await page.keyboard.press("Escape");
    await drag("alpha", "Zulu", false);
    assert.deepEqual(await labels(), ["alpha", "Zulu", "Model 10", "Model 2", "keep-last"]);
    await row("Model 10").click();
    await backToList();
    await drag("Zulu", "Model 2", true);
    assert.deepEqual(await labels(), ["alpha", "Model 10", "Model 2", "Zulu", "keep-last"]);
    await checkSelectedModel();
    // A model never lands in another provider.
    await drag("Zulu", "keep-last", false);
    assert.deepEqual(await labels(), ["alpha", "Model 10", "Model 2", "Zulu", "keep-last"]);

    const zulu = row("Zulu");
    await zulu.focus();
    assert.equal(await zulu.getAttribute("aria-keyshortcuts"), "Alt+ArrowUp Alt+ArrowDown");
    await page.keyboard.press("Alt+ArrowDown");
    assert.deepEqual(await labels(), ["alpha", "Model 10", "Model 2", "Zulu", "keep-last"]);
    await page.keyboard.press("Alt+ArrowUp");
    assert.deepEqual(await labels(), ["alpha", "Model 10", "Zulu", "Model 2", "keep-last"]);
    assert.equal(await zulu.evaluate((node) => document.activeElement === node), true);
    await settled();

    await (await menu("order-relay", sortName)).click();
    assert.deepEqual(await labels(), ["alpha", "Model 2", "Model 10", "Zulu", "keep-last"]);
    await checkSelectedModel();
    await settled();
    await zulu.click();
    const zuluRow = await zulu.elementHandle();
    const saveResponse = page.waitForResponse((response) => response.url().endsWith("/api/models-config") && response.request().method() === "PUT");
    const resyncResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/models/enabled"
      && response.request().method() === "PUT" && response.request().postDataJSON().modelRenames?.length > 0);
    await field(/^ID \*$/).fill("z-renamed");
    // Editing the model keeps its sidebar row mounted.
    assert.equal(await zuluRow.evaluate((node) => node.isConnected), true);
    await Promise.all([saveResponse, resyncResponse]);
    await backToList();
    await settled();
    assert.ok(writes >= 1);
    assert.deepEqual(saved.providers["order-relay"].models.map((model) => model.id), ["a-id", "two-id", "ten-id", "z-renamed"]);
    assert.equal(saved.providers["order-relay"].models.find((model) => model.id === "z-renamed").contextWindow, 123456);
    assert.deepEqual(saved.providers["order-other"], initial.providers["order-other"]);
    assert.ok(resyncs.some((body) => JSON.stringify(body.modelRenames) === JSON.stringify([{ from: "order-relay/z-id", to: "order-relay/z-renamed" }])));
    await closeSettings(page);
    console.log("PASS: model drag and Alt+arrow moves, keyboard focus, one-shot A–Z, rename-safe autosave");
  } finally {
    for (const route of routes) await page.unroute(route);
  }
}

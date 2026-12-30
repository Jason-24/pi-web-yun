import assert from "node:assert/strict";
import { closeSettings, openProviderSettings, openSettings, saveModels } from "./settings.mjs";

// The UI must preserve omitted protocols so discovery can resolve them through
// pi's catalogue. These routes isolate the panel from credentials and upstreams.
export async function checkModelDiscovery(page) {
  const config = { providers: {
    anthropic: { models: [{ id: "claude-existing" }] },
    relay: { baseUrl: "https://example.invalid/v1", api: "openai-responses", models: [{ id: "relay-existing", name: "Relay Existing" }] },
  } };
  const discoveries = [];
  let saved;
  const configRoute = "**/api/models-config";
  const authRoute = "**/api/auth/providers";
  const enabledRoute = "**/api/models/enabled*";
  const discoveryRoute = "**/api/models-config/discover";
  // The menu uses the catalog display name once it loads. The ID is only
  // visible if models.json arrives first, and is still sent to discovery.
  const providerNames = { anthropic: "Anthropic" };
  await page.route(authRoute, (route) => route.fulfill({ json: {
    oauthProviders: [], apiKeyProviders: [], providerNames,
  } }));
  await page.route(enabledRoute, (route) => route.fulfill({ json: {
    allEnabled: true, patterns: null, stalePatterns: [], enabledTotal: 2, availableTotal: 2,
    scope: "global", settingsPath: "models-fixture/settings.json", editable: true, providers: [],
  } }));
  await page.route(configRoute, (route) => {
    if (route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      return route.fulfill({ json: { success: true } });
    }
    return route.fulfill({ json: config });
  });
  await page.route(discoveryRoute, (route) => {
    discoveries.push(route.request().postDataJSON());
    return route.fulfill({ json: {
      models: [{ id: "discovered-fixture" }], endpoint: "https://example.invalid/v1/models",
    } });
  });
  try {
    const settings = await openSettings(page, "Models");
    const modelRows = settings.locator(".models-sidebar-indented-item");
    await modelRows.filter({ hasText: /^claude-existing$/ }).waitFor(); // a model without a name is listed by its id
    assert.equal(await modelRows.filter({ hasText: /^Relay Existing$/ }).count(), 1, "A model is listed by its models.json name");
    await openProviderSettings(page, settings, providerNames.anthropic);
    const api = settings.locator(".config-field-label").filter({ hasText: /^API$/ }).locator("..").locator("select");
    assert.equal(await api.inputValue(), "", "A missing protocol stays unspecified in the editor");
    const discover = () => Promise.all([
      page.waitForResponse((reply) => reply.url().endsWith("/api/models-config/discover")),
      settings.getByRole("button", { name: "Import models…", exact: true }).click(),
    ]);
    await discover();
    assert.equal(discoveries[0].providerName, "anthropic");
    assert.equal(discoveries[0].provider.api, undefined, "Discovery must reach the catalog protocol fallback");
    assert.equal(discoveries[0].provider.baseUrl, undefined);

    await settings.getByRole("button", { name: "Back to Models", exact: true }).click();
    await openProviderSettings(page, settings, "relay");
    assert.equal(await api.inputValue(), "openai-responses");
    await discover();
    assert.equal(discoveries[1].provider.api, "openai-responses", "Explicit protocols must stay authoritative");
    assert.equal(discoveries[1].provider.baseUrl, "https://example.invalid/v1");

    // Visiting a provider leaves the draft as the file is, so nothing saves until an edit.
    const baseUrl = settings.locator(".config-field-label").filter({ hasText: /^Base URL$/ }).locator("..").locator("input");
    assert.equal(saved, undefined, "Visiting a provider must not trigger a save");
    await saveModels(page, () => baseUrl.fill("https://example.invalid/v2"));
    assert.equal(saved.providers.anthropic.api, undefined, "Saving an edit must not persist a guessed protocol");
    assert.equal(saved.providers.relay.api, "openai-responses");
    assert.equal(saved.providers.relay.baseUrl, "https://example.invalid/v2");
    await closeSettings(page);
    console.log("PASS: discovery preserves catalog protocols and explicit overrides without changing them on Save");
  } finally {
    await page.unroute(configRoute);
    await page.unroute(authRoute);
    await page.unroute(enabledRoute);
    await page.unroute(discoveryRoute);
  }
}

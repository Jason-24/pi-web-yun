import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const repository = process.cwd();
const root = realpathSync(await mkdtemp(join(tmpdir(), "pi-yun-first-run-defaults-")));
const agentDir = join(root, "agent");
const startupCwd = join(root, "launcher");
const project = join(root, "project");
await mkdir(join(startupCwd, ".pi"), { recursive: true });
await mkdir(project);
// Launching the server from a repository does not select that repository in Settings.
await writeFile(join(startupCwd, ".pi", "settings.json"), JSON.stringify({
  defaultProvider: "launcher-only", defaultModel: "hidden", defaultThinkingLevel: "off",
}));

const previousEnvironment = {
  PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR,
  PI_OFFLINE: process.env.PI_OFFLINE,
};
const previousGlobals = new Map([
  "__piAllowedRootsCache", "__piAdditionalAllowedRoots", "__piWebProviderModelCatalog",
].map((key) => [key, globalThis[key]]));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
const emptyRoots = new Set();
globalThis.__piAllowedRootsCache = { roots: emptyRoots, expiresAt: Date.now() + 60_000 };
delete globalThis.__piAdditionalAllowedRoots;
delete globalThis.__piWebProviderModelCatalog;

const jiti = createJiti(import.meta.url, { alias: { "@": repository }, tsconfigPaths: true });
const { PUT } = await jiti.import("./route.ts");
const { GET } = await jiti.import("../route.ts");
const { allowFileRoot, getAllowedFileRoots } = await jiti.import("@/lib/file-access");
const { invalidateModelRuntimeWithExtensions } = await jiti.import("@/lib/model-runtime");
const { invalidateModelsCache } = await jiti.import("@/lib/models-cache");
const { ProjectTrustStore } = await jiti.import("@earendil-works/pi-coding-agent");
process.chdir(startupCwd);

test.after(async () => {
  process.chdir(repository);
  for (const [key, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const [key, value] of previousGlobals) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

async function save(body) {
  const response = await PUT(new Request("http://localhost/api/models/default", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() };
}

async function models(cwd) {
  const url = new URL("http://localhost/api/models");
  if (cwd) url.searchParams.set("cwd", cwd);
  const response = await GET(new Request(url));
  return { status: response.status, body: await response.json() };
}

const settingsPath = join(agentDir, "settings.json");
const settings = async () => JSON.parse(await readFile(settingsPath, "utf8"));

test("saves global thinking before the agent directory, first project or first session exists", async () => {
  assert.equal(existsSync(agentDir), false);
  assert.equal((await getAllowedFileRoots()).size, 0);
  const initialModels = await models();
  assert.equal(initialModels.status, 200, "global model listing also works before setup");
  assert.ok(Array.isArray(initialModels.body.modelList));
  assert.deepEqual(await save({ thinkingLevel: "high" }), {
    status: 200, body: { ok: true, defaultThinkingLevel: "high" },
  });
  assert.equal((await settings()).defaultThinkingLevel, "high");
  assert.equal((await getAllowedFileRoots()).size, 0, "saving defaults grants no filesystem access");
  assert.equal(existsSync(join(agentDir, "sessions")), false);
});

test("lists and saves global models before any conversation, ignoring the launcher's project settings", async () => {
  await writeFile(join(agentDir, "models.json"), JSON.stringify({ providers: {
    "first-run-fixture": {
      api: "openai-completions", baseUrl: "https://example.invalid/v1", apiKey: "fixture-key",
      models: [{ id: "one", name: "First-run model" }],
    },
  } }));
  invalidateModelsCache();
  const listed = await models();
  assert.equal(listed.status, 200);
  assert.ok(listed.body.modelList.some((model) => model.provider === "first-run-fixture" && model.id === "one"));
  assert.equal(listed.body.savedDefaultThinkingLevel, "high");

  assert.equal((await save({ provider: "first-run-fixture", modelId: "one" })).status, 200);
  const saved = await settings();
  assert.equal(saved.defaultProvider, "first-run-fixture");
  assert.equal(saved.defaultModel, "one");
  assert.equal(saved.defaultThinkingLevel, "high");
  const reloaded = await models();
  assert.deepEqual(reloaded.body.defaultModel, { provider: "first-run-fixture", modelId: "one" });
  assert.equal((await getAllowedFileRoots()).size, 0);
  assert.equal(existsSync(join(agentDir, "sessions")), false);
});

test("still refuses an unavailable global model without changing the saved defaults", async () => {
  const before = await readFile(settingsPath, "utf8");
  assert.equal((await save({ provider: "first-run-fixture", modelId: "missing" })).status, 404);
  assert.equal(await readFile(settingsPath, "utf8"), before);
});

test("an explicit cwd still requires permission, including the otherwise implicit agent directory", async () => {
  const before = await readFile(settingsPath, "utf8");
  for (const cwd of [startupCwd, project, agentDir]) {
    assert.equal((await models(cwd)).status, 403);
    assert.deepEqual(await save({ cwd, thinkingLevel: "low" }), {
      status: 403, body: { error: "Access denied" },
    });
  }
  assert.equal(await readFile(settingsPath, "utf8"), before);
});

test("a malformed cwd is not treated as a request to change global defaults", async () => {
  const before = await readFile(settingsPath, "utf8");
  for (const body of [null, [], { cwd: 42, thinkingLevel: "low" }]) {
    assert.equal((await save(body)).status, 400);
  }
  assert.equal(await readFile(settingsPath, "utf8"), before);
});

test("clearing the thinking preference preserves every other setting and invalidates the list", async () => {
  const before = await settings();
  assert.equal((await save({ provider: "first-run-fixture", modelId: "one", thinkingLevel: null })).status, 400);
  assert.deepEqual(await settings(), before);
  assert.deepEqual(await save({ thinkingLevel: null }), {
    status: 200, body: { ok: true, defaultThinkingLevel: null },
  });
  delete before.defaultThinkingLevel;
  assert.deepEqual(await settings(), before);
  assert.equal((await models()).body.savedDefaultThinkingLevel, null);
});

test("an opened project can save before its first chat and still reports project overrides", async () => {
  allowFileRoot(project);
  assert.equal((await save({ cwd: project, thinkingLevel: "medium" })).status, 200);
  await mkdir(join(project, ".pi"));
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ defaultThinkingLevel: "off" }));
  new ProjectTrustStore(agentDir).set(project, true);
  const refused = await save({ cwd: project, thinkingLevel: "low" });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.reason, "project-scope");
  assert.equal((await save({ cwd: project, thinkingLevel: null })).status, 409);
  assert.deepEqual(refused.body.keys, ["defaultThinkingLevel"]);
  assert.equal((await settings()).defaultThinkingLevel, "medium");
});

async function putDefault(body) {
  return PUT(new Request("http://localhost/api/models/default", {
    method: "PUT",
    headers: { host: "localhost", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

test("PUT /api/models/default skips runtime load for thinkingLevel and enforces project trust", async (t) => {
  const fixtureRoot = await mkdtemp(join(tmpdir(), "pi-web-models-default-"));
  const fixtureAgentDir = join(fixtureRoot, "agent");
  const plainProject = join(fixtureRoot, "plain");
  const shadowedProject = join(fixtureRoot, "shadowed");
  const untrustedProject = join(fixtureRoot, "untrusted");
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  const previousOffline = process.env.PI_OFFLINE;
  const counterKey = "__piWebModelsDefaultCounter";
  globalThis[counterKey] = 0;

  process.env.PI_CODING_AGENT_DIR = fixtureAgentDir;
  process.env.PI_OFFLINE = "1";
  t.after(async () => {
    delete globalThis[counterKey];
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    if (previousOffline === undefined) delete process.env.PI_OFFLINE;
    else process.env.PI_OFFLINE = previousOffline;
    invalidateModelRuntimeWithExtensions();
    invalidateModelsCache();
    await rm(fixtureRoot, { recursive: true, force: true });
  });

  await mkdir(join(fixtureAgentDir, "extensions"), { recursive: true });
  await mkdir(plainProject, { recursive: true });
  await mkdir(join(shadowedProject, ".pi"), { recursive: true });
  await mkdir(join(untrustedProject, ".pi"), { recursive: true });
  for (const dir of [plainProject, shadowedProject, untrustedProject]) allowFileRoot(dir);

  await writeFile(join(fixtureAgentDir, "models.json"), JSON.stringify({
    providers: {
      acme: {
        baseUrl: "https://example.invalid/v1",
        apiKey: "sk-test",
        api: "openai-completions",
        models: [{ id: "one", name: "Acme One" }],
      },
    },
  }));
  await writeFile(join(fixtureAgentDir, "extensions", "counter.ts"), `
export default function () {
  (globalThis as any)[${JSON.stringify(counterKey)}] += 1;
}
`);
  await writeFile(join(shadowedProject, ".pi", "settings.json"), JSON.stringify({
    defaultThinkingLevel: "low",
  }));
  await writeFile(join(untrustedProject, ".pi", "settings.json"), JSON.stringify({
    defaultThinkingLevel: "low",
  }));
  new ProjectTrustStore(fixtureAgentDir).set(shadowedProject, true);

  invalidateModelRuntimeWithExtensions();

  // Saving thinkingLevel alone must not load extensions.
  const resThinking = await putDefault({ cwd: plainProject, thinkingLevel: "high" });
  assert.equal(resThinking.status, 200);
  assert.equal(globalThis[counterKey], 0, "saving thinkingLevel must not build a ModelRuntime");
  const savedGlobal = JSON.parse(await readFile(join(fixtureAgentDir, "settings.json"), "utf8"));
  assert.equal(savedGlobal.defaultThinkingLevel, "high");

  // Trusted project setting shadows global defaultThinkingLevel -> 409 without building a runtime.
  const resShadowed = await putDefault({ cwd: shadowedProject, thinkingLevel: "medium" });
  assert.equal(resShadowed.status, 409);
  assert.equal((await resShadowed.json()).reason, "project-scope");
  assert.equal(globalThis[counterKey], 0);

  // Untrusted project .pi/settings.json is ignored.
  const resUntrusted = await putDefault({ cwd: untrustedProject, thinkingLevel: "medium" });
  assert.equal(resUntrusted.status, 200);
  assert.equal(globalThis[counterKey], 0);

  // A global extension can run commands relative to the session's project.
  const resModelA = await putDefault({ cwd: plainProject, provider: "acme", modelId: "one" });
  assert.equal(resModelA.status, 200);
  assert.equal(globalThis[counterKey], 1);
  const resModelB = await putDefault({ cwd: untrustedProject, provider: "acme", modelId: "one" });
  assert.equal(resModelB.status, 200);
  assert.equal(globalThis[counterKey], 2, "the second folder gets its own extension context");
  assert.equal((await putDefault({ cwd: plainProject, provider: "acme", modelId: "one" })).status, 200);
  assert.equal(globalThis[counterKey], 2, "returning to the first folder reuses its runtime");
});

test("a global provider using pi.exec sees the same cwd in the picker and default validation as in a session", async (t) => {
  const extensions = join(agentDir, "extensions");
  await mkdir(extensions, { recursive: true });
  const providerFile = join(extensions, "cwd-provider.ts");
  await writeFile(providerFile, `
export default async function (pi: any) {
  const result = await pi.exec(process.execPath, ["-p", "require('node:path').basename(process.cwd())"]);
  const id = result.stdout.trim();
  pi.registerProvider("cwd-test", {
    baseUrl: "https://example.invalid/v1", apiKey: "test", api: "openai-completions",
    models: [{ id, name: id, reasoning: false, input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8000, maxTokens: 1000 }],
  });
}
`);
  invalidateModelRuntimeWithExtensions();
  invalidateModelsCache();
  t.after(async () => {
    await rm(providerFile, { force: true });
    invalidateModelRuntimeWithExtensions();
    invalidateModelsCache();
  });
  const other = join(root, "other");
  await mkdir(other);
  for (const [cwd, expected, wrong] of [[project, "project", "other"], [other, "other", "project"]]) {
    allowFileRoot(cwd);
    const list = await models(cwd);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.modelList.filter((m) => m.provider === "cwd-test").map((m) => m.id), [expected]);
    assert.equal((await save({ cwd, provider: "cwd-test", modelId: wrong })).status, 404);
    assert.equal((await save({ cwd, provider: "cwd-test", modelId: expected })).status, 200);
  }
});

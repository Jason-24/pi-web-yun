import {
  createAgentSessionServices,
  getAgentDir,
  SettingsManager,
  type ModelRuntime,
} from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { rememberProviderModels } from "./deferred-provider-models";
import { serializeByKey } from "./key-serializer";
import { llamaCppExtension } from "./pi-sdk-internals";
import { getProjectTrustStatus, projectTrustReloadOptions } from "./project-trust";

/**
 * ModelRuntime that also includes providers registered by extensions (an
 * extension that calls `registerProvider` / `createProvider` during resource
 * loading). A bare `ModelRuntime.create()` only knows built-in providers plus
 * models.json, so extension-registered providers were invisible to the
 * provider-listing and auth routes.
 *
 * The agent dir acts as cwd so project-local extensions stay out; global
 * package extensions always load. Every call runs every extension factory, so
 * routes that only read the runtime use `getModelRuntimeWithExtensions()`.
 * The OAuth login stream and the catalog refresh build their own: `login()`
 * and a network `refresh()` change the runtime they run on, for seconds.
 */
export async function createModelRuntimeWithExtensions(): Promise<ModelRuntime> {
  const agentDir = getAgentDir();
  const services = await createAgentSessionServices({
    cwd: agentDir,
    agentDir,
    resourceLoaderOptions: {
      extensionFactories: [llamaCppExtension],
      // Only ModelRuntime is needed here; skip scanning skills/prompts/themes/context files.
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    },
  });
  await rememberProviderModels(services.modelRuntime);
  return services.modelRuntime;
}

/**
 * Build a SettingsManager for `cwd` honoring project trust, without loading
 * extensions or scanning skills/prompts/themes. Trusted by the folder's
 * decision, as a session's settings are (`startRpcSession()`).
 */
export function createSettingsManagerForCwd(cwd: string, agentDir = getAgentDir()): SettingsManager {
  return SettingsManager.create(cwd, agentDir, { projectTrusted: getProjectTrustStatus(cwd, agentDir).trusted });
}

/**
 * Whether `cwd` is trusted and declares project-local extensions or packages
 * that require a per-cwd extension load instead of reusing the shared runtime.
 */
export function hasProjectExtensionOverrides(cwd: string, settingsManager: SettingsManager): boolean {
  if (!cwd || !settingsManager.isProjectTrusted()) return false;
  const project = settingsManager.getProjectSettings();
  return Boolean(
    (project.extensions && project.extensions.length > 0)
    || (project.packages && project.packages.length > 0)
    || existsSync(join(cwd, ".pi", "extensions")),
  );
}

// Even a globally installed extension can register different models per folder:
// pi.exec() defaults to the cwd where its factory was loaded. The SDK gives us
// no declaration that a third-party factory is independent of that directory.
function hasGlobalExtensions(settingsManager: SettingsManager, agentDir: string): boolean {
  const global = settingsManager.getGlobalSettings();
  return Boolean(global.extensions?.length || global.packages?.length || existsSync(join(agentDir, "extensions")));
}

/** Build project-local extensions afresh. Reuse global ones only within their cwd. */
export async function getModelRuntimeForCwd(
  cwd: string,
  settingsManager: SettingsManager,
  agentDir = getAgentDir(),
): Promise<ModelRuntime> {
  if (hasProjectExtensionOverrides(cwd, settingsManager)) {
    return createProjectModelRuntime(cwd, settingsManager, agentDir);
  }
  if (resolve(cwd) === resolve(agentDir) || !hasGlobalExtensions(settingsManager, agentDir)) {
    return getModelRuntimeWithExtensions();
  }

  const cache = globalThis.__piWebProjectModelRuntimes ??= new Map<string, SharedModelRuntime>();
  const key = JSON.stringify([agentDir, cwd, settingsManager.isProjectTrusted()]);
  let entry = cache.get(key);
  cache.delete(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    entry = buildSharedModelRuntime(agentDir, createProjectModelRuntime(cwd, settingsManager, agentDir), (failed) => {
      if (cache.get(key) === failed) cache.delete(key);
    });
  }
  cache.set(key, entry);
  if (cache.size > MAX_PROJECT_RUNTIMES) cache.delete(cache.keys().next().value!);
  return refreshSharedRuntime(entry);
}

async function createProjectModelRuntime(cwd: string, settingsManager: SettingsManager, agentDir: string): Promise<ModelRuntime> {
  const trustReloadOptions = projectTrustReloadOptions(cwd, agentDir);
  const services = await createAgentSessionServices({
    cwd,
    agentDir,
    settingsManager,
    resourceLoaderOptions: {
      extensionFactories: [llamaCppExtension],
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    },
    ...(trustReloadOptions ? { resourceLoaderReloadOptions: trustReloadOptions } : {}),
  });
  await rememberProviderModels(services.modelRuntime);
  return services.modelRuntime;
}

/**
 * The options pi's TUI passes to `ModelRuntime.login()`. Sign in with ChatGPT
 * (the `openai` provider's OAuth) refuses to start without this installation's
 * device ID; pi creates it on first use and keeps it as `deviceId` in the
 * global settings.json, so the TUI and Pi Web sign in as the same host.
 * `flush()` waits for that first write.
 */
export function createLoginOptions(agentDir = getAgentDir()) {
  const settingsManager = SettingsManager.create(agentDir, agentDir);
  return {
    options: { getDeviceId: () => settingsManager.getOrCreateDeviceId() },
    flush: () => settingsManager.flush(),
  };
}

interface SharedModelRuntime {
  agentDir: string;
  runtime: Promise<ModelRuntime>;
  /** This entry's refresh queue, so a refresh stuck in an extension holds no later entry. */
  queueKey: string;
  /** Infinity while the runtime is being built, so every caller joins that build. */
  expiresAt: number;
}

declare global {
  var __piWebSharedModelRuntime: SharedModelRuntime | undefined;
  var __piWebProjectModelRuntimes: Map<string, SharedModelRuntime> | undefined;
}

// A runtime retains the extensions' closures. Keep only recently used projects.
const MAX_PROJECT_RUNTIMES = 4;

// Pi Web's own plugin changes and reloads invalidate the entry, so the TTL is
// only a backstop for changes made outside Pi Web: `pi install` from a
// terminal, an edited extension file. A build blocks the event loop while it
// imports (13 s with 11 extensions, #1465), so this stays rare; `/reload` applies
// such a change at once.
const SHARED_MODEL_RUNTIME_TTL_MS = 60 * 60_000;
const REFRESH_QUEUE_KEY: symbol = Symbol.for("pi-web:shared-model-runtime-refresh");

/**
 * One extension-loaded runtime per agent dir, shared by the routes that only
 * read it: the provider lists, the Models switches, the logout and API-key
 * provider lookups and MCP Test's provider token (#1226).
 *
 * Building one runs every extension, and the SDK keeps its extension factory
 * cache for one cwd only, so a build at the agent dir after a session's build
 * at its project re-imports every extension and blocks the event loop while
 * it does. Only the extension registrations are reused: each call refreshes
 * the runtime offline, which reads models.json, auth.json and
 * models-store.json again, so auth status is as fresh as a new runtime's.
 * Extensions changed outside Pi Web show once the entry expires; Pi Web's own
 * plugin changes and reloads call `invalidateModelRuntimeWithExtensions()`.
 */
export async function getModelRuntimeWithExtensions(): Promise<ModelRuntime> {
  const agentDir = getAgentDir();
  let entry = globalThis.__piWebSharedModelRuntime;
  if (!entry || entry.agentDir !== agentDir || entry.expiresAt <= Date.now()) {
    entry = buildSharedModelRuntime(agentDir, createModelRuntimeWithExtensions(), (failed) => {
      if (globalThis.__piWebSharedModelRuntime === failed) globalThis.__piWebSharedModelRuntime = undefined;
    });
    globalThis.__piWebSharedModelRuntime = entry;
  }
  return refreshSharedRuntime(entry);
}

async function refreshSharedRuntime(entry: SharedModelRuntime): Promise<ModelRuntime> {
  // Awaited outside the queue: a build stuck in an extension factory (the SDK
  // awaits each one with no timeout) would otherwise hold every later call,
  // even after invalidation.
  const shared = await entry.runtime;
  // One refresh at a time, each started after its caller asked. When two
  // overlap, the SDK keeps only the later availability pass, and the earlier
  // caller returned the auth status from before both: a key saved a moment
  // ago still read as missing.
  return serializeByKey(REFRESH_QUEUE_KEY, entry.queueKey, async () => {
    await shared.refresh({ allowNetwork: false });
    await rememberProviderModels(shared);
    return shared;
  });
}

function buildSharedModelRuntime(
  agentDir: string,
  runtime: Promise<ModelRuntime>,
  onFailure: (entry: SharedModelRuntime) => void,
): SharedModelRuntime {
  const entry: SharedModelRuntime = {
    agentDir,
    runtime,
    // A refresh runs extension providers' refreshModels(), which the SDK awaits
    // with no timeout: one stuck there blocks only this entry's queue, and the
    // entry after an invalidation starts its own.
    queueKey: `${agentDir}\0${randomUUID()}`,
    expiresAt: Number.POSITIVE_INFINITY,
  };
  entry.runtime.then(
    () => {
      entry.expiresAt = Date.now() + SHARED_MODEL_RUNTIME_TTL_MS;
    },
    () => {
      // A failed build is not kept: the next caller tries again.
      onFailure(entry);
    },
  );
  return entry;
}

/** Build the shared runtime again on its next use, after the extension set may have changed. */
export function invalidateModelRuntimeWithExtensions(): void {
  globalThis.__piWebSharedModelRuntime = undefined;
  globalThis.__piWebProjectModelRuntimes?.clear();
}

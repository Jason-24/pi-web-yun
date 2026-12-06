import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { useState, useRef, useEffect, useCallback, renderHook } from "../hooks/__fixtures__/react-hook-shim.mjs";

const source = (await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const stateStart = source.indexOf("  const [projectTrust, setProjectTrust]");
const stateEnd = source.indexOf("  const [sidebarOpen,", stateStart);
const effectStart = source.indexOf("  useEffect(() => {\n    setProjectTrust(null);");
const effectEnd = source.indexOf("  const activeFileTab =", effectStart);
assert.ok(stateStart >= 0 && stateEnd > stateStart && effectStart >= 0 && effectEnd > effectStart);
const onStatus = source.match(/onStatus=\{(\w+)\}/)?.[1];
assert.ok(onStatus, "the dialog's status callback is wired to the page");

const untrusted = { requiresTrust: true, trusted: false, decision: null, inherited: false };
const trusted = { requiresTrust: true, trusted: true, decision: true, inherited: false };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const settle = async (hook) => {
  for (let index = 0; index < 5; index++) await new Promise(setImmediate);
  hook.flush();
};

// Execute the page's real state/effects/callbacks on the hook shim. Fetches can
// finish in either order, including a JSON body already being read at cleanup.
function renderTrust(t, fetch, cwd = "/a") {
  const context = vm.createContext({
    useState, useRef, useEffect, useCallback, fetch, AbortController, DOMException, console,
    errorMessage: (error) => error.message,
    readJsonOrThrow: async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
      return data;
    },
  });
  const useTrust = vm.runInContext(stripTypeScriptTypes(`(projectTrustCwd) => {
    const [modelsRefreshKey, setModelsRefreshKey] = useState(0);
    const [sessionKey, setSessionKey] = useState(0);
    ${source.slice(stateStart, stateEnd)}
    ${source.slice(effectStart, effectEnd)}
    return { projectTrust, projectTrustDialogOpen, projectTrustBusy, projectTrustError,
      modelsRefreshKey, sessionKey, handleTrustProject, openProjectTrustDialog,
      handleProjectTrustChanged, onStatus: ${onStatus} };
  }`), context);
  const hook = renderHook(useTrust, cwd);
  t.after(() => hook.unmount());
  return hook;
}

test("a pre-trust GET cannot restore Restricted mode after a successful confirmation", async (t) => {
  const oldRead = deferred();
  const hook = renderTrust(t, async (_url, options = {}) => options.method === "POST" ? json(trusted) : oldRead.promise);
  hook.result.openProjectTrustDialog();
  hook.result.onStatus(untrusted); // The dialog's fresh listing finishes first.
  hook.flush();
  await hook.result.handleTrustProject();
  hook.flush();
  assert.equal(hook.result.projectTrust.trusted, true);
  assert.equal(hook.result.projectTrustDialogOpen, false);
  oldRead.resolve(json(untrusted));
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, true);
  assert.equal(hook.result.modelsRefreshKey, 1);
  assert.equal(hook.result.sessionKey, 1);
});

test("a cleaned-up GET body cannot overwrite the next project's status", async (t) => {
  const oldBody = deferred();
  const hook = renderTrust(t, async (url) => url.includes("%2Fa")
    ? { ok: true, json: () => oldBody.promise }
    : json(trusted));
  await settle(hook); // Response headers arrived; JSON is still pending.
  hook.rerender("/b");
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, true);
  oldBody.resolve(untrusted);
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, true);
});

test("a late trust POST leaves the newly selected project's dialog and chat alone", async (t) => {
  const post = deferred();
  const hook = renderTrust(t, async (_url, options = {}) => options.method === "POST" ? post.promise : json(untrusted));
  await settle(hook);
  hook.result.openProjectTrustDialog();
  hook.flush();
  const saving = hook.result.handleTrustProject();
  hook.flush();
  assert.equal(hook.result.projectTrustBusy, true);
  hook.rerender("/b");
  await settle(hook);
  assert.equal(hook.result.projectTrustBusy, false);
  hook.result.openProjectTrustDialog();
  hook.flush();
  post.resolve(json(trusted));
  await saving;
  hook.flush();
  assert.equal(hook.result.projectTrust.trusted, false);
  assert.equal(hook.result.projectTrustDialogOpen, true);
  assert.equal(hook.result.sessionKey, 0);
  assert.equal(hook.result.modelsRefreshKey, 0);
});

test("a refused trust stays in the dialog and can be retried", async (t) => {
  let refuse = true;
  const hook = renderTrust(t, async (_url, options = {}) => options.method !== "POST"
    ? json(untrusted)
    : refuse ? json({ error: "Session busy", reason: "session-busy" }, 409) : json(trusted));
  await settle(hook);
  hook.result.openProjectTrustDialog();
  hook.flush();
  await hook.result.handleTrustProject();
  hook.flush();
  assert.equal(hook.result.projectTrustDialogOpen, true);
  assert.equal(hook.result.projectTrustBusy, false);
  assert.equal(hook.result.projectTrustError.reason, "session-busy");
  assert.equal(hook.result.projectTrust.trusted, false);
  assert.equal(hook.result.sessionKey, 0);
  refuse = false;
  await hook.result.handleTrustProject();
  hook.flush();
  assert.equal(hook.result.projectTrustError, null);
  assert.equal(hook.result.projectTrustDialogOpen, false);
  assert.equal(hook.result.projectTrust.trusted, true);
});

test("a fresh Settings trust decision supersedes a pending page read for its cwd only", async (t) => {
  const oldRead = deferred();
  const hook = renderTrust(t, async () => oldRead.promise);
  hook.result.handleProjectTrustChanged("/elsewhere", trusted);
  hook.flush();
  assert.equal(hook.result.projectTrust, null);
  hook.result.handleProjectTrustChanged("/a", trusted);
  hook.flush();
  oldRead.resolve(json(untrusted));
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, true);
  assert.equal(hook.result.sessionKey, 0, "adding to a fresh trusted folder needs no chat remount");
});

test("returning to the same project during a trust POST reloads its saved decision", async (t) => {
  const post = deferred();
  let saved = false;
  const hook = renderTrust(t, async (_url, options = {}) => options.method === "POST"
    ? post.promise : json(saved ? trusted : untrusted));
  await settle(hook);
  const saving = hook.result.handleTrustProject();
  hook.flush();
  hook.rerender("/b");
  await settle(hook);
  hook.rerender("/a");
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, false, "the new read precedes the delayed write");
  saved = true;
  post.resolve(json(trusted));
  await saving;
  await settle(hook);
  // The refresh effect starts after the save's state update renders.
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, true);
  assert.equal(hook.result.projectTrustBusy, false);
  assert.equal(hook.result.sessionKey, 1);
  assert.equal(hook.result.modelsRefreshKey, 1);
});

test("the return-to-project refresh supersedes its pending pre-save GET body", async (t) => {
  const post = deferred();
  const oldBody = deferred();
  let saved = false;
  let readsA = 0;
  const hook = renderTrust(t, async (url, options = {}) => {
    if (options.method === "POST") return post.promise;
    if (url.includes("%2Fa") && ++readsA === 2) return { ok: true, json: () => oldBody.promise };
    return json(saved ? trusted : untrusted);
  });
  await settle(hook);
  const saving = hook.result.handleTrustProject();
  hook.rerender("/b");
  await settle(hook);
  hook.rerender("/a");
  await settle(hook);
  saved = true;
  post.resolve(json(trusted));
  await saving;
  await settle(hook);
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, true);
  oldBody.resolve(untrusted);
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, true);
});

test("a returned project's refresh reads current trust instead of replaying the old POST", async (t) => {
  const post = deferred();
  let readsA = 0;
  const hook = renderTrust(t, async (url, options = {}) => {
    if (options.method === "POST") return post.promise;
    if (url.includes("%2Fa")) readsA++;
    return json(untrusted); // The decision was revoked again before the response reached the page.
  });
  await settle(hook);
  const saving = hook.result.handleTrustProject();
  hook.rerender("/b");
  await settle(hook);
  hook.rerender("/a");
  await settle(hook);
  post.resolve(json(trusted));
  await saving;
  await settle(hook);
  await settle(hook);
  assert.equal(readsA, 3, "revalidate on the server when returning to the saved project");
  assert.equal(hook.result.projectTrust.trusted, false, "never replace a current refusal with an old success");
});

test("a failed trust POST after returning cannot overwrite the current dialog's state", async (t) => {
  const post = deferred();
  const hook = renderTrust(t, async (_url, options = {}) => options.method === "POST" ? post.promise : json(untrusted));
  await settle(hook);
  const saving = hook.result.handleTrustProject();
  hook.rerender("/b");
  await settle(hook);
  hook.rerender("/a");
  await settle(hook);
  hook.result.openProjectTrustDialog();
  hook.flush();
  post.resolve(json({ error: "Session busy", reason: "session-busy" }, 409));
  await saving;
  await settle(hook);
  assert.equal(hook.result.projectTrust.trusted, false);
  assert.equal(hook.result.projectTrustDialogOpen, true);
  assert.equal(hook.result.projectTrustError, null);
  assert.equal(hook.result.projectTrustBusy, false);
  assert.equal(hook.result.sessionKey, 0);
});

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createJiti } from "jiti";

registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith(".module.css")) return nextLoad(url, context);
    return {
      format: "module",
      shortCircuit: true,
      source: "export default new Proxy({}, { get: (_, key) => String(key) });",
    };
  },
});

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { AgentSessionPanel } = await jiti.import("./AgentSessionPanel.tsx");
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");

function session(id, relation) {
  return {
    path: `/tmp/${id}.jsonl`,
    id,
    cwd: "/tmp",
    created: "2026-01-01T00:00:00.000Z",
    modified: "2026-01-01T00:00:00.000Z",
    messageCount: 2,
    firstMessage: id,
    relation,
  };
}

const subagent = (id, status) => session(id, { kind: "subagent", parentSessionId: "main", profile: "explore", description: `Task ${id}`, status });

function render(subagents, runningSessionIds = new Set(), selectedSessionId = "main") {
  return renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(AgentSessionPanel, {
      rootSession: session("main"),
      subagents,
      selectedSessionId,
      runningSessionIds,
      onSelectSession() {},
      openSubagentTabIds: new Set(),
      onToggleSubagentTab() {},
      onNewSideChat: async () => null,
      onDeleteSession: async () => null,
    }),
  ));
}

// PI-YUN keeps Delete in the inspected member's More menu.
const hasDeleteMenu = (html) => /aria-haspopup="menu"/.test(html);

test("a settled subagent offers its Delete menu; a running one does not (#1893)", () => {
  for (const status of ["completed", "failed", "cancelled"]) {
    assert.ok(hasDeleteMenu(render([subagent("child", status)], new Set(), "child")), status);
  }
  for (const status of ["starting", "queued", "running"]) {
    assert.ok(!hasDeleteMenu(render([subagent("child", status)], new Set(), "child")), status);
  }
  assert.ok(!hasDeleteMenu(render([subagent("child", "completed")])));
});

test("a subagent the running poll lists has no Delete, whatever its listed status", () => {
  assert.ok(!hasDeleteMenu(render([subagent("child", "completed")], new Set(["child"]), "child")));
});

test("side chats retain their Delete menu while running", () => {
  const side = session("side", { kind: "side", parentSessionId: "main" });
  assert.ok(hasDeleteMenu(render([side], new Set(["side"]), "side")));
});

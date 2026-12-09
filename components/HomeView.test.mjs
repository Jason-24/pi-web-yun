import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { HomeView } = await jiti.import("./HomeView.tsx");
const { applySessionUiStateRequest, emptySessionUiState } = await jiti.import("@/lib/session-ui-state-shared");
const h = React.createElement;
const noop = () => {};
const session = (id, projectKey = "key:alpha", extra = {}) => ({
  id, path: `/sessions/${id}.jsonl`, cwd: "/work/alpha-wt", projectRoot: "/work/alpha", projectKey,
  created: "2026-10-29T00:00:00Z", modified: "2026-10-29T00:00:00Z", messageCount: 1, firstMessage: id, ...extra,
});
const render = (sessions, removedProjects) => renderToStaticMarkup(h(I18nProvider, null, h(HomeView, {
  sessions, removedProjects, runningSessionIds: new Set(["hidden"]), cwd: null,
  onSelectSession: noop, onNewSession: noop, onOpenProject: noop,
})));

test("Home hides removed projects by canonical key and restores their recent sessions after reopening", () => {
  const sessions = [session("hidden"), session("visible", "key:beta")];
  const removed = applySessionUiStateRequest(emptySessionUiState(), { action: "remove-project", projectKey: "key:alpha" }, 1).state;
  const html = render(sessions, removed.removedProjects);
  assert.doesNotMatch(html, /href="\?session=hidden"/);
  assert.match(html, /href="\?session=visible"/);
  const reopened = applySessionUiStateRequest(removed, { action: "pin-project", projectKey: "key:alpha", root: "/work/alpha", pinned: true }, 2).state;
  assert.match(render(sessions, reopened.removedProjects), /href="\?session=hidden"/);
});

test("Home filters whole families before pagination and never promotes a hidden project's children", () => {
  const sessions = Array.from({ length: 9 }, (_, i) => session(`hidden-${i}`)).concat([
    session("child", "key:beta", { relation: { kind: "subagent", parentSessionId: "hidden-0", profile: "test", description: "test", status: "completed" } }),
    session("visible", "key:beta"),
  ]);
  const html = render(sessions, { "key:alpha": 1 });
  assert.match(html, /href="\?session=visible"/);
  assert.doesNotMatch(html, /href="\?session=(hidden-\d+|child)"/);
  assert.doesNotMatch(html, /class="home-recent-more"/);
});

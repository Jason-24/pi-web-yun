import { installIdleAgentStream } from "./idle-agent-stream.mjs";

// Keep the family, mutations and request counters local to one browser context.
export async function collaborationFixture(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: "zh-CN" });
  // Reconnecting while inspecting a child would add unrelated detail reads.
  await installIdleAgentStream(context);
  const cwd = "D:/workspace/collaboration";
  const root = { id: "collaboration-main", name: "你好", path: "", cwd, projectRoot: cwd, projectKey: cwd,
    firstMessage: "你好", messageCount: 2, created: "2026-11-10T00:00:00Z", modified: "2026-11-11T00:00:00Z" };
  const side = { ...root, id: "collaboration-side", name: "侧聊", relation: { kind: "side", parentSessionId: root.id } };
  const child = (id, status, description) => ({ ...root, id, name: description,
    relation: { kind: "subagent", parentSessionId: root.id, profile: "explore", status, description } });
  const worker = child("collaboration-worker", "running", "梳理项目结构");
  worker.name = "恢复后检查项目结构";
  const failed = child("collaboration-failed", "failed", "检查依赖");
  const queued = child("collaboration-queued", "queued", "排队任务");
  const fixture = { sessions: [root, side, worker, failed, queued], failFork: true, failDelete: true };
  const usage = (tokens, modelId = "fixture-model", thinkingLevel = "high") => ({ tokens: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, total: tokens },
    cost: .002, toolCalls: 12, totalActiveMs: 24000, model: { provider: "fixture", modelId }, thinkingLevel });
  const stats = { [root.id]: usage(930000), [side.id]: usage(1200, "Jfclaw-1.0", "max"), [worker.id]: usage(5200), [failed.id]: usage(400) };
  const commands = [], detailReads = [], forks = [], deletes = [], statsRequests = [], errors = [];
  await context.addInitScript(() => { localStorage.setItem("pi-locale", "zh-CN"); });
  await context.route("**/api/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const reply = json => route.fulfill({ json });
    if (path === "/api/sessions") return reply({ sessions: fixture.sessions, sessionListVersion: fixture.sessions.length, runningSessionIds: [worker.id], awaitingInputSessionIds: [] });
    if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: [cwd] } });
    if (path === "/api/agent/running") return reply({ runningSessionIds: [worker.id], awaitingInputSessionIds: [], sessionListVersion: fixture.sessions.length });
    if (path === "/api/sessions/stats") { statsRequests.push(request.postDataJSON().ids); return reply({ stats }); }
    if (path === "/api/models") return reply({ models: {}, modelList: [], defaultModel: null });
    if (path === "/api/home") return reply({ home: "C:/Users/test" });
    if (path === "/api/web-auth") return reply({ enabled: false });
    if (path === "/api/git/status") return reply({ isGitRepository: false, files: [], additions: 0, deletions: 0 });
    if (path.endsWith("/sources")) return reply({ sources: [], total: 0 });
    if (path === "/api/worktrees") return reply({ projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] });
    if (path === "/api/app-update") return reply({ latestVersion: "0.3.3" });
    if (path.endsWith("/fork")) {
      forks.push(request.postDataJSON());
      if (fixture.failFork) return route.fulfill({ status: 409, json: { error: "side chat fixture refusal" } });
      const created = { ...side, id: "collaboration-new-side", name: "新侧聊" };
      fixture.sessions.push(created);
    return reply({ sessionId: created.id, session: created });
    }
    if (request.method() === "DELETE") {
      deletes.push(path);
      if (fixture.failDelete) return route.fulfill({ status: 500, json: { error: "delete fixture failure" } });
      fixture.sessions = fixture.sessions.filter(session => !path.endsWith(session.id));
    return reply({ success: true });
    }
    const session = fixture.sessions.find(session => path === `/api/sessions/${session.id}`);
    if (session) {
      detailReads.push(session.id);
      return reply({ sessionId: session.id, info: session, filePath: "", tree: [], leafId: null, totalActiveMs: 0,
        context: { messages: [{ role: "user", content: "你好", timestamp: 1794355200000 }], entryIds: ["greeting"], hasMore: false, thinkingLevel: "off", model: null } });
    }
    if (path.startsWith("/api/agent/") && request.method() === "POST") {
      const command = request.postDataJSON();
      if (command?.type) commands.push(command.type);
      return reply({ success: true, data: command?.type === "get_tools" ? [] : {} });
    }
    if (path.startsWith("/api/agent/")) return reply({ running: false, state: { isStreaming: false, messages: [] } });
    return reply({});
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  return {
    page, fixture, root, side, worker, queued, failed, child, stats, usage,
    commands, detailReads, forks, deletes, statsRequests, errors,
  };
}

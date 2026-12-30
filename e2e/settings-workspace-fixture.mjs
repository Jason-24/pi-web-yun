import { installIdleAgentStream } from "./idle-agent-stream.mjs";
import { toolSettingsFixture } from "./tool-settings-fixture.mjs";

const cwd = "D:/workspace/design";
const session = { id: "breeze-preview", cwd, projectRoot: cwd, projectKey: cwd, name: "让工作空间更轻盈", firstMessage: "设计一个安静、清爽的工作空间。", messageCount: 2,
  created: "2026-11-04T00:00:00Z", modified: "2026-11-04T00:00:00Z" };
const state = { model: { provider: "fixture", id: "base" }, thinkingLevel: "high", isStreaming: false, isPromptRunning: false };
const messages = [
  { role: "user", content: "我想要一个像清晨微风一样，干净、舒适的工作空间。", timestamp: 1793750400000 },
  { role: "assistant", content: [{ type: "text", text: "已经准备好了。\n\n白色的阅读区域，搭配浅青绿的侧栏和柔和的渐变背景，让注意力留在内容上。\n\n- 保留熟悉的项目与对话导航\n- 让输入、阅读和工具操作自然衔接\n- 选择适合自己的节奏，继续下一件事" }], timestamp: 1793750410000 },
];

export async function settingsWorkspace(browser, width, locale = "en") {
  const context = await browser.newContext({ viewport: { width, height: 960 }, reducedMotion: "reduce" });
  await installIdleAgentStream(context);
  await context.addInitScript(lang => {
    localStorage.setItem("pi-locale", lang);
    if (!localStorage.getItem("pi-theme")) localStorage.setItem("pi-theme", "light");
  }, locale);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [], writes = [];
  page.on("pageerror", error => errors.push(error.message));
  context.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/") && request.method() !== "GET" && path !== "/api/cwd/validate") {
      writes.push({ path, body: request.postData() });
    }
  });
  return { context, page, session, cwd, errors, writes };
}

// Tests handle their section's requests first. Never fall through to the real server.
export function replyToWorkspace(path, request, reply) {
  if (path === "/api/models") return reply({ models: { "fixture/base": "Design assistant" }, modelList: [{ provider: "fixture", id: "base", name: "Design assistant" }], defaultModel: { provider: "fixture", modelId: "base" }, thinkingLevels: { "fixture:base": ["off", "high"] } });
  if (path === "/api/sessions") return reply({ sessions: [session], sessionListVersion: 1, runningSessionIds: [], awaitingInputSessionIds: [] });
  if (path === "/api/sessions/ui-state") return reply({ state: { version: 1, revision: 1, sessions: {}, projects: {}, projectOrder: [cwd] } });
  if (path === "/api/agent/running") return reply({ runningSessionIds: [], awaitingInputSessionIds: [], sessionUiStateRevision: 1, sessionListVersion: 1 });
  if (path === `/api/sessions/${session.id}`) return reply({ sessionId: session.id, info: session, tree: [], leafId: "assistant", filePath: "", context: { messages, entryIds: ["user", "assistant"], hasMore: false, model: { provider: "fixture", modelId: "base" }, thinkingLevel: "high" } });
  if (path === `/api/sessions/${session.id}/state`) return reply({ state });
  if (path.endsWith("/lease")) return reply({ running: false, awaitingInput: false, subagentsActive: false });
  if (path.startsWith("/api/agent/")) return reply(request.method() === "GET" ? { state } : { success: true, data: state });
  if (path === "/api/cwd/validate") return reply({ valid: true, cwd, projectRoot: cwd, projectKey: cwd });
  if (path === "/api/home") return reply({ home: "C:/Users/test" });
  if (path === "/api/web-auth") return reply({ enabled: false });
  if (path === "/api/app-update") return reply({ latestVersion: "0.2.7" });
  if (path === "/api/worktrees") return reply({ projectRoot: cwd, projectKey: cwd, isGit: false, worktrees: [] });
  if (path === "/api/project-trust") return reply({ cwd, trusted: true, requiresTrust: false, mcpServers: [] });
  if (path === "/api/tools/settings") return reply(toolSettingsFixture);
  return reply({});
}

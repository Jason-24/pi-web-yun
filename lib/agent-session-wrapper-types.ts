import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { ServerAgentEvent } from "./agent-events";
import { type AgentSessionEvent, type ModelRuntime, type SessionManager } from "@earendil-works/pi-coding-agent";
import { AsyncLocalStorage } from "node:async_hooks";
import { refusal } from "./errors";
import type { AgentSessionLike, NavigateTreeOptions } from "./pi-types";
import type { WebPluginHost } from "./web-plugins";
import { SUBAGENT_CONTROL_TOOL_NAMES } from "./subagents";
import type { McpHost } from "./mcp-host";
import type { StartupIssue } from "./startup-issues";
import { resolveShellTools } from "./powershell-settings";
import type { McpCommandCandidate } from "./mcp-command";
import type { AgentSessionWrapper } from "./agent-session-wrapper";

// Module-level types, constants and pure helpers of AgentSessionWrapper, moved
// out of lib/agent-session-wrapper.ts to keep that file within size. Nothing
// here closes over a wrapper instance; the wrapper re-exports every public name
// below, so importers keep using lib/agent-session-wrapper.ts (and rpc-manager).

// ============================================================================
// Types
// ============================================================================

/** One event of a session, as its listeners receive it (`lib/agent-events.ts`). */
export type AgentEvent = ServerAgentEvent;

export type EventListener = (event: AgentEvent) => void;

export type SdkEvent<T extends AgentSessionEvent["type"]> = Extract<AgentSessionEvent, { type: T }>;

/**
 * A prompt parked while a manual compaction runs. pi's SDK refuses prompts then
 * ("Cannot submit a prompt while compaction is in progress"), so the wrapper
 * holds the submission and flushes it FIFO at compaction end, as pi's TUI
 * `compactionQueuedMessages` does (interactive-mode.js).
 */
export type ParkedPrompt = {
  message: string;
  images?: Array<{ type: "image"; data: string; mimeType: string }>;
  /** The composer's steer / followUp; undefined: sent as a fresh prompt, parked as steer (the TUI's Enter). */
  streamingBehavior?: "steer" | "followUp";
  /** Settles the admission's `pendingPromptCount` (idempotent): on delivery, recall, Stop or a failed send. */
  settle: () => void;
  /** A flush is waiting for its admission; it stays a queue row (Recall, Stop) until then. */
  delivering?: boolean;
};

/** What Recall and Stop hand back to the composer: the texts by queue, and the queued and parked prompts' images. */
export type RecalledPrompts = {
  steering: string[];
  followUp: string[];
  images?: Array<{ data: string; mimeType: string }>;
};
/**
 * `sessionName`: the live session's own title (its newest `session_info`), read without a disk scan.
 * `failed`: the run ended on an error (`lastRunFailed`).
 */
export type AgentRunCompleteListener = (sessionId: string, sessionName: string | undefined, failed: boolean, reply?: string) => void;
/** `message`: what the dialog asks, as pi's program status reports it; empty when it names nothing. */
export type AwaitingInputListener = (sessionId: string, sessionName: string | undefined, requestId: string, message: string) => void;

/** A run's dialog unanswered this long is pushed: someone at the page answers sooner. */
export const AWAITING_INPUT_PUSH_DELAY_MS = 20_000;

/**
 * The extension command whose handler is running, set around pi's `prompt()` for a command.
 * A card its `custom()` claims is read from that command's extension folder, and one placed
 * in the panel calls `release`: the prompt is handed back, so the session is idle beside the
 * card, as pi's TUI reports it, instead of running until the UI closes.
 */
export type CommandPromptScope = {
  wrapper: AgentSessionWrapper;
  command: McpCommandCandidate;
  release: () => void;
  /** The command was typed while an agent run was going: its own dialogs are not that run's. */
  duringRun: boolean;
};
export const commandPromptScope = new AsyncLocalStorage<CommandPromptScope>();

/** What `ctx.newSession()` takes, as pi's `ExtensionCommandContext` declares it. */
export type NewSessionOptionsLike = {
  parentSession?: string;
  setup?: (sessionManager: SessionManager) => Promise<void>;
  withSession?: (ctx: unknown) => Promise<void>;
};

/** Starts a replacement session as the registry starts any (`startRpcSession()` in lib/rpc-manager.ts). */
export type StartNewSession = (sessionId: string, sessionFile: string, options: RpcSessionStartOptions) => Promise<AgentSessionWrapper>;

/** How often a replaced source looks whether the command that replaced it has ended. */
export const REPLACED_SOURCE_POLL_MS = 50;

export type ExtensionCommandContextActionsLike = {
  waitForIdle: () => Promise<void>;
  newSession: (options?: NewSessionOptionsLike) => Promise<{ cancelled: boolean }>;
  fork: () => Promise<{ cancelled: boolean }>;
  navigateTree: (targetId: string, options?: NavigateTreeOptions) => Promise<{ cancelled: boolean }>;
  switchSession: () => Promise<{ cancelled: boolean }>;
  reload: () => Promise<void>;
};

// `debugSnapshot` is optional: a host built before a hot reload lacks it.
export type WrapperMcpHost = Pick<McpHost, "prepareForPrompt" | "dispose"> & Partial<Pick<McpHost, "debugSnapshot">>;

export type AgentSessionWrapperOptions = {
  /**
   * The web plugin host on this session's event bus (ADR 0008, lib/web-plugins.ts). Absent
   * (a subagent the controller registers), the session has no cards and claims go unheard.
   */
  webPlugins?: WebPluginHost;
  /** A normal session: its cards are what its folder's sessions read without a runtime draw with. */
  rememberWebCards?: boolean;
  exactSystemPrompt?: () => string;
  chatOnly?: boolean;
  onAgentRunComplete?: AgentRunCompleteListener;
  /** A run parked on a dialog that nobody answered within the delay, once per request. */
  onAwaitingInput?: AwaitingInputListener;
  awaitingInputPushDelayMs?: number;
  suppressCompletionNotifications?: boolean;
  /** A subagent's wrapper: a run ended and nothing is left to do. */
  onDirectTurnSettled?: (aborted: boolean) => void;
  /** Connects the session's MCP servers before a prompt starts a run, and lets go of them when it closes (lib/mcp-host.ts). */
  mcpHost?: WrapperMcpHost;
  /** Chat only: the extension-provided model the session wanted, named when a prompt finds no model. */
  chatOnlyExtensionModel?: { provider: string; id: string };
  sideChat?: boolean;
  /**
   * The notices of what went wrong as the session started (lib/startup-issues.ts), told to every
   * stream it opens. Left out (a subagent, a side chat), the wrapper keeps none: its parent's page said them.
   */
  startupIssues?: readonly StartupIssue[];
  /**
   * Runs once session_start has run, as the last step of the first binding: what waits for the
   * binding (prompts, get_commands, get_state) sees what it did. Handles its own errors.
   */
  afterSessionStart?: () => Promise<void>;
  /** The deferred model (#1240) and level afterSessionStart switches to; see pendingStartupModel(). */
  deferredStartupModel?: StartupModelTarget;
  /**
   * Starts the session an extension command's `ctx.newSession()` opens. Absent (a subagent, a
   * side chat, a test wrapper), `ctx.newSession()` is cancelled, as before pi-web supported it.
   */
  startNewSession?: StartNewSession;
};

export type StartupModelTarget = { provider: string; id: string; thinkingLevel?: string };

/** Startup notices kept for later streams: the loader's (capped), the model, then session_start errors. */
export const STARTUP_NOTICE_LIMIT = 20;

/**
 * Chat only loads no extensions, so a provider one registers is missing from its runtime (#804).
 * Said instead of "Model not found", or pi's "No API key found" for a session left without a model.
 */
export function chatOnlyExtensionModelError(provider: string, modelId: string): Error {
  return refusal(
    `${provider}/${modelId} is provided by an extension, and Chat only loads no extensions. Choose another model or tool preset.`,
    409,
  );
}

export const MCP_WAIT_STOPPED_MESSAGE = "Stopped while MCP servers were connecting; the message was not sent.";

/** A running `!` command's output tail kept for the page (UTF-16 units), and how often its last lines go out (createBashOutputSnapshots). */
export const BASH_OUTPUT_TAIL_CHARS = 16 * 1024;
export const BASH_OUTPUT_INTERVAL_MS = 150;

export const IDLE_RESET_EVENT_TYPES = new Set([
  "agent_end",
  "agent_settled",
  "compaction_end",
]);

export const DEFAULT_SESSION_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Resolves the PI_WEB_IDLE_TIMEOUT_MS environment variable into a session idle
 * timeout in milliseconds. An unset/blank value returns the 10-minute default,
 * `0` disables idle shutdown, and positive values up to Node's timer limit
 * (2147483647 ms) are used as-is. Invalid or out-of-range values fall back to
 * the default with a console warning.
 * @param rawValue Value to parse; defaults to the environment variable.
 */
export function resolveSessionIdleTimeoutMs(
  rawValue: string | undefined = process.env.PI_WEB_IDLE_TIMEOUT_MS,
): number {
  if (rawValue !== undefined && rawValue.trim() !== "") {
    const parsed = Number(rawValue);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 2_147_483_647) return parsed;
    console.warn(`[pi-yun] invalid PI_WEB_IDLE_TIMEOUT_MS "${rawValue}", falling back to 10 minutes`);
  }
  return DEFAULT_SESSION_IDLE_TIMEOUT_MS;
}

/** Resolved once: the debug panel reads it rather than resolving the variable again, which warns. */
export const SESSION_IDLE_TIMEOUT_MS = resolveSessionIdleTimeoutMs();

const DEFAULT_SESSION_SHUTDOWN_DEADLINE_MS = 5_000;

/**
 * Resolves the PI_WEB_SHUTDOWN_DEADLINE_MS environment variable into the time
 * extensions get to handle `session_shutdown` before the wrapper disposes the
 * SDK session anyway. An unset/blank value returns the 5-second default, and
 * positive values up to Node's timer limit (2147483647 ms) are used as-is.
 * `0`, invalid and out-of-range values fall back to the default with a console
 * warning: shutdown always has a deadline.
 * @param rawValue Value to parse; defaults to the environment variable.
 */
export function resolveSessionShutdownDeadlineMs(
  rawValue: string | undefined = process.env.PI_WEB_SHUTDOWN_DEADLINE_MS,
): number {
  if (rawValue !== undefined && rawValue.trim() !== "") {
    const parsed = Number(rawValue);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 2_147_483_647) return parsed;
    console.warn(`[pi-yun] invalid PI_WEB_SHUTDOWN_DEADLINE_MS "${rawValue}", falling back to 5 seconds`);
  }
  return DEFAULT_SESSION_SHUTDOWN_DEADLINE_MS;
}

export const SESSION_SHUTDOWN_DEADLINE_MS = resolveSessionShutdownDeadlineMs();

/** Bounds `set_model`'s offline provider refresh, as pi's model selector bounds its own. */
export const MODEL_REFRESH_TIMEOUT_MS = 15_000;

// pi writes a session file at the first user message, so a session with no
// conversation on disk has nothing to copy from yet.
export const UNSAVED_SESSION_FORK_ERROR =
  "This session has not been saved yet. Send a message before forking it.";

/** What `send()` checks of a command before it runs it. A command not listed has none of these. */
type CommandRule = {
  /**
   * Reads, or answers the page: allowed while a fork or clone copies the session, and not
   * counted among the session commands that a copy waits out.
   */
  readOnly?: true;
  /** Waits until the extensions are bound: their commands, completions and input hooks. */
  waitsForExtensions?: true;
  /** Carries images for the model, checked before anything else. */
  carriesImages?: true;
  /** Copies the session: refused while another session command runs. */
  copiesSession?: true;
};

const COMMAND_RULES: Readonly<Record<string, CommandRule>> = {
  prompt: { waitsForExtensions: true, carriesImages: true },
  steer: { waitsForExtensions: true, carriesImages: true },
  follow_up: { waitsForExtensions: true, carriesImages: true },
  get_commands: { readOnly: true, waitsForExtensions: true },
  get_argument_completions: { readOnly: true, waitsForExtensions: true },
  get_state: { readOnly: true },
  get_session_stats: { readOnly: true },
  get_last_assistant_text: { readOnly: true },
  get_tools: { readOnly: true },
  extension_ui_response: { readOnly: true },
  extension_ui_input: { readOnly: true },
  dismiss_editor_suggestion: { readOnly: true },
  custom_ui_inputs: { readOnly: true },
  extension_ui_resize: { readOnly: true },
  extension_footer_resize: { readOnly: true },
  custom_ui_result: { readOnly: true },
  custom_ui_message: { readOnly: true },
  fork: { copiesSession: true },
  clone: { copiesSession: true },
};

export function commandRule(type: string): CommandRule {
  return Object.hasOwn(COMMAND_RULES, type) ? COMMAND_RULES[type] : {};
}

/**
 * True for a command that only reads or answers the page: it appends nothing to the session
 * file and branches from nothing, so it cannot leave another process's entries behind.
 */
export function isReadOnlyCommand(type: string): boolean {
  return commandRule(type).readOnly === true;
}

export interface RpcSessionStartOptions {
  toolNames?: string[];
  initialModel?: { provider: string; modelId: string };
  allowInitialModelFallback?: boolean;
  thinkingLevel?: ThinkingLevel;
  /**
   * A subagent child's parent's model runtime, which the child runs on as at spawn. Without it,
   * a child whose parent is open takes the parent's from the registry.
   */
  parentModelRuntime?: ModelRuntime;
}

export const CODING_TOOL_NAMES = ["read", "bash", "powershell", "edit", "write", "grep", "find", "ls"];
// The SDK's DEFAULT_THINKING_LEVEL (dist/core/defaults.js), which it does not export.
export const SDK_DEFAULT_THINKING_LEVEL: ThinkingLevel = "medium";


// `ctx.mode` for extensions. pi's docs tell authors to guard `custom()` with
// `ctx.mode === "tui"`, and pi's RPC mode answers `custom()` with nothing; this
// page renders it, so extensions are told they run in the TUI.
export const EXTENSION_MODE = "tui" as const;

// Tools that belong to the session, not to a branch of it: the ones that reach other tools,
// and pi-web's subagent tools, which the built-in subagent setting switches on for the whole
// session. Navigation keeps them although the target branch was recorded without them.
export const SESSION_TOOL_NAMES = new Set<string>(["codemode", "tool_search", ...SUBAGENT_CONTROL_TOOL_NAMES]);

/**
 * The active tools for a coding tool selection. The selection replaces only the coding
 * tools: every other tool named in `carry` that is still registered and not withdrawn stays
 * active, so a tool an extension, `tool_search`, or `defaultTools` activated survives, and a
 * tool one switched off stays off. Nothing else is added: pi itself activates the extension
 * tools it registers (all of them when it builds or reloads a session, then each new one), so
 * `carry` already holds them. An empty selection is Chat only.
 *
 * Order follows `carry`, the order the `pi` CLI declares for the same set: regrouping the
 * coding tools ahead rewrites the prompt's `<tools>` section and drops the provider's prompt
 * cache on every harness switch (#1405). Newly selected coding tools go at the end.
 */
export function resolveActiveToolNames(
  session: AgentSessionLike,
  requested: readonly string[],
  carry: readonly string[],
): string[] {
  if (requested.length === 0) return [];

  const codingToolNames = new Set(CODING_TOOL_NAMES);
  const registered = new Map(session.getAllTools().map((tool) => [tool.name, tool]));
  const selectedToolNames = resolveShellTools(
    requested.filter((name) => codingToolNames.has(name)),
    session.settingsManager.getDefaultTools(),
  );
  const carriedToolNames = carry.filter((name) => {
    if (codingToolNames.has(name)) return selectedToolNames.includes(name);
    const tool = registered.get(name);
    return tool !== undefined && tool.exposure !== "hidden";
  });

  return [...new Set([...carriedToolNames, ...selectedToolNames])];
}

/** pi's "Cannot submit a prompt while compaction is in progress" rejection. */
export function isCompactionInProgressError(error: unknown): boolean {
  return error instanceof Error && /compaction is in progress/i.test(error.message);
}

/** A running top-level tool call's start, when this process saw it, and its latest update. */
export interface ActiveToolEvents {
  start: SdkEvent<"tool_execution_start">;
  startedAt: number;
  update?: SdkEvent<"tool_execution_update">;
}

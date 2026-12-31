import { holdStoredDraft } from "@/lib/draft-store";
import { userMessageKey } from "@/lib/prompt-recovery";
import type { AgentMessage } from "@/lib/types";
import type {
  AgentEndInfo,
  CompactCommandResult,
  CompactResultInfo,
  QueuedMessages,
} from "./useAgentSession.types";

/** The messages without that one (by identity, its last occurrence); the same array when it is absent. */
export function withoutMessage(messages: AgentMessage[], message: AgentMessage): AgentMessage[] {
  const index = messages.lastIndexOf(message);
  return index === -1 ? messages : [...messages.slice(0, index), ...messages.slice(index + 1)];
}

export function isSlashCommandMessage(message: AgentMessage): boolean {
  return message.role === "user" && typeof message.content === "string" && message.content.trim().startsWith("/");
}

export function countUserMessages(messages: readonly AgentMessage[], key: string): number {
  return messages.reduce((count, message) => (
    message.role === "user" && userMessageKey(message) === key ? count + 1 : count
  ), 0);
}

export function normalizeQueuedMessages(q?: { steering?: string[]; followUp?: string[] } | null): QueuedMessages {
  return { steering: q?.steering ?? [], followUp: q?.followUp ?? [] };
}

// Session id -> user entry being edited. ChatWindow remounts per session, so a
// pending edit lives here as long as that session's in-memory draft does.
const pendingHistoryEdits = new Map<string, string>();
// The target lives only in this page, so its draft text is never stored: after
// a reload the rewritten message would join the branch instead of forking it.
const historyEditDraftHolds = new Map<string, () => void>();

export function getPendingHistoryEdit(sessionId: string): string | undefined {
  return pendingHistoryEdits.get(sessionId);
}

export function setPendingHistoryEdit(sessionId: string, entryId: string | null): void {
  if (entryId) {
    pendingHistoryEdits.set(sessionId, entryId);
    if (!historyEditDraftHolds.has(sessionId)) historyEditDraftHolds.set(sessionId, holdStoredDraft(sessionId));
    return;
  }
  pendingHistoryEdits.delete(sessionId);
  historyEditDraftHolds.get(sessionId)?.();
  historyEditDraftHolds.delete(sessionId);
}

export const PROMPT_SETTLE_INITIAL_DELAY_MS = 800;
export const PROMPT_SETTLE_POLL_MS = 600;
export const PROMPT_SETTLE_MAX_MS = 20_000;
export const AGENT_STATE_RECONCILE_MS = 15_000;
export const BASH_STATE_RECONCILE_MS = 1_000;

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** How the run behind a `prompt_done` or `agent_settled` ended, as the wrapper marked it. */
export function agentEndInfo(event: { aborted?: boolean; failed?: true; reply?: string; subagentsActive?: true }, failed = false): AgentEndInfo {
  return {
    aborted: event.aborted === true,
    ...(!event.aborted && (failed || event.failed === true) ? { failed: true } : {}),
    ...(event.reply ? { reply: event.reply } : {}),
    ...(event.subagentsActive === true ? { subagentsActive: true } : {}),
  };
}

export function readCompactResult(result: unknown, reason: string): CompactResultInfo | null {
  if (!result || typeof result !== "object") return null;
  const r = result as CompactCommandResult;
  if (typeof r.tokensBefore !== "number" || typeof r.estimatedTokensAfter !== "number") return null;
  return { reason, tokensBefore: r.tokensBefore, estimatedTokensAfter: r.estimatedTokensAfter };
}

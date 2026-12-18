import {
  createAssistantMessageEventStream,
  getSystemMessageText,
  normalizeContext,
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Context,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type ThinkingBudgets,
  type ThinkingLevel,
  type Tool,
  type Usage,
} from "@earendil-works/pi-ai";

const VIRTUAL_MODEL_API = "pi-virtual";

// Mirrors pi-ai/dist/api/simple-options.js constants so English prose behavior
// stays aligned while non-ASCII and dense code/JSON prompts stay inside the window.
const ASCII_LETTERS_CHARS_PER_TOKEN = 3.5;
const ASCII_SYMBOL_TOKENS_PER_CHAR = 0.5;
const NON_ASCII_TOKENS_PER_CHAR = 1.0;
const ESTIMATED_IMAGE_TOKENS = Math.ceil(4800 / ASCII_LETTERS_CHARS_PER_TOKEN);
const PER_MESSAGE_OVERHEAD_TOKENS = 8;

const CONTEXT_SAFETY_TOKENS = 4096;
const MEASURED_SAFETY_RATIO = 0.15;
const UNMEASURED_SAFETY_RATIO = 0.2;
const MIN_OUTPUT_WITH_RATIO_MARGIN = 32768;
const MIN_MAX_TOKENS = 1;
const MIN_ANSWER_TOKENS = 1024;
const MAX_OVERFLOW_RETRIES = 2;
const MAX_ERROR_SCAN_CHARS = 4096;

const DEFAULT_THINKING_BUDGETS: Required<ThinkingBudgets> = {
  minimal: 1024,
  low: 2048,
  medium: 8192,
  high: 16384,
};

export interface ConservativeTokenEstimate {
  tokens: number;
  measuredTokens: number;
  unmeasuredTokens: number;
  lastUsageIndex: number | null;
}

export interface MaxTokensOverflowInfo {
  maxContext: number;
  inputTokens: number;
  requestedOutputTokens: number;
}

export interface GuardedStreamRuntime {
  streamSimple: (
    model: Model<Api>,
    context: Context,
    options?: SimpleStreamOptions,
  ) => AssistantMessageEventStream;
}

const guardedRuntimes = new WeakSet<object>();

function calculateContextTokens(usage: Usage): number {
  return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "undefined";
  } catch {
    return "[unserializable]";
  }
}

/**
 * Character-class-aware token estimator for unmeasured text.
 *
 * pi-ai's built-in estimator divides UTF-16 length by 3.5 for every character,
 * which undercounts CJK/non-ASCII text (0.6-2.0 tokens/char) and dense code/JSON
 * (0.33-0.5 tokens/char). Compaction and branch summarization serialize the whole
 * transcript into one user message with no assistant `usage` anchor, so a model
 * whose `maxTokens` equals `contextWindow` (e.g. 262144) can push
 * `actual_input + max_tokens` past `contextWindow` on strict OpenAI-compatible
 * backends such as vLLM or OpenRouter.
 */
export function estimateConservativeTextTokens(text: string): number {
  if (!text) return 0;
  let lettersAndSpace = 0;
  let asciiOther = 0;
  let nonAscii = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0x80) {
      nonAscii += 1;
    } else if (
      (code >= 65 && code <= 90)
      || (code >= 97 && code <= 122)
      || code === 32
    ) {
      lettersAndSpace += 1;
    } else {
      asciiOther += 1;
    }
  }
  return Math.ceil(
    lettersAndSpace / ASCII_LETTERS_CHARS_PER_TOKEN
    + asciiOther * ASCII_SYMBOL_TOKENS_PER_CHAR
    + nonAscii * NON_ASCII_TOKENS_PER_CHAR,
  );
}

function estimateToolsTokens(tools: readonly Tool[] | readonly { name: string }[] | undefined): number {
  if (!tools || tools.length === 0) return 0;
  return estimateConservativeTextTokens(safeJsonStringify(tools));
}

function estimateContentTokens(
  content: string | readonly ({ type: "text"; text: string } | { type: "image" })[],
): number {
  if (typeof content === "string") return estimateConservativeTextTokens(content);
  let tokens = 0;
  for (const block of content) {
    tokens += block.type === "text"
      ? estimateConservativeTextTokens(block.text)
      : ESTIMATED_IMAGE_TOKENS;
  }
  return tokens;
}

function estimateConservativeMessageTokens(message: Message): number {
  if (message.role === "system") {
    return (
      PER_MESSAGE_OVERHEAD_TOKENS
      + estimateConservativeTextTokens(getSystemMessageText(message))
      + estimateToolsTokens(message.toolsAdded)
      + estimateToolsTokens(message.toolsRemoved)
    );
  }
  if (message.role === "user" || message.role === "toolResult") {
    return PER_MESSAGE_OVERHEAD_TOKENS + estimateContentTokens(message.content);
  }
  let tokens = PER_MESSAGE_OVERHEAD_TOKENS;
  if (!Array.isArray(message.content)) return tokens;
  for (const block of message.content) {
    if (block.type === "text") {
      tokens += estimateConservativeTextTokens(block.text);
    } else if (block.type === "thinking") {
      tokens += estimateConservativeTextTokens(block.thinking);
    } else if (block.type === "toolCall") {
      tokens += estimateConservativeTextTokens(block.name)
        + estimateConservativeTextTokens(safeJsonStringify(block.arguments));
    }
  }
  return tokens;
}

function getLastAssistantUsageInfo(
  messages: readonly Message[],
): { usageTokens: number; index: number } | undefined {
  let latestPrefixTimestamp = Number.NEGATIVE_INFINITY;
  let usageInfo: { usageTokens: number; index: number } | undefined;
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i];
    if (message.role === "assistant") {
      const usageAppliesToPrefix = message.timestamp >= latestPrefixTimestamp;
      const usageTokens = message.usage ? calculateContextTokens(message.usage) : 0;
      if (
        usageAppliesToPrefix
        && message.stopReason !== "aborted"
        && message.stopReason !== "error"
        && usageTokens > 0
      ) {
        usageInfo = { usageTokens, index: i };
      }
    }
    latestPrefixTimestamp = Math.max(latestPrefixTimestamp, message.timestamp);
  }
  return usageInfo;
}

/**
 * Estimate context input tokens, preserving provider-reported assistant usage
 * for measured prefixes and conservatively estimating unmeasured messages.
 */
export function estimateConservativeContextTokens(context: Context): ConservativeTokenEstimate {
  const { messages } = normalizeContext(context);
  const usageInfo = getLastAssistantUsageInfo(messages);
  if (usageInfo) {
    let unmeasuredTokens = 0;
    for (let i = usageInfo.index + 1; i < messages.length; i += 1) {
      unmeasuredTokens += estimateConservativeMessageTokens(messages[i]);
    }
    return {
      tokens: usageInfo.usageTokens + unmeasuredTokens,
      measuredTokens: usageInfo.usageTokens,
      unmeasuredTokens,
      lastUsageIndex: usageInfo.index,
    };
  }
  let unmeasuredTokens = 0;
  for (const message of messages) {
    unmeasuredTokens += estimateConservativeMessageTokens(message);
  }
  return {
    tokens: unmeasuredTokens,
    measuredTokens: 0,
    unmeasuredTokens,
    lastUsageIndex: null,
  };
}

/**
 * Compute a proactive output token cap that leaves room for non-ASCII / code
 * tokenization variance above pi-ai's flat 3.5 chars/token heuristic.
 * Returns `undefined` when no tightening is needed beyond the caller/model limit.
 */
export function computeSafeMaxTokens(
  model: Pick<Model<Api>, "api" | "contextWindow" | "maxTokens">,
  context: Context,
  requestedMaxTokens?: number,
): number | undefined {
  if (model.api === VIRTUAL_MODEL_API) return undefined;
  if (!(model.contextWindow > 0) || !(model.maxTokens > 0)) return undefined;
  const desired = requestedMaxTokens !== undefined && requestedMaxTokens > 0
    ? Math.min(requestedMaxTokens, model.maxTokens)
    : model.maxTokens;
  const estimate = estimateConservativeContextTokens(context);
  const ratioMargin = Math.ceil(
    estimate.measuredTokens * MEASURED_SAFETY_RATIO
    + estimate.unmeasuredTokens * UNMEASURED_SAFETY_RATIO,
  );
  const margin = Math.max(CONTEXT_SAFETY_TOKENS, ratioMargin);
  let room = model.contextWindow - estimate.tokens - margin;
  if (room < MIN_OUTPUT_WITH_RATIO_MARGIN) {
    room = Math.min(
      MIN_OUTPUT_WITH_RATIO_MARGIN,
      model.contextWindow - estimate.tokens - CONTEXT_SAFETY_TOKENS,
    );
  }
  const safe = Math.min(desired, Math.max(MIN_MAX_TOKENS, room));
  return safe < desired ? safe : undefined;
}

function clampReasoningBucket(level: ThinkingLevel): keyof ThinkingBudgets {
  return level === "xhigh" || level === "max" ? "high" : level;
}

function isBedrockBudgetThinkingClaude(model: Model<Api>): boolean {
  if (model.api !== "bedrock-converse-stream") return false;
  const id = model.id.toLowerCase();
  const name = model.name?.toLowerCase() ?? "";
  const isClaude = id.includes("anthropic.claude")
    || id.includes("anthropic/claude")
    || name.includes("anthropic.claude")
    || name.includes("anthropic/claude")
    || name.includes("claude");
  if (!isClaude) return false;
  const candidates = [id, name];
  const adaptive = candidates.some((s) =>
    s.includes("opus-4-6")
    || s.includes("opus-4-7")
    || s.includes("opus-4-8")
    || s.includes("opus-5")
    || s.includes("sonnet-4-6")
    || s.includes("sonnet-5")
    || s.includes("haiku-5")
    || s.includes("fable-5"),
  );
  return !adaptive;
}

function usesAdditiveThinkingBudget(model: Model<Api>, options?: SimpleStreamOptions): boolean {
  if (!options?.reasoning) return false;
  if (model.api === "anthropic-messages") {
    const compat = (model as { compat?: { forceAdaptiveThinking?: boolean } }).compat;
    return compat?.forceAdaptiveThinking !== true;
  }
  return isBedrockBudgetThinkingClaude(model);
}

/**
 * Apply a desired total `maxTokens` ceiling to `SimpleStreamOptions`.
 * For Anthropic/Bedrock budget-based thinking, pi-ai's `adjustMaxTokensForThinking()`
 * adds `thinkingBudget` on top of `options.maxTokens`, so we split `ceiling`
 * between answer tokens and thinking budget so the resulting wire cap equals `ceiling`.
 */
export function applyMaxTokensCap(
  model: Model<Api>,
  options: SimpleStreamOptions | undefined,
  ceiling: number,
): SimpleStreamOptions {
  const safeCeiling = Math.max(MIN_MAX_TOKENS, Math.floor(ceiling));
  if (!usesAdditiveThinkingBudget(model, options) || !options?.reasoning) {
    return { ...options, maxTokens: safeCeiling };
  }
  const bucket = clampReasoningBucket(options.reasoning);
  const budget = options?.thinkingBudgets?.[bucket] ?? DEFAULT_THINKING_BUDGETS[bucket];
  if (safeCeiling > budget) {
    return { ...options, maxTokens: safeCeiling - budget };
  }
  const cappedBudget = Math.max(0, safeCeiling - MIN_ANSWER_TOKENS);
  return {
    ...options,
    maxTokens: Math.max(MIN_MAX_TOKENS, safeCeiling - cappedBudget),
    thinkingBudgets: {
      ...options?.thinkingBudgets,
      [bucket]: cappedBudget,
    },
  };
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const normalized = raw.replace(/,/g, "");
  if (!/^\d+$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function buildOverflowInfo(
  maxContextRaw: string | undefined,
  inputRaw: string | undefined,
  outputRaw: string | undefined,
): MaxTokensOverflowInfo | null {
  const maxContext = parsePositiveInt(maxContextRaw);
  const inputTokens = parsePositiveInt(inputRaw);
  const requestedOutputTokens = parsePositiveInt(outputRaw);
  if (!maxContext || !inputTokens || !requestedOutputTokens) return null;
  // Genuine prompt overflow: shrinking max_tokens cannot make the prompt fit.
  if (inputTokens >= maxContext) return null;
  if (inputTokens + requestedOutputTokens <= maxContext) return null;
  return { maxContext, inputTokens, requestedOutputTokens };
}

// Formats where a backend rejects `input_tokens + max_tokens > max_context_length`
// even though `input_tokens` itself fits within the context window.
const VLLM_OUTPUT_THEN_INPUT =
  /maximum context length (?:is|of) ([\d,]+) tokens?[\s\S]{0,200}?requested (?:about\s+)?([\d,]+) output tokens?[\s\S]{0,200}?(?:at least\s+)?([\d,]+) input tokens?/i;
const VLLM_INPUT_THEN_OUTPUT =
  /maximum context length (?:is|of) ([\d,]+) tokens?[\s\S]{0,200}?(?:at least\s+)?([\d,]+) input tokens?[\s\S]{0,200}?requested (?:about\s+)?([\d,]+) output tokens?/i;
const VLLM_MAX_TOKENS_TOO_LARGE =
  /max_(?:completion_)?tokens is too large:\s*([\d,]+)[\s\S]{0,200}?maximum context length (?:is|of) ([\d,]+) tokens?[\s\S]{0,200}?(?:has|contains)\s+(?:at least\s+)?([\d,]+) input tokens?/i;
const OPENAI_PAREN_BREAKDOWN =
  /maximum context length (?:is|of) ([\d,]+) tokens?[\s\S]{0,200}?\(([\d,]+) (?:in the messages|of text input|input tokens?),\s*([\d,]+) (?:in the (?:completion|output)|output tokens?)\)/i;
const OPENAI_MESSAGES_AND_COMPLETION =
  /maximum context length (?:is|of) ([\d,]+) tokens?[\s\S]{0,200}?messages resulted in ([\d,]+) tokens?[\s\S]{0,120}?requested ([\d,]+) tokens? in the completion/i;
const ANTHROPIC_SUM_EXCEEDS =
  /input length and [`'"]?max_tokens[`'"]? exceed context limit:\s*([\d,]+)\s*\+\s*([\d,]+)\s*>\s*([\d,]+)/i;
const INPUT_PLUS_MAX_TOKENS =
  /input\s*\(([\d,]+) tokens?\)\s*\+\s*max_(?:completion_)?tokens\s*\(([\d,]+)\)\s*exceeds[\s\S]{0,80}?maximum context length\s*\(([\d,]+)\)/i;

/**
 * Parse a provider 400 error caused by `input_tokens + max_tokens > max_context_length`
 * when the prompt itself still fits (`inputTokens < maxContext`).
 */
export function parseMaxTokensOverflowError(errorMessage: string | undefined): MaxTokensOverflowInfo | null {
  if (!errorMessage) return null;
  const text = errorMessage.length > MAX_ERROR_SCAN_CHARS
    ? errorMessage.slice(0, MAX_ERROR_SCAN_CHARS)
    : errorMessage;

  let match = text.match(VLLM_OUTPUT_THEN_INPUT);
  if (match) return buildOverflowInfo(match[1], match[3], match[2]);

  match = text.match(VLLM_INPUT_THEN_OUTPUT);
  if (match) return buildOverflowInfo(match[1], match[2], match[3]);

  match = text.match(VLLM_MAX_TOKENS_TOO_LARGE);
  if (match) return buildOverflowInfo(match[2], match[3], match[1]);

  match = text.match(OPENAI_PAREN_BREAKDOWN);
  if (match) return buildOverflowInfo(match[1], match[2], match[3]);

  match = text.match(OPENAI_MESSAGES_AND_COMPLETION);
  if (match) return buildOverflowInfo(match[1], match[2], match[3]);

  match = text.match(ANTHROPIC_SUM_EXCEEDS);
  if (match) return buildOverflowInfo(match[3], match[1], match[2]);

  match = text.match(INPUT_PLUS_MAX_TOKENS);
  if (match) return buildOverflowInfo(match[3], match[1], match[2]);

  return null;
}

/**
 * Compute a strictly smaller retry `maxTokens` from the backend's reported
 * context window and input token count. Returns `null` when the remaining room
 * is too small for a meaningful response (letting normal context-overflow
 * recovery compact the conversation instead).
 */
export function computeRetryMaxTokens(
  info: MaxTokensOverflowInfo,
  currentCeiling: number,
  initialRequestedMax: number,
): number | null {
  const available = info.maxContext - info.inputTokens;
  if (available <= 0) return null;

  // Backends like vLLM report "at least N input tokens" and OpenRouter says "about",
  // so reserve a small safety buffer while keeping full room when headroom is tight.
  const buffer = available > 2048
    ? Math.min(2048, Math.max(64, Math.ceil(info.inputTokens * 0.01)))
    : available > 128
      ? Math.min(128, Math.floor(available * 0.05))
      : 0;
  const candidate = Math.min(
    available - buffer,
    info.requestedOutputTokens - 1,
    currentCeiling - 1,
  );
  const minUsefulOutput = Math.min(
    MIN_ANSWER_TOKENS,
    Math.max(MIN_MAX_TOKENS, Math.floor(initialRequestedMax / 2)),
  );
  if (candidate < minUsefulOutput) return null;
  return candidate;
}

function createSetupErrorMessage(
  model: Model<Api>,
  error: unknown,
  timestamp: number,
  stopReason: "aborted" | "error",
): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    errorMessage: error instanceof Error ? error.message : String(error),
    timestamp,
  };
}

/**
 * Guard a session's `ModelRuntime.streamSimple` against `input_tokens + max_tokens > contextWindow`
 * 400 errors across normal turns, compaction, branch summaries, and subagents:
 *
 * 1. Proactively tightens `maxTokens` when a conservative CJK/code-aware input
 *    estimate leaves less room than the model's output limit.
 * 2. Reactively retries (at most twice, before any output has streamed) when a
 *    strict backend still rejects `max_tokens` while the prompt itself fits,
 *    sizing the retry from the backend's exact reported token counts.
 *
 * Idempotent on a shared runtime (e.g. a parent runtime shared with subagents).
 */
export function installSafeMaxTokensGuard(runtime: GuardedStreamRuntime | null | undefined): void {
  if (!runtime || typeof runtime !== "object" || typeof runtime.streamSimple !== "function") return;
  if (guardedRuntimes.has(runtime)) return;
  guardedRuntimes.add(runtime);

  const originalStreamSimple = runtime.streamSimple;
  runtime.streamSimple = function guardedStreamSimple(
    model: Model<Api>,
    context: Context,
    options?: SimpleStreamOptions,
  ): AssistantMessageEventStream {
    // Virtual models route inside ModelRuntime.streamSimple and recurse here with the physical model.
    if (model.api === VIRTUAL_MODEL_API || !(model.contextWindow > 0) || !(model.maxTokens > 0)) {
      return originalStreamSimple.call(this, model, context, options);
    }

    const initialRequestedMax = options?.maxTokens !== undefined && options.maxTokens > 0
      ? Math.min(options.maxTokens, model.maxTokens)
      : model.maxTokens;
    const proactiveSafeMax = computeSafeMaxTokens(model, context, options?.maxTokens);
    let currentCeiling = proactiveSafeMax ?? initialRequestedMax;
    let attemptOptions = proactiveSafeMax !== undefined
      ? applyMaxTokensCap(model, options, proactiveSafeMax)
      : options;

    const outer = createAssistantMessageEventStream();
    const startedAt = Date.now();

    void (async () => {
      let retries = 0;
      for (;;) {
        let sawOutput = false;
        let retryNext = false;
        let inner: AssistantMessageEventStream;
        try {
          inner = originalStreamSimple.call(this, model, context, attemptOptions);
        } catch (error) {
          const reason = options?.signal?.aborted ? "aborted" : "error";
          const message = createSetupErrorMessage(model, error, startedAt, reason);
          outer.push({ type: "error", reason, error: message });
          outer.end(message);
          return;
        }

        let terminalMessage: AssistantMessage | undefined;
        for await (const event of inner) {
          if (event.type === "error") {
            if (
              !sawOutput
              && event.reason === "error"
              && !options?.signal?.aborted
              && retries < MAX_OVERFLOW_RETRIES
            ) {
              const overflow = parseMaxTokensOverflowError(event.error.errorMessage);
              const nextMaxTokens = overflow
                ? computeRetryMaxTokens(overflow, currentCeiling, initialRequestedMax)
                : null;
              if (nextMaxTokens !== null) {
                currentCeiling = nextMaxTokens;
                attemptOptions = applyMaxTokensCap(model, options, nextMaxTokens);
                retries += 1;
                retryNext = true;
                break;
              }
            }
            terminalMessage = event.error;
            outer.push(event);
            break;
          }
          if (event.type === "done") {
            sawOutput = true;
            terminalMessage = event.message;
            outer.push(event);
            break;
          }
          sawOutput = true;
          outer.push(event);
        }

        if (retryNext) continue;

        if (!terminalMessage && typeof inner.result === "function") {
          terminalMessage = await inner.result();
        }
        outer.end(terminalMessage);
        return;
      }
    })().catch((error) => {
      const reason = options?.signal?.aborted ? "aborted" : "error";
      const message = createSetupErrorMessage(model, error, startedAt, reason);
      outer.push({ type: "error", reason, error: message });
      outer.end(message);
    });

    return outer;
  };
}

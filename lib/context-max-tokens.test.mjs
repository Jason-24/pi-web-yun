import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { compact } from "@earendil-works/pi-coding-agent";
import {
  adjustMaxTokensForThinking,
  buildBaseOptions,
  clampMaxTokensToContext,
} from "../node_modules/@earendil-works/pi-ai/dist/api/simple-options.js";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  applyMaxTokensCap,
  computeRetryMaxTokens,
  computeSafeMaxTokens,
  estimateConservativeContextTokens,
  estimateConservativeTextTokens,
  installSafeMaxTokensGuard,
  parseMaxTokensOverflowError,
} = await jiti.import("./context-max-tokens.ts");
const { AgentSessionWrapper } = await jiti.import("./agent-session-wrapper.ts");

function makeModel(overrides = {}) {
  return {
    id: "qwen3-235b",
    name: "Qwen3 235B",
    api: "openai-completions",
    provider: "custom-vllm",
    baseUrl: "http://127.0.0.1:8000/v1",
    reasoning: true,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 262144,
    maxTokens: 262144,
    ...overrides,
  };
}

function makeAssistantMessage(model, overrides = {}) {
  return {
    role: "assistant",
    content: [{ type: "text", text: "## Goal\nSummary complete." }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 1000,
      output: 120,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 1120,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
    ...overrides,
  };
}

function makeErrorStream(model, errorMessage, reason = "error") {
  const stream = createAssistantMessageEventStream();
  const error = makeAssistantMessage(model, {
    content: [],
    stopReason: reason,
    errorMessage,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  });
  queueMicrotask(() => {
    stream.push({ type: "error", reason, error });
    stream.end(error);
  });
  return stream;
}

function makeSuccessStream(model, text = "ok") {
  const stream = createAssistantMessageEventStream();
  const message = makeAssistantMessage(model, {
    content: [{ type: "text", text }],
  });
  queueMicrotask(() => {
    stream.push({ type: "start", partial: { ...message, content: [] } });
    stream.push({ type: "text_start", contentIndex: 0, partial: message });
    stream.push({ type: "text_delta", contentIndex: 0, delta: text, partial: message });
    stream.push({ type: "text_end", contentIndex: 0, content: text, partial: message });
    stream.push({ type: "done", reason: "stop", message });
    stream.end(message);
  });
  return stream;
}

test("estimateConservativeTextTokens weights CJK and code/JSON higher than English prose", () => {
  const english = "The quick brown fox jumps over the lazy dog ".repeat(100);
  const code = 'const payload = { "path": "/src/app.ts", "tokens": [1024, 2048] };\n'.repeat(100);
  const chinese = "压缩上下文的时候因为中文字符和代码符号的真实词元数远高于按字符除以三点五估算的结果".repeat(100);

  const englishRate = estimateConservativeTextTokens(english) / english.length;
  const codeRate = estimateConservativeTextTokens(code) / code.length;
  const chineseRate = estimateConservativeTextTokens(chinese) / chinese.length;

  assert.ok(englishRate >= 0.28 && englishRate <= 0.31, `english rate ${englishRate}`);
  assert.ok(codeRate >= 0.35 && codeRate <= 0.45, `code rate ${codeRate}`);
  assert.ok(chineseRate >= 0.99 && chineseRate <= 1.05, `chinese rate ${chineseRate}`);
});

test("estimateConservativeContextTokens anchors on last assistant usage and estimates trailing unmeasured messages", () => {
  const model = makeModel();
  const assistant = makeAssistantMessage(model, {
    timestamp: 1000,
    usage: {
      input: 40000,
      output: 500,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 40500,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  });
  const trailingChinese = "这是一个包含中文内容的新工具返回结果".repeat(100);
  const context = {
    systemPrompt: "You are helpful.",
    messages: [
      { role: "user", content: "old prompt", timestamp: 500 },
      assistant,
      { role: "user", content: trailingChinese, timestamp: 1500 },
    ],
  };

  const estimate = estimateConservativeContextTokens(context);
  assert.equal(estimate.measuredTokens, 40500);
  assert.equal(estimate.lastUsageIndex, 2); // leading system message shifts index by +1
  assert.ok(estimate.unmeasuredTokens >= trailingChinese.length);
  assert.equal(estimate.tokens, estimate.measuredTokens + estimate.unmeasuredTokens);
});

test("computeSafeMaxTokens tightens unanchored 262k compaction prompts without choking large Chinese Qwen sessions", () => {
  const model = makeModel({ contextWindow: 262144, maxTokens: 262144 });

  // Mixed Chinese + code prompt (~164k chars, similar to the reported 53,876-token vLLM failure)
  const mixedPrompt = ("const item = { id: 123, label: '处理上下文压缩任务' };\n").repeat(3000);
  const mixedContext = {
    systemPrompt: "Summarize the conversation.",
    messages: [{ role: "user", content: mixedPrompt, timestamp: Date.now() }],
  };
  const piAiClamped = clampMaxTokensToContext(model, mixedContext, model.maxTokens);
  const safeMixed = computeSafeMaxTokens(model, mixedContext);

  assert.ok(safeMixed !== undefined);
  assert.ok(safeMixed < piAiClamped, `expected safeMixed (${safeMixed}) < piAiClamped (${piAiClamped})`);
  // Still leaves generous room (>100k tokens) for summary + reasoning.
  assert.ok(safeMixed > 100_000, `expected generous output room, got ${safeMixed}`);

  // Large 200k-char pure Chinese prompt (~140k Qwen tokens): must NOT choke down to 1 token.
  const largeChinese = "中文上下文内容测试".repeat(22_000); // 198,000 CJK chars
  const largeChineseContext = {
    messages: [{ role: "user", content: largeChinese, timestamp: Date.now() }],
  };
  const safeLargeChinese = computeSafeMaxTokens(model, largeChineseContext);
  assert.ok(safeLargeChinese !== undefined);
  assert.ok(safeLargeChinese >= 32_768, `expected >= 32768 output room for large Chinese Qwen prompt, got ${safeLargeChinese}`);
});

test("computeSafeMaxTokens leaves small explicit caps and moderate model maxTokens untouched", () => {
  const bigWindowModel = makeModel({ contextWindow: 262144, maxTokens: 262144 });
  const moderateModel = makeModel({ contextWindow: 262144, maxTokens: 32768 });
  const shortContext = {
    messages: [{ role: "user", content: "Summarize this short conversation.", timestamp: Date.now() }],
  };

  // CacheWarmer (maxTokens: 1) and session title (maxTokens: 64) stay untouched.
  assert.equal(computeSafeMaxTokens(bigWindowModel, shortContext, 1), undefined);
  assert.equal(computeSafeMaxTokens(bigWindowModel, shortContext, 64), undefined);
  // Models with moderate maxTokens and plenty of room stay untouched.
  assert.equal(computeSafeMaxTokens(moderateModel, shortContext), undefined);
  // Virtual models pass through untouched so ModelRuntime routes them first.
  assert.equal(computeSafeMaxTokens(makeModel({ api: "pi-virtual" }), shortContext), undefined);
});

test("applyMaxTokensCap compensates for Anthropic budget-based thinking so pi-ai does not overshoot the ceiling", () => {
  const anthropicModel = makeModel({
    api: "anthropic-messages",
    provider: "fireworks",
    contextWindow: 262144,
    maxTokens: 262144,
  });
  const context = {
    messages: [{ role: "user", content: "hello", timestamp: Date.now() }],
  };

  // Non-adaptive budget thinking: target ceiling 180000 with high (16384 budget)
  const capped = applyMaxTokensCap(anthropicModel, { reasoning: "high" }, 180_000);
  const base = buildBaseOptions(anthropicModel, context, capped, "key");
  const adjusted = adjustMaxTokensForThinking(base.maxTokens, anthropicModel.maxTokens, "high", capped.thinkingBudgets);
  assert.equal(adjusted.maxTokens, 180_000);
  assert.equal(adjusted.thinkingBudget, 16_384);

  // Tight ceiling below default budget (e.g. 6000 < 16384): total must still stay <= 6000
  const tightCapped = applyMaxTokensCap(anthropicModel, { reasoning: "high" }, 6_000);
  const tightBase = buildBaseOptions(anthropicModel, context, tightCapped, "key");
  const tightAdjusted = adjustMaxTokensForThinking(
    tightBase.maxTokens,
    anthropicModel.maxTokens,
    "high",
    tightCapped.thinkingBudgets,
  );
  assert.equal(tightAdjusted.maxTokens, 6_000);
  assert.ok(tightAdjusted.thinkingBudget <= 6_000 - 1024);

  // Adaptive thinking does not add thinkingBudget on top, so maxTokens is passed directly.
  const adaptiveModel = makeModel({
    api: "anthropic-messages",
    compat: { forceAdaptiveThinking: true },
  });
  const adaptiveCapped = applyMaxTokensCap(adaptiveModel, { reasoning: "high" }, 180_000);
  assert.equal(adaptiveCapped.maxTokens, 180_000);
});

test("parseMaxTokensOverflowError parses vLLM, OpenAI, OpenRouter, SGLang, and Anthropic formats", () => {
  // Exact error message from the user's screenshot
  assert.deepEqual(
    parseMaxTokensOverflowError(
      '400: {"message":"This model\'s maximum context length is 262144 tokens. However, you requested 208269 output tokens and your prompt contains at least 53876 input tokens, for a total of at least 262145 tokens. Please reduce the length of the input prompt or the number of requested output tokens. (parameter=input_tokens, value=53876)","type":"BadRequestError","param":"input_tokens","code":400}',
    ),
    { maxContext: 262144, inputTokens: 53876, requestedOutputTokens: 208269 },
  );

  // OpenAI / older vLLM parenthetical breakdown
  assert.deepEqual(
    parseMaxTokensOverflowError(
      "This model's maximum context length is 131,072 tokens. However, you requested 135,000 tokens (100,000 in the messages, 35,000 in the completion).",
    ),
    { maxContext: 131072, inputTokens: 100000, requestedOutputTokens: 35000 },
  );

  // OpenRouter breakdown
  assert.deepEqual(
    parseMaxTokensOverflowError(
      "This endpoint's maximum context length is 262144 tokens. However, you requested about 265000 tokens (60000 of text input, 205000 in the output).",
    ),
    { maxContext: 262144, inputTokens: 60000, requestedOutputTokens: 205000 },
  );

  // Anthropic sum error
  assert.deepEqual(
    parseMaxTokensOverflowError(
      "input length and `max_tokens` exceed context limit: 150000 + 64000 > 200000, decrease input length or `max_tokens` and try again",
    ),
    { maxContext: 200000, inputTokens: 150000, requestedOutputTokens: 64000 },
  );

  // vLLM max_tokens is too large format
  assert.deepEqual(
    parseMaxTokensOverflowError(
      "max_tokens is too large: 208269. This model's maximum context length is 262144 tokens and your request has 53876 input tokens.",
    ),
    { maxContext: 262144, inputTokens: 53876, requestedOutputTokens: 208269 },
  );

  // Genuine prompt overflow (inputTokens >= maxContext) MUST return null
  assert.equal(
    parseMaxTokensOverflowError(
      "This model's maximum context length is 262144 tokens. However, you requested 4096 output tokens and your prompt contains at least 270000 input tokens, for a total of at least 274096 tokens.",
    ),
    null,
  );

  // Unrelated 400 error MUST return null
  assert.equal(parseMaxTokensOverflowError("400 Invalid API key"), null);
});

test("computeRetryMaxTokens shrinks strictly and refuses near-full windows", () => {
  const screenshotInfo = { maxContext: 262144, inputTokens: 53876, requestedOutputTokens: 208269 };
  const retry = computeRetryMaxTokens(screenshotInfo, 208269, 262144);
  assert.ok(retry !== null);
  assert.ok(retry < 208269);
  assert.ok(retry + 53876 < 262144);
  assert.ok(retry >= 200_000, `expected large retry room, got ${retry}`);

  // When only 50 tokens remain out of 262144, do NOT retry with a useless 50-token cap.
  const nearlyFull = { maxContext: 262144, inputTokens: 262094, requestedOutputTokens: 4096 };
  assert.equal(computeRetryMaxTokens(nearlyFull, 4096, 262144), null);
});

test("installSafeMaxTokensGuard reactively rescues a strict backend 400 before any output streams", async () => {
  const model = makeModel({ contextWindow: 262144, maxTokens: 262144 });
  const observedMaxTokens = [];
  const runtime = {
    streamSimple(m, _context, options) {
      observedMaxTokens.push(options?.maxTokens);
      if (observedMaxTokens.length === 1) {
        return makeErrorStream(
          m,
          '400: {"message":"This model\'s maximum context length is 262144 tokens. However, you requested 208269 output tokens and your prompt contains at least 53876 input tokens, for a total of at least 262145 tokens.","type":"BadRequestError","param":"input_tokens","code":400}',
        );
      }
      return makeSuccessStream(m, "Recovered summary");
    },
  };

  // Calling install twice must be idempotent (e.g. shared parentModelRuntime across subagents).
  installSafeMaxTokensGuard(runtime);
  installSafeMaxTokensGuard(runtime);

  const stream = runtime.streamSimple(model, {
    messages: [{ role: "user", content: "测试上下文压缩", timestamp: Date.now() }],
  });

  const events = [];
  for await (const event of stream) {
    events.push(event.type);
  }
  const result = await stream.result();

  assert.equal(observedMaxTokens.length, 2);
  assert.ok(observedMaxTokens[1] < 208269);
  assert.ok(observedMaxTokens[1] + 53876 < 262144);
  assert.equal(result.stopReason, "stop");
  assert.equal(result.content[0].text, "Recovered summary");
  assert.ok(!events.includes("error"), "caller must not observe the retried 400 error event");
});

test("installSafeMaxTokensGuard does not retry genuine prompt overflow, aborted signals, or post-output errors", async () => {
  const model = makeModel({ contextWindow: 262144, maxTokens: 262144 });

  // 1. Genuine prompt overflow (inputTokens >= maxContext)
  let overflowCalls = 0;
  const overflowRuntime = {
    streamSimple(m) {
      overflowCalls += 1;
      return makeErrorStream(
        m,
        "This model's maximum context length is 262144 tokens. However, you requested 4096 output tokens and your prompt contains at least 270000 input tokens.",
      );
    },
  };
  installSafeMaxTokensGuard(overflowRuntime);
  const overflowResult = await overflowRuntime.streamSimple(model, {
    messages: [{ role: "user", content: "huge", timestamp: Date.now() }],
  }).result();
  assert.equal(overflowCalls, 1);
  assert.equal(overflowResult.stopReason, "error");

  // 2. Aborted signal
  let abortCalls = 0;
  const abortRuntime = {
    streamSimple(m) {
      abortCalls += 1;
      return makeErrorStream(
        m,
        "This model's maximum context length is 262144 tokens. However, you requested 208269 output tokens and your prompt contains at least 53876 input tokens.",
      );
    },
  };
  installSafeMaxTokensGuard(abortRuntime);
  const controller = new AbortController();
  controller.abort();
  const abortResult = await abortRuntime.streamSimple(
    model,
    { messages: [{ role: "user", content: "x", timestamp: Date.now() }] },
    { signal: controller.signal },
  ).result();
  assert.equal(abortCalls, 1);
  assert.equal(abortResult.stopReason, "error");

  // 3. Error after output already began streaming
  let midStreamCalls = 0;
  const midStreamRuntime = {
    streamSimple(m) {
      midStreamCalls += 1;
      const stream = createAssistantMessageEventStream();
      const partial = makeAssistantMessage(m, { content: [] });
      const err = makeAssistantMessage(m, {
        content: [],
        stopReason: "error",
        errorMessage: "This model's maximum context length is 262144 tokens. However, you requested 208269 output tokens and your prompt contains at least 53876 input tokens.",
      });
      queueMicrotask(() => {
        stream.push({ type: "start", partial });
        stream.push({ type: "error", reason: "error", error: err });
        stream.end(err);
      });
      return stream;
    },
  };
  installSafeMaxTokensGuard(midStreamRuntime);
  const midResult = await midStreamRuntime.streamSimple(model, {
    messages: [{ role: "user", content: "x", timestamp: Date.now() }],
  }).result();
  assert.equal(midStreamCalls, 1);
  assert.equal(midResult.stopReason, "error");
});

test("installSafeMaxTokensGuard lets virtual models route before clamping the physical model", async () => {
  const virtualModel = makeModel({ api: "pi-virtual", id: "auto", contextWindow: 0, maxTokens: 0 });
  const physicalModel = makeModel({ api: "openai-completions", id: "qwen3-235b", contextWindow: 262144, maxTokens: 262144 });
  const calls = [];
  const runtime = {
    streamSimple(model, context, options) {
      calls.push({ api: model.api, maxTokens: options?.maxTokens });
      if (model.api === "pi-virtual") {
        return this.streamSimple(physicalModel, context, options);
      }
      return makeSuccessStream(model, "routed");
    },
  };

  installSafeMaxTokensGuard(runtime);
  const result = await runtime.streamSimple(virtualModel, {
    messages: [{ role: "user", content: "中文测试".repeat(5000), timestamp: Date.now() }],
  }).result();

  assert.equal(result.stopReason, "stop");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].api, "pi-virtual");
  assert.equal(calls[0].maxTokens, undefined);
  assert.equal(calls[1].api, "openai-completions");
  assert.ok(typeof calls[1].maxTokens === "number" && calls[1].maxTokens < 262144);
});

test("SDK compact() succeeds end-to-end against a strict vLLM 262144 context check when guarded", async () => {
  const model = makeModel({ contextWindow: 262144, maxTokens: 262144 });
  // Build a mixed Chinese + code conversation whose real token count exceeds pi-ai's
  // 1.15 * (chars / 3.5) estimate, reproducing the exact 400 BadRequestError.
  const messagesToSummarize = Array.from({ length: 40 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: i % 2 === 0
      ? `请帮我排查模块 ${i} 的配置解析和压缩逻辑：${"const cfg = { key: '值', count: 12345 }; ".repeat(60)}`
      : [{
          type: "text",
          text: `已检查第 ${i} 处实现，发现问题与上下文词元估算有关：${"{\"status\":400,\"detail\":\"超出长度\"} ".repeat(60)}`,
        }],
    ...(i % 2 === 1 ? {
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 1000,
        output: 200,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 1200,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
    } : {}),
    timestamp: 1000 + i * 100,
  }));

  const preparation = {
    firstKeptEntryId: "entry-kept",
    messagesToSummarize,
    turnPrefixMessages: [],
    isSplitTurn: false,
    tokensBefore: 60000,
    previousSummary: undefined,
    fileOps: { read: new Set(), written: new Set(), edited: new Set() },
    settings: { enabled: true, reserveTokens: 16384, keepRecentTokens: 20000 },
  };

  // Simulated strict vLLM backend: counts CJK at ~1.0 token/char and ASCII at ~0.35 token/char,
  // and rejects whenever actualInput + max_completion_tokens > 262144.
  function simulateStrictVllmStream(m, context, options) {
    const base = buildBaseOptions(m, context, options, "test-key");
    const requestedMaxTokens = base.maxTokens;
    const promptText = context.messages
      .map((msg) => typeof msg.content === "string"
        ? msg.content
        : msg.content.map((b) => b.type === "text" ? b.text : "").join(""))
      .join("\n");
    let actualInput = 0;
    for (let i = 0; i < promptText.length; i += 1) {
      actualInput += promptText.charCodeAt(i) >= 0x80 ? 1.0 : 0.35;
    }
    actualInput = Math.ceil(actualInput);
    if (actualInput + requestedMaxTokens > m.contextWindow) {
      return makeErrorStream(
        m,
        `400: {"message":"This model's maximum context length is ${m.contextWindow} tokens. However, you requested ${requestedMaxTokens} output tokens and your prompt contains at least ${actualInput} input tokens, for a total of at least ${actualInput + requestedMaxTokens} tokens.","type":"BadRequestError","param":"input_tokens","code":400}`,
      );
    }
    return makeSuccessStream(m, "## Goal\nCompacted cleanly.");
  }

  // First prove that WITHOUT the guard, pi's default compact() fails with the exact 400 error.
  await assert.rejects(
    () => compact(
      preparation,
      model,
      "test-key",
      undefined,
      undefined,
      undefined,
      "off",
      simulateStrictVllmStream,
      undefined,
      { enabled: false, maxRetries: 0, baseDelayMs: 0, maxDelayMs: 0 },
    ),
    /Summarization failed: 400:.*maximum context length is 262144 tokens/,
  );

  // Now WITH installSafeMaxTokensGuard, compact() succeeds on the first request.
  let guardedCalls = 0;
  const guardedRuntime = {
    streamSimple(m, context, options) {
      guardedCalls += 1;
      return simulateStrictVllmStream(m, context, options);
    },
  };
  installSafeMaxTokensGuard(guardedRuntime);

  const compacted = await compact(
    preparation,
    model,
    "test-key",
    undefined,
    undefined,
    undefined,
    "off",
    (m, ctx, opts) => guardedRuntime.streamSimple(m, ctx, opts),
    undefined,
    { enabled: false, maxRetries: 0, baseDelayMs: 0, maxDelayMs: 0 },
  );

  assert.equal(guardedCalls, 1, "proactive clamp should make compaction succeed on attempt 1");
  assert.match(compacted.summary, /Compacted cleanly/);

  // Even under a harsher CJK tokenizer (2.0 tokens/CJK char, e.g. byte-fallback Llama/Mistral)
  // that exceeds the proactive estimate, Layer 2 reactive retry rescues compact() on attempt 2.
  let harshCalls = 0;
  const harshRuntime = {
    streamSimple(m, context, options) {
      harshCalls += 1;
      const base = buildBaseOptions(m, context, options, "test-key");
      const requestedMaxTokens = base.maxTokens;
      const promptText = context.messages
        .map((msg) => typeof msg.content === "string"
          ? msg.content
          : msg.content.map((b) => b.type === "text" ? b.text : "").join(""))
        .join("\n");
      let actualInput = 0;
      for (let i = 0; i < promptText.length; i += 1) {
        actualInput += promptText.charCodeAt(i) >= 0x80 ? 2.2 : 0.4;
      }
      actualInput = Math.ceil(actualInput);
      if (actualInput + requestedMaxTokens > m.contextWindow) {
        return makeErrorStream(
          m,
          `400: {"message":"This model's maximum context length is ${m.contextWindow} tokens. However, you requested ${requestedMaxTokens} output tokens and your prompt contains at least ${actualInput} input tokens, for a total of at least ${actualInput + requestedMaxTokens} tokens.","type":"BadRequestError","param":"input_tokens","code":400}`,
        );
      }
      return makeSuccessStream(m, "## Goal\nCompacted via reactive retry.");
    },
  };
  installSafeMaxTokensGuard(harshRuntime);

  const rescued = await compact(
    preparation,
    model,
    "test-key",
    undefined,
    undefined,
    undefined,
    "off",
    (m, ctx, opts) => harshRuntime.streamSimple(m, ctx, opts),
    undefined,
    { enabled: false, maxRetries: 0, baseDelayMs: 0, maxDelayMs: 0 },
  );

  assert.equal(harshCalls, 2, "reactive retry should rescue harsh tokenizer on attempt 2");
  assert.match(rescued.summary, /Compacted via reactive retry/);
});

test("AgentSessionWrapper automatically installs the maxTokens guard on inner.modelRuntime", async () => {
  const model = makeModel({ contextWindow: 262144, maxTokens: 262144 });
  const observed = [];
  const rawStreamSimple = (m, _ctx, opts) => {
    observed.push(opts?.maxTokens);
    return makeSuccessStream(m, "ok");
  };
  const modelRuntime = {
    getModel: () => model,
    refresh: async () => undefined,
    streamSimple: rawStreamSimple,
  };
  const inner = {
    sessionId: "test-session",
    sessionFile: undefined,
    isStreaming: false,
    isCompacting: false,
    isBashRunning: false,
    autoCompactionEnabled: true,
    autoRetryEnabled: true,
    pendingMessageCount: 0,
    model,
    modelRuntime,
    sessionManager: { getCwd: () => process.cwd() },
    systemPrompt: "",
    agent: { state: {} },
    extensionRunner: {},
    subscribe: () => () => undefined,
    dispose: () => undefined,
    getAllTools: () => [],
  };

  new AgentSessionWrapper(inner);
  assert.notEqual(modelRuntime.streamSimple, rawStreamSimple);

  const result = await modelRuntime.streamSimple(model, {
    messages: [{ role: "user", content: "中文上下文测试".repeat(8000), timestamp: Date.now() }],
  }).result();

  assert.equal(result.stopReason, "stop");
  assert.equal(observed.length, 1);
  assert.ok(typeof observed[0] === "number" && observed[0] < 262144);
});

import {
  ModelProviderError,
  type ModelMessage,
  type ModelProvider,
  type ModelRequest,
  type ModelResult,
  type ModelStreamEvent,
  type ModelTask,
  type ModelToolCall,
  type ProviderConfig,
} from "./model-types.ts";

type EnvReader = { get(name: string): string | undefined };
type Fetcher = typeof fetch;

const DEFAULTS = {
  primaryProvider: "gemini",
  fallbackProvider: "gemini",
  fastProvider: "gemini",
  mainModel: "gemini-3.8-flash",
  fallbackModel: "gemini-3.8-flash",
  fastModel: "gemini-3.5-flash-lite",
} as const;

function clean(value: string | undefined, fallback: string): string {
  const result = value?.trim();
  return result ? result : fallback;
}

function providerName(_value: string | undefined, _fallback: ModelProvider): ModelProvider {
  // VELLARA has selected Gemini Flash as its only enabled model provider.
  // Keep the provider-neutral contract, but do not activate unapproved providers via env overrides.
  return "gemini";
}

function hasProviderKey(provider: ModelProvider, env: EnvReader): boolean {
  const key = provider === "cerebras" ? env.get("CEREBRAS_API_KEY") : env.get("GEMINI_API_KEY");
  return Boolean(key?.trim());
}

function providerConfig(
  provider: ModelProvider,
  model: string,
  env: EnvReader,
): ProviderConfig {
  const apiKey = provider === "cerebras"
    ? env.get("CEREBRAS_API_KEY")
    : env.get("GEMINI_API_KEY");

  if (!apiKey) {
    throw new ModelProviderError({
      provider,
      message: provider.toUpperCase() + "_API_KEY is not configured.",
      retryable: false,
    });
  }

  return {
    provider,
    apiKey,
    model,
    baseUrl: provider === "cerebras"
      ? "https://api.cerebras.ai/v1/chat/completions"
      : "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 ||
    status === 429 || status >= 500;
}

function providerPayload(
  config: ProviderConfig,
  request: ModelRequest,
  stream: boolean,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model: config.model,
    messages: request.messages,
    stream,
    temperature: request.temperature ?? 0.2,
  };

  if (request.tools?.length) payload.tools = request.tools;
  if (request.tool_choice) payload.tool_choice = request.tool_choice;
  if (request.response_format) payload.response_format = request.response_format;

  if (config.provider === "cerebras") {
    payload.max_completion_tokens = request.max_output_tokens ?? 700;
    payload.reasoning_effort = "none";
  } else {
    payload.max_tokens = request.max_output_tokens ?? 700;
  }

  return payload;
}

function parseUsage(usage: any) {
  return {
    input_tokens: Number.isFinite(usage?.prompt_tokens) ? usage.prompt_tokens : null,
    output_tokens: Number.isFinite(usage?.completion_tokens) ? usage.completion_tokens : null,
    total_tokens: Number.isFinite(usage?.total_tokens) ? usage.total_tokens : null,
  };
}

function normalizeResult(
  data: any,
  config: ProviderConfig,
  fellBack: boolean,
): ModelResult {
  const message = data?.choices?.[0]?.message ?? {};
  const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  return {
    provider: config.provider,
    model: String(data?.model || config.model),
    text: typeof message.content === "string" ? message.content : "",
    tool_calls: calls.map((call: any, index: number): ModelToolCall => ({
      id: String(call?.id || call?.function?.name || "tool_" + index),
      type: "function",
      function: {
        name: String(call?.function?.name || ""),
        arguments: typeof call?.function?.arguments === "string"
          ? call.function.arguments
          : JSON.stringify(call?.function?.arguments ?? {}),
      },
    })),
    finish_reason: typeof data?.choices?.[0]?.finish_reason === "string"
      ? data.choices[0].finish_reason
      : null,
    usage: parseUsage(data?.usage),
    fell_back: fellBack,
  };
}

async function requestJson(
  config: ProviderConfig,
  request: ModelRequest,
  fetcher: Fetcher,
): Promise<ModelResult> {
  let response: Response;
  try {
    response = await fetcher(config.baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(providerPayload(config, request, false)),
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new ModelProviderError({
      provider: config.provider,
      message: "The " + config.provider + " provider could not be reached.",
      retryable: true,
      details: String(error),
    });
  }

  if (!response.ok) {
    const details = (await response.text().catch(() => "")).slice(0, 1000);
    throw new ModelProviderError({
      provider: config.provider,
      status: response.status,
      message: config.provider + " returned HTTP " + response.status + ".",
      retryable: isRetryableStatus(response.status),
      details,
    });
  }

  let data: any;
  try {
    data = await response.json();
  } catch {
    throw new ModelProviderError({
      provider: config.provider,
      message: config.provider + " returned an unreadable response.",
      retryable: true,
    });
  }
  return normalizeResult(data, config, false);
}

function streamLines(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  return {
    async *[Symbol.asyncIterator]() {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) yield line.replace(/\r$/, "");
        }
        buffer += decoder.decode();
        if (buffer.trim()) yield buffer.replace(/\r$/, "");
      } finally {
        reader.releaseLock();
      }
    },
  };
}

async function* streamProvider(
  config: ProviderConfig,
  request: ModelRequest,
  fetcher: Fetcher,
): AsyncGenerator<ModelStreamEvent> {
  let response: Response;
  try {
    response = await fetcher(config.baseUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(providerPayload(config, request, true)),
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    throw new ModelProviderError({
      provider: config.provider,
      message: "The " + config.provider + " streaming request could not connect.",
      retryable: true,
      details: String(error),
    });
  }

  if (!response.ok || !response.body) {
    const details = (await response.text().catch(() => "")).slice(0, 1000);
    throw new ModelProviderError({
      provider: config.provider,
      status: response.status,
      message: config.provider + " streaming returned HTTP " + response.status + ".",
      retryable: isRetryableStatus(response.status) || !response.body,
      details,
    });
  }

  let emittedText = false;
  let fullText = "";
  const toolCalls = new Map<number, ModelToolCall>();
  let finishReason: string | null = null;
  let model = config.model;
  let usage = { input_tokens: null as number | null, output_tokens: null as number | null, total_tokens: null as number | null };

  try {
    for await (const line of streamLines(response.body)) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;
      let chunk: any;
      try { chunk = JSON.parse(raw); } catch { continue; }

      if (typeof chunk?.model === "string") model = chunk.model;
      if (chunk?.usage) usage = parseUsage(chunk.usage);

      const choice = chunk?.choices?.[0];
      const delta = choice?.delta ?? {};
      if (typeof choice?.finish_reason === "string") finishReason = choice.finish_reason;

      if (typeof delta.content === "string" && delta.content) {
        emittedText = true;
        fullText += delta.content;
        yield { type: "text_delta", text: delta.content, provider: config.provider, model };
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const part of delta.tool_calls) {
          const index = Number.isInteger(part.index) ? part.index : 0;
          const existing = toolCalls.get(index) ?? {
            id: "",
            type: "function" as const,
            function: { name: "", arguments: "" },
          };
          if (part.id) existing.id = String(part.id);
          if (part.function?.name) existing.function.name += String(part.function.name);
          if (part.function?.arguments) existing.function.arguments += String(part.function.arguments);
          toolCalls.set(index, existing);
          yield {
            type: "tool_call_delta",
            index,
            id: part.id ? String(part.id) : undefined,
            name: part.function?.name ? String(part.function.name) : undefined,
            arguments_delta: part.function?.arguments ? String(part.function.arguments) : undefined,
          };
        }
      }
    }
  } catch (error) {
    if (!emittedText && toolCalls.size === 0) {
      throw new ModelProviderError({
        provider: config.provider,
        message: "The " + config.provider + " stream ended before producing output.",
        retryable: true,
        details: String(error),
      });
    }
    throw error;
  }

  const result: ModelResult = {
    provider: config.provider,
    model,
    text: fullText,
    tool_calls: [...toolCalls.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => ({
      ...call,
      id: call.id || call.function.name,
    })),
    finish_reason: finishReason,
    usage,
    fell_back: false,
  };
  yield { type: "completed", result };
}

export function createModelRouter(
  env: EnvReader = Deno.env,
  fetcher: Fetcher = fetch,
) {
  const primaryProvider = providerName(env.get("VELLARA_LLM_PRIMARY_PROVIDER"), DEFAULTS.primaryProvider);
  const fallbackProvider = providerName(env.get("VELLARA_LLM_FALLBACK_PROVIDER"), DEFAULTS.fallbackProvider);
  const fastProvider = providerName(env.get("VELLARA_LLM_FAST_PROVIDER"), DEFAULTS.fastProvider);

  const models = {
    conversation: clean(env.get("VELLARA_LLM_MAIN_MODEL"), DEFAULTS.mainModel),
    fallback: clean(env.get("VELLARA_LLM_FALLBACK_MODEL"), DEFAULTS.fallbackModel),
    fast: clean(env.get("VELLARA_LLM_FAST_MODEL"), DEFAULTS.fastModel),
  };

  function configFor(task: ModelTask, fallback = false): ProviderConfig {
    if (task === "fast" && !fallback) return providerConfig(fastProvider, models.fast, env);
    if (task === "fast" && fallback) return providerConfig(primaryProvider, models.conversation, env);
    if (fallback) return providerConfig(fallbackProvider, models.fallback, env);
    return providerConfig(primaryProvider, models.conversation, env);
  }

  async function complete(task: ModelTask, request: ModelRequest): Promise<ModelResult> {
    const primary = configFor(task);
    try {
      return await requestJson(primary, request, fetcher);
    } catch (error) {
      if (error instanceof ModelProviderError && !error.retryable) throw error;
      if (!hasProviderKey(task === "fast" ? primaryProvider : fallbackProvider, env)) throw error;
      const fallback = configFor(task, true);
      if (fallback.provider === primary.provider && fallback.model === primary.model) throw error;
      const result = await requestJson(fallback, request, fetcher);
      return { ...result, fell_back: true };
    }
  }

  async function* stream(task: ModelTask, request: ModelRequest): AsyncGenerator<ModelStreamEvent> {
    const primary = configFor(task);
    const source = streamProvider(primary, request, fetcher);
    let first: IteratorResult<ModelStreamEvent>;

    // Only switch providers before the caller has received any part of the response.
    try {
      first = await source.next();
    } catch (error) {
      if (error instanceof ModelProviderError && !error.retryable) throw error;
      if (!hasProviderKey(task === "fast" ? primaryProvider : fallbackProvider, env)) throw error;
      const fallback = configFor(task, true);
      if (fallback.provider === primary.provider && fallback.model === primary.model) throw error;
      const fallbackStream = streamProvider(fallback, request, fetcher);
      for await (const event of fallbackStream) {
        if (event.type === "completed") event.result.fell_back = true;
        yield event;
      }
      return;
    }

    if (first.done) return;
    yield first.value;
    // After the first delta, restarting would duplicate speech/text and corrupt tool arguments.
    for await (const event of source) yield event;
  }

  return {
    complete,
    stream,
    configuration: {
      primary_provider: primaryProvider,
      fallback_provider: fallbackProvider,
      fast_provider: fastProvider,
      main_model: models.conversation,
      fallback_model: models.fallback,
      fast_model: models.fast,
    },
  };
}

export type { ModelMessage, ModelRequest, ModelResult, ModelStreamEvent, ModelTask };

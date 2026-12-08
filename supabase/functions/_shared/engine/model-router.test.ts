import { createModelRouter } from "./model-router.ts";
import type { ModelRequest } from "./model-types.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const request: ModelRequest = {
  messages: [{ role: "user", content: "Is a room available tomorrow?" }],
  max_output_tokens: 80,
};

function env(values: Record<string, string>) {
  return { get: (name: string) => values[name] };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.test("conversation requests use Gemini Flash by default", async () => {
  let calledUrl = "";
  let calledModel = "";
  const router = createModelRouter(env({
    GEMINI_API_KEY: "test-gemini",
  }), async (input, init) => {
    calledUrl = String(input);
    calledModel = String(JSON.parse(String(init?.body)).model);
    return jsonResponse({
      model: calledModel,
      choices: [{ message: { content: "I can check that for you." }, finish_reason: "stop" }],
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
    });
  });

  const result = await router.complete("conversation", request);
  assert(calledUrl === "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "Expected Gemini endpoint");
  assert(calledModel === "gemini-3.8-flash", "Expected Gemini Flash model ID");
  assert(result.provider === "gemini", "Expected Gemini provider metadata");
  assert(!result.fell_back, "Primary response should not be marked as fallback");
});

Deno.test("conversation requests do not fail over to an unselected provider", async () => {
  const calls: string[] = [];
  const router = createModelRouter(env({
    CEREBRAS_API_KEY: "must-not-be-used",
    GEMINI_API_KEY: "test-gemini",
  }), async (input, init) => {
    const url = String(input);
    const model = String(JSON.parse(String(init?.body)).model);
    calls.push(url + "|" + model);
    return jsonResponse({ error: "rate limited" }, 429);
  });

  let failed = false;
  try {
    await router.complete("conversation", request);
  } catch {
    failed = true;
  }
  assert(failed, "Expected the original Gemini failure to be returned");
  assert(calls.length === 1, "Expected exactly one Gemini request");
  assert(calls[0].includes("generativelanguage.googleapis.com"), "Expected Gemini only");
  assert(calls[0].includes("gemini-3.8-flash"), "Expected Gemini Flash");
});

Deno.test("fast tasks use the lightweight model and fall back to the main provider", async () => {
  const calls: string[] = [];
  const router = createModelRouter(env({
    CEREBRAS_API_KEY: "test-cerebras",
    GEMINI_API_KEY: "test-gemini",
  }), async (input, init) => {
    const url = String(input);
    const model = String(JSON.parse(String(init?.body)).model);
    calls.push(url + "|" + model);
    if (url.includes("generativelanguage.googleapis.com") && model === "gemini-3.5-flash-lite") return jsonResponse({ error: "busy" }, 503);
    return jsonResponse({
      model,
      choices: [{ message: { content: "{\"intent\":\"availability\"}" }, finish_reason: "stop" }],
    });
  });

  const result = await router.complete("fast", request);
  assert(calls[0].includes("gemini-3.5-flash-lite"), "Expected lightweight Gemini model first");
  assert(calls[1].includes("gemini-3.8-flash"), "Expected main Gemini model as fast-task fallback");
  assert(result.provider === "gemini" && result.fell_back, "Expected main-model fallback");
});

Deno.test("tool calls are normalized into the shared response shape", async () => {
  const router = createModelRouter(env({
    CEREBRAS_API_KEY: "test-cerebras",
    GEMINI_API_KEY: "test-gemini",
  }), async (_input, init) => {
    const model = String(JSON.parse(String(init?.body)).model);
    return jsonResponse({
      model,
      choices: [{
        message: {
          content: null,
          tool_calls: [{
            id: "call_1",
            type: "function",
            function: { name: "lookup_availability", arguments: "{\"date\":\"2026-12-08\"}" },
          }],
        },
        finish_reason: "tool_calls",
      }],
    });
  });

  const result = await router.complete("conversation", {
    ...request,
    tools: [{
      type: "function",
      function: {
        name: "lookup_availability",
        description: "Look up available rooms.",
        parameters: { type: "object", properties: { date: { type: "string" } }, required: ["date"] },
      },
    }],
  });
  assert(result.tool_calls.length === 1, "Expected one normalized tool call");
  assert(result.tool_calls[0].function.name === "lookup_availability", "Expected tool name");
  assert(result.tool_calls[0].id === "call_1", "Expected tool call ID");
});

Deno.test("streaming preserves Gemini errors without switching providers", async () => {
  const calls: string[] = [];
  const router = createModelRouter(env({
    CEREBRAS_API_KEY: "must-not-be-used",
    GEMINI_API_KEY: "test-gemini",
  }), async (input, init) => {
    const url = String(input);
    const model = String(JSON.parse(String(init?.body)).model);
    calls.push(url + "|" + model);
    return jsonResponse({ error: "rate limited" }, 429);
  });

  let failed = false;
  try {
    for await (const _event of router.stream("conversation", request)) {
      // No output should be emitted when Gemini rejects the request.
    }
  } catch {
    failed = true;
  }
  assert(failed, "Expected the original Gemini streaming failure");
  assert(calls.length === 1, "Expected exactly one Gemini streaming request");
  assert(calls[0].includes("generativelanguage.googleapis.com"), "Expected Gemini only");
  assert(calls[0].includes("gemini-3.8-flash"), "Expected Gemini Flash");
});

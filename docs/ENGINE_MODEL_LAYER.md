# VELLARA Engine: Model Provider Layer

This is Step 1 of the engine build. It introduces a provider-neutral model interface. It does not connect WhatsApp, SMS, payments, telephone, or the owner desk.

## Provider configuration

Set these as Supabase Edge Function secrets. Never put provider keys in frontend code, migrations, logs, or Git.

| Secret | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | required | Primary conversation and fast-task credential |
| `CEREBRAS_API_KEY` | optional until paid access is enabled | Qwen fallback credential |
| `VELLARA_LLM_PRIMARY_PROVIDER` | `gemini` | Main conversation provider |
| `VELLARA_LLM_FALLBACK_PROVIDER` | `cerebras` | Provider used after retryable main-provider failures when its key is configured |
| `VELLARA_LLM_FAST_PROVIDER` | `gemini` | Fast classification and extraction provider |
| `VELLARA_LLM_MAIN_MODEL` | `gemini-3.8-flash` | Main conversational model |
| `VELLARA_LLM_FALLBACK_MODEL` | `qwen-3.8-27b` | Backup conversational model |
| `VELLARA_LLM_FAST_MODEL` | `gemini-3.5-flash-lite` | Lightweight classification/extraction model |

Provider and model choices are configuration, not application logic. The same request contract supports messages, function tools, JSON-object responses, streaming text deltas, and streamed tool-call deltas.

## Failure policy

- Fall back for network failures, timeouts, HTTP 408/409/425/429, and provider 5xx responses.
- Do not retry authentication, permission, or malformed-request failures as if they were provider outages.
- Streaming can switch providers only before output begins. Once text or a tool-call delta has been emitted, the router does not silently restart the conversation and duplicate partial output.
- The caller must execute tool calls and validate tool arguments. A model tool call is a request, never proof that an action succeeded.
- Payment status, availability, prices, and booking status must come from authenticated business tools, never model inference.

## Tenant boundary

The model layer is stateless and receives only the messages and tool definitions passed by its caller. It does not query Supabase, choose an organization, or infer tenant identity. The engine orchestrator must authenticate the channel event, resolve one organization, and load only that organization's settings and conversation history before calling this layer.

## First verification

1. Configure `GEMINI_API_KEY` in Supabase Edge Function secrets. Add `CEREBRAS_API_KEY` only when paid Cerebras access is available.
2. Call the model router from an authenticated engine test endpoint with a short text prompt.
3. Confirm the response metadata identifies Gemini and `gemini-3.8-flash`.
4. Test streaming and confirm text deltas arrive before completion.
5. When Cerebras access is enabled, trigger a controlled Gemini rate-limit test and confirm Cerebras responds with `fell_back: true`. If the optional Cerebras key is absent, the router preserves the original Gemini error rather than attempting a missing credential.
6. Repeat a tool-call request and confirm the provider returns a structured tool call. Do not execute the tool in Step 1.

No provider key is included in this repository. The existing Groq-based owner-desk path remains unchanged while the engine is built separately.

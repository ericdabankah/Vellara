# Phase Two: Owner Desk agent tool executor

## Status

The read-only tool executor, bounded agent loop, and private Owner Desk endpoint
integration are implemented on `feat/vellara-full-desk-integration`.

The endpoint integration is covered by the engine CI workflow's explicit
Deno type-check, and the shared engine tests cover the model router, tool
executor, and agent loop. The feature branch has not been merged or deployed.

## Initial allowlist

The first server-side executor intentionally exposes only two read-only tools:

- `list_properties`: returns properties already present in the authenticated,
  server-resolved Owner Desk context and filters them by assigned-property scope.
- `search_business_knowledge`: searches active knowledge entries already
  present in that context, constrained to the resolved organization and
  accessible properties.

The model cannot supply or override the organization ID, user ID, membership
role, or accessible-property list. Those values are derived by the authenticated
Edge Function before the executor is called.

## Security contract

- Only owner, manager, and operations roles may execute this initial tool set.
  Verification role is denied.
- Property IDs must be present in the server-resolved context and, where
  applicable, the user's assigned-property allowlist.
- Unknown tool names, malformed JSON, non-object arguments, extra argument
  fields, duplicate tool-call IDs, and oversized tool batches fail closed.
- Tool arguments are limited to 4 KiB and one assistant turn is limited to four
  tool calls.
- Tool output is structured JSON and returned as model tool messages tied to
  the original tool-call ID.
- The executor performs no database or network I/O. It cannot bypass RLS or
  become a service-role access path.
- No mutation tool is exposed. Booking, payment, cancellation, refunds, SMS,
  WhatsApp, and phone actions remain unavailable until separate authorization,
  confirmation, idempotency, audit, and delivery contracts are implemented.

## Agent loop

`runOwnerDeskAgentLoop` coordinates the shared model router and read-only
executor through an injected model-completion function. It preserves model tool
call IDs, appends structured tool results to the conversation, rejects unknown
tools through the executor, and enforces a maximum of three tool iterations
followed by one tool-free final response. It fails closed if the model still
does not produce a final answer.

## Owner Desk endpoint integration

`receptionist-ai-reply` now calls the shared Gemini model router and bounded
agent loop after verifying the bearer token, active organization membership,
and Owner Desk role. It loads tool context through the authenticated Supabase
client, so RLS determines which property rows are visible. Non-owner roles get
an explicit property allowlist derived from those visible rows. Active
knowledge is loaded for the same organization and filtered again by the
executor for tenant and property scope.

The endpoint persists only the final assistant answer. Tool-call messages and
tool results remain in the request-local model conversation. The endpoint
returns model/provider and bounded tool execution counters for diagnostics.
Guest channel handlers are not changed, and no mutation tools are registered.

## Model provider safety

The router uses Gemini for conversation requests and fails closed when
`GEMINI_API_KEY` is absent. It does not silently switch to another provider.
Tests use an injected mock fetch and do not expose or require a live provider
secret. A successful mocked provider test proves request construction and
response normalization, not that the configured production secret is present
or that a live Gemini request succeeds.

## CI verification

The engine workflow runs Deno type-checks for the shared engine and the
authenticated Owner Desk endpoint, then runs the shared engine unit tests.
The database workflow separately replays migrations against an isolated local
database and runs database tests. These checks do not deploy Edge Functions or
apply migrations to the production Supabase project.

## Remaining verification

- Confirm the Gemini secret is configured without reading or exposing its value.
- Run a live provider round-trip only in an isolated non-production environment
  with an authorized test session.
- Add live record tools only after each tool has a dedicated authorization,
  tenant-scope, and audit design.

## Explicit non-goals for this increment

- No guest-facing tool execution.
- No booking creation, payment action, outbound messaging, or voice call action.
- No schema migration, secret change, production deployment, or main-branch
  update.

## Test coverage

The executor tests cover tool allowlisting, assigned-property filtering,
cross-tenant and inactive knowledge exclusion, forbidden property scope,
tenant-override argument rejection, unknown tools, malformed JSON, duplicate
call IDs, batch limits, verification-role denial, and invalid organization
context.

The agent-loop tests cover successful tool round-trips, unsupported tool
rejection, and the iteration cap. Model-router tests cover Gemini request
selection, missing-secret fail-closed behavior, provider fallback boundaries,
same-provider fast-task fallback, tool-call normalization, and streaming
failure behavior.

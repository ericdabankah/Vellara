# Phase Two: Owner Desk agent tool executor

## Status

Read-only tool executor and bounded Owner Desk agent-loop foundation implemented
on `feat/vellara-full-desk-integration`. The loop is a tested shared module but
is not yet connected to `receptionist-ai-reply`, guest-facing channels, or
production.

## Initial allowlist

The first server-side executor intentionally exposes only two read-only tools:

- `list_properties`: returns properties already present in the authenticated,
  server-resolved Owner Desk context and filters them by assigned-property scope.
- `search_business_knowledge`: searches active knowledge entries already
  present in that context, constrained to the resolved organization and
  accessible properties.

The model cannot supply or override the organization ID, user ID, membership
role, or accessible-property list. Those values must be derived by the
authenticated Edge Function before the executor is called.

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
- This module performs no database or network I/O. It cannot bypass RLS or
  become a service-role access path.
- No mutation tool is exposed. Booking, payment, cancellation, refunds, SMS,
  WhatsApp, and phone actions remain unavailable until separate authorization,
  confirmation, idempotency, audit, and delivery contracts are implemented.

## Agent loop foundation

`runOwnerDeskAgentLoop` coordinates the shared model router and read-only
executor through an injected model-completion function. It preserves model tool
call IDs, appends structured tool results to the conversation, rejects unknown
tools through the executor, and enforces a maximum of three tool iterations
followed by one tool-free final response. It fails closed if the model still
does not produce a final answer. Tests cover successful tool round-trips,
unsupported tool rejection, and the iteration cap.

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

## Remaining verification

- Run Edge Function HTTP security checks and type checks against the integrated
  endpoint.
- Verify Gemini tool-call round-trips with the configured provider in a safe
  non-production environment.
- Add live record tools only after each tool has a dedicated authorization,
  tenant-scope, and audit design.

## Integration sequence

1. Resolve the signed-in user, active organization membership, role, and
   assigned-property scope using the existing tenant-context repository.
2. Load the current server-side business context using that resolved scope.
3. Pass only the resolved role, organization ID, visible properties, and
   visible knowledge entries into `executeOwnerDeskToolCalls`.
4. Send `ownerDeskToolDefinitions()` with the model request.
5. When the model returns tool calls, execute them through this allowlisted
   executor and append its tool messages to the model conversation.
6. Request the model's final response. Enforce an overall iteration limit,
   request timeout, token budget, and safe failure response in the endpoint.
7. Persist the completed user and assistant turn using the existing
   conversation ownership and organization constraints.

## Explicit non-goals for this increment

- No direct integration into `receptionist-ai-reply` yet.
- No change to the existing Groq Owner Desk response path.
- No guest-facing tool execution.
- No booking creation, payment action, outbound messaging, or voice call action.
- No schema migration, secret change, production deployment, or main-branch
  update.

## Test coverage added

The executor test suite covers tool allowlisting, assigned-property filtering,
cross-tenant and inactive knowledge exclusion, forbidden property scope,
tenant-override argument rejection, unknown tools, malformed JSON, duplicate
call IDs, batch limits, verification-role denial, and invalid organization
context.

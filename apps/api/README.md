# VELLARA API foundation

This is an isolated Cloudflare Worker application scaffolded on the active `vellara-preview` application baseline.

## Included in this integration slice

- Public liveness endpoint: `GET /health`.
- Supabase Auth-backed identity endpoint: `GET /v1/me`.
- Tenant-scoped, read-only Owner Desk routes:
  - `GET /v1/organizations`
  - `GET /v1/organizations/:organizationId/profile`
  - `GET /v1/organizations/:organizationId/properties`
  - `GET /v1/organizations/:organizationId/guests`
  - `GET /v1/properties/:propertyId/rooms`
  - `GET /v1/properties/:propertyId/reservations`
- Bounded pagination via `limit` (1-100, default 50) and `offset` (0-100000, default 0).
- Exact-origin CORS allowlist, stable JSON errors, request IDs and no-store response headers.
- Provider-independent receptionist contracts and normalized Retell/Meta webhook adapters.
- Signed provider ingress at `POST /v1/webhooks/retell` and `POST /v1/webhooks/meta`, plus Meta's `GET` verification challenge.
- Durable provider event persistence through a service-role-only database RPC.
- Leased event queue primitives: atomic `SKIP LOCKED` claims, lease renewal, token-guarded completion, exponential retries and dead-lettering.
- A reusable Worker batch runner in `src/receptionist/event-worker.ts` with heartbeat renewal and safe error-code persistence.

## Read-route security model

Every Owner Desk read route first validates the caller's bearer token with Supabase Auth. The same user's JWT is then forwarded to Supabase PostgREST together with the publishable key. The API does not use the service-role key, does not accept caller-supplied tenant filters beyond a validated organization/property UUID, and does not bypass RLS. Each route has a fixed table, selected-column list, filter and sort order. The database RLS policies remain the authorization boundary.

These routes are read-only. They do not create, update or delete records. A successful empty array can mean the authenticated user has no rows visible under RLS; the API does not infer or reveal whether a hidden organization/property exists.

## Deliberate exclusions

No Owner Desk mutation endpoints, reservation/payment endpoints, provider-connection provisioning, AI model calls, outbound provider messages, or automatic scheduled queue execution are wired in this slice. The batch runner requires an explicit event processor; it is intentionally not scheduled until the receptionist orchestration handler is implemented, so queued events cannot be falsely marked processed. Existing guest payment Edge Functions and the current frontend remain untouched.

## Local development

Install dependencies in this directory, then run:

- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run dev`

Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `WEB_ORIGINS` as local Worker secrets/variables. Never put a Supabase service-role key or provider signing secret in browser-accessible configuration.

## Test configuration

The Cloudflare Vitest integration supplies deterministic, non-secret test bindings through `miniflare.bindings` in `vitest.config.ts`. Tests stub outbound `fetch()` and verify the Auth identity request, caller-JWT forwarding to PostgREST, fixed select/filter behavior and pagination bounds. They do not contact a real Supabase project and do not need repository secrets.

## Integration gates

Before adding operational commands, map each command to the live schema and its existing atomic database functions. Before production use, provision provider connections through a trusted administrative path and configure the Cloudflare secrets. The signed ingress and durable inbox are implemented, but remain disabled until those secrets and verified provider connections exist. The event batch runner is ready for the orchestration processor. Before accepting payments, settle the separate hotel settlement and VELLARA subscription billing designs.

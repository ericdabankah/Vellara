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
- Provider-independent receptionist contracts, normalized event validation, and Retell/Meta signature-verification helpers.

## Read-route security model

Every Owner Desk read route first validates the caller's bearer token with Supabase Auth. The same user's JWT is then forwarded to Supabase PostgREST together with the publishable key. The API does not use the service-role key, does not accept caller-supplied tenant filters beyond a validated organization/property UUID, and does not bypass RLS. Each route has a fixed table, selected-column list, filter and sort order. The database RLS policies remain the authorization boundary.

These routes are read-only. They do not create, update or delete records. A successful empty array can mean the authenticated user has no rows visible under RLS; the API does not infer or reveal whether a hidden organization/property exists.

## Deliberate exclusions

No Owner Desk mutation endpoints, reservation/payment endpoints, Paystack secrets, database service-role key, webhook routes, provider provisioning, or database migrations are wired in this slice. Existing guest payment Edge Functions and the current frontend remain untouched.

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

Before adding operational commands, map each command to the live schema and its existing atomic database functions. Before adding provider ingress, implement the provider connection registry and durable event inbox. Before accepting payments, settle the separate hotel settlement and VELLARA subscription billing designs.
